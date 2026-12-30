"""Reads self-play files and turns boards into the inputs of the network."""
import os

import numpy as np
import torch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# The app keeps its data somewhere else
DATA = os.environ.get('TAKI_DATA') or os.path.join(ROOT, 'data')
FIRST = os.path.join(DATA, '10k.bin')
BOARD = np.dtype([
    ('kind', 'u1', 14), ('cell', 'u1', 14), ('hp', 'u1', 14), ('condition', 'u1', 14),
    ('ended', '<u2'), ('round', 'u1'), ('priority', 'u1'), ('current', 'u1'), ('result', 'i1'),
    ('turn', '<u2'), ('score', '<f4'), ('move', '<u4'), ('game', '<u8'),
])
SPEED_X2 = [0, 6, 4, 10, 5, 7, 7, 7, 11, 7]
POINTS = 106.  # points of the evaluation per unit of log-odds


def load(path):
    return np.fromfile(path, BOARD)


def split(first):
    """10k.bin only: the final test, the games to choose a network with, and training"""
    part = first['game'] % 10
    return part == 0, part == 1, part > 1


class Boards:
    """Boards on the training device, with the blocks of inputs"""

    # Inputs of one unit: side (0 to move, 1 other) and kind make 20 groups
    BLOCKS = {'cell': 20 * 132 * 2, 'hp': 20 * 8, 'state': 20 * 32, 'globals': 20 + 2 + 81, 'pairs': 100 * 23 * 4}

    def __init__(self, data, device):
        put = lambda a, t=torch.int64: torch.as_tensor(np.ascontiguousarray(a).astype('i4')).to(device).to(t)
        small = torch.int32
        self.kind, self.cell = put(data['kind'], small), put(data['cell'], small)
        self.hp, self.condition = put(data['hp'], small), put(data['condition'], small)
        self.ended = put((data['ended'][:, None] >> np.arange(14)) & 1, small)
        self.round, self.priority, self.current = (put(data[f], small) for f in ('round', 'priority', 'current'))
        sign = np.where(data['current'] == 0, 1., -1.).astype('f4')
        self.result = torch.as_tensor((data['result'] * sign + 1) / 2, dtype=torch.float32).to(device)
        self.points = torch.as_tensor(np.clip(data['score'] * sign, -1500, 1500), dtype=torch.float32).to(device)
        self.speed = torch.tensor(SPEED_X2, dtype=small, device=device)
        self.team = torch.tensor([0] * 7 + [1] * 7, dtype=small, device=device)
        self.device, self.n = device, len(data)

    def inputs(self, rows, blocks, flip):
        """Indices into one table per block; -1 means nothing there. `flip` mirrors left and right."""
        kind, cell, hp = self.kind[rows], self.cell[rows], self.hp[rows]
        cond, ended, current = self.condition[rows], self.ended[rows], self.current[rows][:, None]
        alive = hp > 0
        side = self.team ^ current
        row, col = cell // 11, cell % 11
        row = torch.where(current == 1, 11 - row, row)
        col = torch.where(flip[:, None], 10 - col, col)
        group = side * 10 + kind
        none = torch.tensor(-1, dtype=torch.int32, device=self.device)
        only = lambda index: torch.where(alive, index, none)
        out = {}
        if 'cell' in blocks:
            out['cell'] = only((group * 132 + row * 11 + col) * 2 + ended)
        if 'hp' in blocks:
            out['hp'] = only(group * 8 + hp)
        if 'state' in blocks:
            out['state'] = only(group * 32 + (cond & 31))
        if 'globals' in blocks:
            dash = (cond >> 3 & 3) > 0
            speed = self.speed[kind] + 2 * (cond >> 5 & 1)
            speed = torch.where(dash, (speed + 2).clamp(max=9), speed)
            points = torch.where(alive & (kind > 0) & (ended == 0), speed, 0) * (1 - 2 * side)
            ahead = points.sum(1).clamp(-40, 40) + 40
            mine = (self.priority[rows] == current[:, 0]).int()
            out['globals'] = torch.stack([self.round[rows].clamp(max=19), 20 + mine, 22 + ahead], 1).int()
        if 'pairs' in blocks:
            # Every unit of the side to move with every enemy, by distance and who has moved
            order = torch.arange(7, device=self.device)[None] + 7 * current
            other = torch.arange(7, device=self.device)[None] + 7 * (1 - current)
            a = lambda x: x.gather(1, order.long())[:, :, None]
            b = lambda x: x.gather(1, other.long())[:, None, :]
            dist = (a(row) - b(row)).abs() + (a(col) - b(col)).abs()
            index = ((a(kind) * 10 + b(kind)) * 23 + dist.clamp(max=22)) * 4 + a(ended) * 2 + b(ended)
            out['pairs'] = torch.where(a(alive) & b(alive), index, none).flatten(1).int()
        return out
