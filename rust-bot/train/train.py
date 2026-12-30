"""Trains a network. The best epoch on the choosing games is kept, as three files in
data/networks: NAME.pt for Python, NAME.bin for the program, NAME.json about it.

    .venv/bin/python train/train.py --name first --layers 64,32

--events prints one JSON object per line while it works, for the app in app/.
"""
import argparse
import datetime
import json
import math
import os
import re
import sys
import time

import numpy as np
import torch
from torch import nn

from data import DATA, FIRST, POINTS, Boards, load, split
from export import export
from network import ACTIVATIONS, FIRST_WIDTHS, FOLDER, MOST_LAYERS, MOST_WIDTH, build, predict

# Training boards on which progress is measured in the same way as on the choosing games
SAMPLE = 50000
# evaluate() divided by this is its best guess at the log-odds, fitted on the training games
OLD_SCALE = 110.2


def options():
    p = argparse.ArgumentParser()
    p.add_argument('--name', required=True)
    p.add_argument('--data', nargs='+', default=[FIRST])
    p.add_argument('--share', type=float, default=1., help='part of the training games to use')
    p.add_argument('--blocks', default=','.join(Boards.BLOCKS))
    p.add_argument('--layers', default='64,32', help='width of every hidden layer')
    p.add_argument('--activation', choices=list(ACTIVATIONS), default='crelu')
    p.add_argument('--search', type=float, default=0.5, help='share of the search score in the label')
    p.add_argument('--decided', type=float, default=0.5, help='weight of boards 200 points or more apart')
    p.add_argument('--epochs', type=int, default=6)
    p.add_argument('--batch', type=int, default=4096)
    p.add_argument('--rate', type=float, default=2e-3)
    p.add_argument('--decay', type=float, default=1e-2)
    p.add_argument('--seed', type=int, default=0)
    p.add_argument('--device', choices=['cpu', 'mps'], default='cpu')
    p.add_argument('--events', action='store_true')
    o = p.parse_args()
    layers = [int(n) for n in o.layers.split(',')]
    if not re.fullmatch(r'[A-Za-z0-9_-]+', o.name):
        p.error('--name may only have letters, digits, - and _')
    if os.path.exists(os.path.join(FOLDER, o.name + '.json')):
        p.error(f'there is already a network {o.name}')
    if layers[0] not in FIRST_WIDTHS or len(layers) > MOST_LAYERS or not all(1 <= n <= MOST_WIDTH for n in layers):
        p.error(f'--layers: first one of {FIRST_WIDTHS}, at most {MOST_LAYERS} layers of at most {MOST_WIDTH}')
    if not set(o.blocks.split(',')) <= set(Boards.BLOCKS):
        p.error(f'--blocks: some of {",".join(Boards.BLOCKS)}')
    if not (o.epochs > 0 and o.batch > 0 and o.rate > 0 and o.decay >= 0 and 0 <= o.search <= 1 and 0 <= o.decided <= 1 and 0 < o.share <= 1):
        p.error('a number is out of range')
    return o


def read(o):
    first = load(FIRST)
    _, chosen, rest = split(first)
    parts = [first[rest] if os.path.realpath(path) == os.path.realpath(FIRST) else load(path) for path in o.data]
    parts = [part[part['game'] // 10 % 100 < o.share * 100] for part in parts]
    train = np.concatenate(parts)
    # Two files can have games with the same number
    games = sum(len(np.unique(part['game'])) for part in parts)
    if len(train) < o.batch:
        sys.exit(f'Only {len(train)} boards to train on, fewer than one batch')
    return train, games, first[chosen], old_loss(first, chosen)


def old_loss(first, chosen):
    """How well evaluate() does on the choosing games, if train/static_scores.py was run"""
    path = os.path.join(DATA, '10k.static.npy')
    if not os.path.exists(path):
        return None
    z = np.load(path)[chosen].astype('f8') / OLD_SCALE
    y = (first['result'][chosen] + 1) / 2
    return float((np.logaddexp(0, z) - y * z).mean())


def main():
    o = options()
    torch.manual_seed(o.seed)
    started = time.time()

    def tell(event, **facts):
        if o.events:
            print(json.dumps({'event': event, 'seconds': round(time.time() - started, 1), **facts}), flush=True)

    train, games, choose, baseline = read(o)
    train, choose = Boards(train, o.device), Boards(choose, o.device)
    settings = {k: v for k, v in vars(o).items() if k not in ('name', 'events')}
    model = build(settings).to(o.device)
    blocks, per_epoch = model.blocks, train.n // o.batch
    about = {'name': o.name, 'options': settings, 'parameters': model.size(), 'inputs': sum(Boards.BLOCKS[b] for b in blocks),
             'boards': train.n, 'baseline': baseline}
    tell('start', stepsPerEpoch=per_epoch, games=games, chooseBoards=choose.n, **about)

    opt = torch.optim.AdamW(model.parameters(), lr=o.rate, weight_decay=o.decay)
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, o.rate, total_steps=o.epochs * per_epoch, pct_start=0.1)
    label = o.search * torch.sigmoid(train.points / POINTS) + (1 - o.search) * train.result
    weight = torch.where(train.points.abs() < 200, 1., o.decided)
    loss_of = nn.functional.binary_cross_entropy_with_logits
    sample = torch.randperm(train.n, device=o.device)[:SAMPLE]
    decisive = choose.result != 0.5
    best, kept, history, told = None, None, [], time.time()
    for epoch in range(1, o.epochs + 1):
        order, total, since, seen = torch.randperm(train.n, device=o.device), 0., time.time(), 0
        for k in range(per_epoch):
            rows = order[k * o.batch:(k + 1) * o.batch]
            flip = torch.rand(len(rows), device=o.device) < 0.5
            loss = (loss_of(model(train.inputs(rows, blocks, flip)), label[rows], reduction='none') * weight[rows]).mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            schedule.step()
            total += loss.detach()
            seen += len(rows)
            if time.time() - told > 0.3:
                told = time.time()
                tell('step', epoch=epoch, step=k + 1, loss=loss.item(), rate=schedule.get_last_lr()[0], speed=round(seen / (told - since)))
        answer = predict(model, choose)
        now = {
            'epoch': epoch,
            'label': total.item() / per_epoch,
            'train': loss_of(predict(model, train, sample), train.result[sample]).item(),
            'choose': loss_of(answer, choose.result).item(),
            'right': ((answer > 0) == (choose.result > 0.5))[decisive].float().mean().item(),
            'rate': schedule.get_last_lr()[0],
        }
        if not all(math.isfinite(x) for x in now.values()):
            sys.exit('The loss is no longer a number. A lower learning rate usually helps.')
        history.append(now)
        if best is None or now['choose'] < best['choose']:
            best, kept = now, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        tell('epoch', best=best['epoch'], **now)

    model.load_state_dict(kept)
    os.makedirs(FOLDER, exist_ok=True)
    path = os.path.join(FOLDER, o.name)
    export(model, settings, path + '.bin')
    torch.save({'weights': kept, 'options': settings}, path + '.pt')
    facts = {**about, 'games': games, 'made': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
             'seconds': round(time.time() - started, 1), 'best': best, 'history': history}
    # Written last: a network without this file is unfinished
    with open(path + '.json', 'w') as f:
        json.dump(facts, f, indent=1)
    tell('done', **facts)
    if not o.events:
        print(json.dumps({k: facts[k] for k in ('name', 'parameters', 'seconds', 'best')}))


if __name__ == '__main__':
    main()
