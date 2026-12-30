"""The shape of a network. src/network.rs runs the same thing from a .bin file."""
import os

import torch
from torch import nn

from data import DATA, Boards

FOLDER = os.path.join(DATA, 'networks')
# The first layer is compiled into the program for each of these widths
FIRST_WIDTHS = (32, 64, 128, 256)
MOST_LAYERS, MOST_WIDTH = 4, 256
ACTIVATIONS = {
    'crelu': lambda x: x.clamp(0, 1),
    'screlu': lambda x: x.clamp(0, 1) ** 2,
    'relu': lambda x: x.clamp(min=0),
}


class Network(nn.Module):
    """layers: the width of every hidden layer. The first is a sum of one row per input."""

    def __init__(self, blocks, layers, activation):
        super().__init__()
        self.blocks, self.activation = blocks, ACTIVATIONS[activation]
        # One row more than there are inputs: row 0 stays zero and stands for nothing
        self.tables = nn.ModuleDict({b: nn.Embedding(Boards.BLOCKS[b] + 1, layers[0], padding_idx=0) for b in blocks})
        for table in self.tables.values():
            nn.init.normal_(table.weight, std=0.03)
            with torch.no_grad():
                table.weight[0] = 0
        self.bias = nn.Parameter(torch.full((layers[0],), 0.4))
        self.dense = nn.ModuleList(nn.Linear(a, b) for a, b in zip(layers, [*layers[1:], 1]))

    def forward(self, inputs):
        x = self.bias + sum(self.tables[b](inputs[b] + 1).sum(1) for b in self.blocks)
        for layer in self.dense:
            x = layer(self.activation(x))
        return x[:, 0]

    def size(self):
        """Numbers that are learned; the zero rows are not"""
        return sum(p.numel() for p in self.parameters()) - len(self.blocks) * len(self.bias)


def build(options):
    return Network(options['blocks'].split(','), [int(n) for n in options['layers'].split(',')], options['activation'])


def open_network(name):
    saved = torch.load(os.path.join(FOLDER, name + '.pt'))
    model = build(saved['options'])
    model.load_state_dict(saved['weights'])
    return model, saved['options']


def predict(model, boards, rows=None, batch=16384):
    model.eval()
    rows = torch.arange(boards.n, device=boards.device) if rows is None else rows
    out = []
    with torch.no_grad():
        for part in rows.split(batch):
            flip = torch.zeros(len(part), dtype=torch.bool, device=boards.device)
            out.append(model(boards.inputs(part, model.blocks, flip)))
    model.train()
    return torch.cat(out)
