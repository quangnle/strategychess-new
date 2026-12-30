"""Gate 1: does a network predict results better than evaluate(), on games never used before?

    .venv/bin/python train/gate.py --name first [--part choose]

"old + armies" is evaluate() plus a learned strength per kind of unit alive. It shows how
much a network gains from more than knowing which armies are strong.
"""
import argparse
import os

import numpy as np

from data import DATA, FIRST, Boards, load, split
from network import open_network, predict

CLIP = 9.2


def losses(z, y):
    z = np.clip(z, -CLIP, CLIP)
    return np.logaddexp(0, z) - y * z


def logistic(x, y, rounds=30):
    """Newton's method, with a little ridge"""
    w = np.zeros(x.shape[1])
    # numpy on a Mac warns about products that are fine; the assert below is the real check
    np.seterr(all='ignore')
    for _ in range(rounds):
        p = 1 / (1 + np.exp(-np.clip(x @ w, -30, 30)))
        h = (x * (p * (1 - p))[:, None]).T @ x + np.eye(len(w)) * 1e-3
        w -= np.linalg.solve(h, x.T @ (p - y) + 1e-3 * w)
    assert np.isfinite(w).all()
    return w


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--name', required=True)
    p.add_argument('--part', choices=['test', 'choose'], default='test')
    o = p.parse_args()
    data = load(FIRST)
    test, choose, train = split(data)
    static = np.load(os.path.join(DATA, '10k.static.npy')).astype('f8')
    # Everything seen from the side to move
    sign = np.where(data['current'] == 0, 1., -1.)
    y = (data['result'] * sign + 1) / 2
    static, search = static * sign, np.clip(data['score'].astype('f8'), -1500, 1500) * sign

    alive = data['hp'] > 0
    armies = np.zeros((len(data), 20))
    for i in range(14):
        side = 1 if i < 7 else -1
        np.add.at(armies, (np.arange(len(data)), data['kind'][:, i]), side * alive[:, i])
        np.add.at(armies, (np.arange(len(data)), 10 + data['kind'][:, i]), side * data['hp'][:, i].astype(int))
    armies *= sign[:, None]

    model, _ = open_network(o.name)
    part = test if o.part == 'test' else choose
    net = np.zeros(len(data))
    # The scale of the old scores is fitted on training games, that of the network on choosing games
    for rows in (choose, part):
        net[rows] = predict(model, Boards(data[rows], 'cpu')).numpy()
    scaled = lambda z, rows: z * logistic(z[rows][:, None], y[rows])[0]
    both = np.concatenate([static[:, None], armies], 1)
    z = {'old': scaled(static, train), 'old + armies': both @ logistic(both[train], y[train]),
         'search': scaled(search, train), 'network': scaled(net, choose)}

    y, games, close = y[part], data['game'][part], np.abs(static[part])
    z = {k: v[part] for k, v in z.items()}
    loss = {k: losses(v, y) for k, v in z.items()}
    print(f"{o.name}, {o.part}: {len(np.unique(games))} games, {len(y)} boards")
    print(f"{'lead by evaluate()':20}{'boards':>8}" + ''.join(f'{k:>18}' for k in z))
    groups = [('all', close >= 0), ('0-100', close < 100)]
    groups += [(f'{a}-{b}', (close >= a) & (close < b)) for a, b in ((0, 25), (25, 50), (50, 100), (100, 200), (200, 400), (400, 9999))]
    for name, rows in groups:
        cells = ''
        for k in z:
            won = rows & (y != 0.5)
            right = ((z[k][won] > 0) == (y[won] == 1)).mean()
            cells += f'{loss[k][rows].mean():>11.4f} {right:>5.1%}'.rjust(18)
        print(f'{name:20}{rows.sum():>8}{cells}')

    # Boards of one game are alike, so whole games are drawn again
    rng = np.random.default_rng(0)
    unique, where = np.unique(games, return_inverse=True)
    draws = rng.integers(0, len(unique), (1000, len(unique)))
    for name, rows in groups[:2]:
        count = np.bincount(where, rows.astype(float), len(unique))
        for other in ('old', 'old + armies', 'search'):
            gain = np.bincount(where, (loss[other] - loss['network']) * rows, len(unique))
            error = np.std(gain[draws].sum(1) / count[draws].sum(1))
            print(f"{name}: network better than {other} by {gain.sum() / count.sum():.4f} ± {error:.4f}")

    # From one board to the next in a game: who follows the change of the search score?
    d = data[part]
    blue = sign[part]
    calm = np.abs(search[part]) < 400
    pairs = (d['game'][1:] == d['game'][:-1]) & calm[1:] & calm[:-1]
    change = lambda v: np.diff(v * blue)[pairs]
    target = change(search[part])
    print('follows the search score within a game (correlation of changes):',
          ', '.join(f'{k} {np.corrcoef(change(z[k]), target)[0, 1]:.3f}' for k in ('old', 'old + armies', 'network')))


if __name__ == '__main__':
    main()
