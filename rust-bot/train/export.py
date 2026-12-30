"""Writes a trained network as a .bin file for the program: the one built into it, or any
other that TAKI_NETWORK names.

    .venv/bin/python train/export.py --name first --out network.bin
"""
import argparse
import os

import numpy as np

from data import Boards
from network import ACTIVATIONS, open_network


def export(model, options, path):
    w = {k: v.detach().cpu().numpy().astype('f8') for k, v in model.state_dict().items()}
    layers = [int(n) for n in options['layers'].split(',')]
    width = layers[0]
    table = lambda name: w[f'tables.{name}.weight'][1:] if name in model.blocks else np.zeros((Boards.BLOCKS[name], width))

    cell, pairs, whole = table('cell'), table('pairs'), table('globals')
    # Hit points and effects of a unit always come together, so they become one table
    unit = (table('hp').reshape(20, 8, 1, width) + table('state').reshape(20, 1, 32, width)).reshape(-1, width)
    # The bias is part of the 20 rounds, of which there is always exactly one
    whole = whole.copy()
    whole[:20] += w['bias']

    # The most a sum of whole numbers can reach, so that 16 bits are always enough
    top = lambda t: np.abs(t).max(0)
    bound = (14 * (top(cell) + top(unit)) + 49 * top(pairs) + top(whole[:20]) + top(whole[20:22]) + top(whole[22:])).max()
    scale = 2 ** min(12, int(np.floor(np.log2(32000 / bound))))
    if scale < 128:
        raise ValueError(f'the first layer reaches {bound:.0f}, too much for 16 bits')
    head = [list(ACTIVATIONS).index(options['activation']), int('pairs' in model.blocks), scale, len(layers), *layers]
    parts = [b'TAKINET2', np.array(head, '<u4').tobytes()]
    parts += [np.round(t * scale).astype('<i2').tobytes() for t in (cell, unit, whole, *([pairs] if head[1] else []))]
    for k in range(len(layers)):
        # One row for each input of the layer
        parts += [w[f'dense.{k}.weight'].T.astype('<f4').tobytes(), w[f'dense.{k}.bias'].astype('<f4').tobytes()]
    with open(path + '.part', 'wb') as f:
        f.write(b''.join(parts))
    os.replace(path + '.part', path)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--name', required=True)
    p.add_argument('--out', required=True)
    o = p.parse_args()
    export(*open_network(o.name), o.out)
