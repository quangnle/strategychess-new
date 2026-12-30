"""Scores 10k.bin with the old evaluate(), for the baseline: writes data/10k.static.npy"""
import json
import os
import subprocess
from multiprocessing import Pool

import numpy as np

from data import DATA, FIRST, ROOT, SPEED_X2, load

NAMES = 'Base Ranger Tanker Assassin Trezdin Trarex Taki Ara Nizza Wizzi'.split()
RANGE = [0, 4, 1, 1, 1, 4, 1, 5, 1, 3]
ABILITIES = [[], ['adjacent penalty'], ['sacrifice', 'barrier'], [], ['berserk'], [], ['lock'],
             ['adjacent penalty'], ['suicide', 'wind walk'], ['heal']]
STEP = 5000


def line(r):
    units = []
    for i in range(14):
        kind, cond, cell = int(r['kind'][i]), int(r['condition'][i]), int(r['cell'][i])
        berserk, lock, dash = cond >> 5 & 1, cond >> 1 & 3, cond >> 3 & 3
        effects = []
        if cond & 1:
            effects.append({'name': 'adjacent penalty', 'duration': 1})
        if lock:
            effects.append({'name': 'lock', 'duration': lock})
        if dash:
            effects.append({'name': 'dash', 'duration': dash, 'value': 1})
        units.append({'id': str(i), 'name': NAMES[kind], 'teamId': 'blue' if i < 7 else 'red', 'range': RANGE[kind],
                      'magicRange': 5 if kind == 9 else 0, 'hp': int(r['hp'][i]), 'speed': SPEED_X2[kind] / 2 + berserk,
                      'abilities': [] if berserk else ABILITIES[kind], 'effects': effects, 'row': cell // 11,
                      'col': cell % 11, 'ended': bool(int(r['ended']) >> i & 1)})
    return json.dumps({'state': {'units': units, 'teamIds': ['blue', 'red'], 'round': int(r['round']),
                                 'currentTurnTeamId': ['blue', 'red'][int(r['current'])]}, 'move': int(r['move'])})


def scores(start):
    text = '\n'.join(map(line, load(FIRST)[start:start + STEP])) + '\n'
    program = os.path.join(ROOT, 'target/release/taki-bot')
    out = subprocess.run([program, 'check'], input=text, capture_output=True, text=True, check=True).stdout
    return [json.loads(x)['score'] for x in out.splitlines()]


if __name__ == '__main__':
    n = len(load(FIRST))
    with Pool() as pool:
        found = np.array(sum(pool.map(scores, range(0, n, STEP), 1), []), 'f4')
    assert len(found) == n
    np.save(os.path.join(DATA, '10k.static.npy'), found)
