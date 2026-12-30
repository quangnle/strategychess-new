"""The network in Rust answers like the one in Python, on boards of every choosing game.

    .venv/bin/python train/compare.py --name first
"""
import argparse
import json
import os
import subprocess
import sys

import numpy as np

from data import FIRST, ROOT, Boards, load, split
from static_scores import line
from network import FOLDER, open_network, predict

# The sums are whole numbers in Rust, so a small difference is right
ALLOWED = 0.1


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--name', required=True)
    o = p.parse_args()
    data = load(FIRST)
    data = data[split(data)[1]][::3]
    model, _ = open_network(o.name)
    python = predict(model, Boards(data, 'cpu')).numpy()
    program = os.path.join(ROOT, 'target/release/taki-bot')
    out = subprocess.run([program, 'check'], input='\n'.join(map(line, data)) + '\n', capture_output=True, text=True, check=True,
                         env={**os.environ, 'TAKI_NETWORK': os.path.join(FOLDER, o.name + '.bin')}).stdout
    rust = np.array([json.loads(x)['network'] for x in out.splitlines()])
    assert len(rust) == len(python)
    off = np.abs(rust - python)
    print(f'{len(data)} boards, both sides to move: {np.bincount(data["current"])}. '
          f'Difference {off.mean():.4f} on average, {off.max():.4f} at most (answers spread by {python.std():.2f})')
    sys.exit(int(off.max() > ALLOWED))


if __name__ == '__main__':
    main()
