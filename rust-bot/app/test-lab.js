// The app without its window, in a folder of its own: real trainings and real matches.
//
//   npm test

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Lab, ROOT, share } from './lab.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'taki-lab-'));
for (const name of ['10k.bin', '10k.static.npy']) fs.symlinkSync(path.join(ROOT, 'data', name), path.join(data, name));
const idle = lab => new Promise((resolve) => {
    const look = () => { if (!lab.job && !lab.queue.length) { lab.off('change', look); resolve(); } };
    lab.on('change', look);
    look();
});
const until = (lab, test) => new Promise((resolve) => {
    const look = () => { if (test()) { lab.off('change', look); resolve(); } };
    lab.on('change', look);
    look();
});
const basic = { count: 1, seed: 0, files: ['10k.bin'], layers: '64,32', activation: 'crelu', epochs: 1, batch: 1024 };
const fight = { network: 'v3', against: { network: 'v1' }, games: 100, limit: { ms: 20 }, crown: true };

try {
    const lab = new Lab({ data });
    assert.deepEqual(lab.state().problems, []);

    // Wrong numbers never start anything
    for (const wrong of [{ count: 0 }, { seed: -1 }, { files: [] }, { files: ['../10k.bin'] }]) assert.throws(() => lab.train({ ...basic, ...wrong }));
    assert.equal(lab.job, null);

    // A network that sees almost nothing, twice, and one that sees everything
    lab.train({ ...basic, count: 2, blocks: 'globals', share: 0.05, layers: '32' });
    lab.train({ ...basic, epochs: 2 });
    await idle(lab);
    assert.deepEqual(lab.networks.map(n => n.name), ['v1', 'v2', 'v3']);
    assert.deepEqual(lab.networks.map(n => n.options.seed), [0, 1, 0]);
    assert.equal(lab.saved.best, 'v1', 'the first network is the best until one beats it');
    assert.equal(lab.networks[2].history.length, 2);
    assert.ok(lab.networks[2].best.choose < lab.networks[2].baseline && lab.networks[2].baseline < lab.networks[0].best.choose);

    // What train.py refuses is reported, and the queue goes on
    lab.train({ ...basic, layers: '65' });
    await idle(lab);
    assert.match(lab.last.train.failed, /--layers/);

    for (const wrong of [{ network: 'x' }, { against: { house: 'x' } }, { against: { network: 'v3' } }, { games: 1 }, { limit: { ms: 1 } }, { mine: 'Taki999' }, { mine: 'Bob203' }]) {
        assert.throws(() => lab.match({ ...fight, ...wrong }));
    }
    // Fixed armies or a fixed depth do not give the title
    lab.match({ ...fight, limit: { depth: 2 } });
    lab.match({ ...fight, games: 10, against: { house: 'easy' }, mine: 'Taki203' });
    await idle(lab);
    assert.equal(lab.saved.best, 'v1');
    assert.equal(lab.saved.matches.length, 2);
    for (const m of lab.saved.matches) {
        assert.equal(m.wins + m.losses + m.draws, m.games);
        assert.ok(m.sides.every(s => s.turns > 0 && s.depth / s.turns >= 1 && s.nodes > 0));
    }
    assert.ok(share(lab.saved.matches[0]) > 0.6);

    lab.match(fight);
    await idle(lab);
    assert.equal(lab.saved.best, 'v3');
    assert.ok(lab.saved.crowns.at(-1).share > 0.6);

    // Stopping a match keeps what was played and leaves no program behind
    lab.match({ ...fight, network: 'v1', against: { house: 'medium' }, games: 1000 });
    lab.match(fight);
    await until(lab, () => lab.job?.wins + lab.job?.losses >= 2);
    lab.clearQueue();
    const group = lab.child.pid;
    process.kill(-group, 0);
    lab.cancel(lab.job.id);
    await idle(lab);
    const stopped = lab.saved.matches.at(-1);
    assert.ok(stopped.stopped && !stopped.done && lab.saved.matches.length === 4);
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.throws(() => process.kill(-group, 0), 'every program of the match has ended');

    // Stopping a training leaves no half network
    lab.train({ ...basic, epochs: 100 });
    await until(lab, () => lab.job?.history.length);
    lab.cancel(lab.job.id);
    await idle(lab);
    assert.equal(lab.networks.length, 3);

    await assert.rejects(lab.remove('v3'), /tốt nhất/);
    await lab.remove('v2');
    assert.deepEqual(fs.readdirSync(path.join(data, 'networks')).sort(), ['v1.bin', 'v1.json', 'v1.pt', 'v3.bin', 'v3.json', 'v3.pt']);

    // Everything is still there the next time
    const again = new Lab({ data });
    assert.equal(again.saved.best, 'v3');
    assert.equal(again.saved.matches.length, 4);
    assert.equal(again.freeName(), 'v4');
    console.log('Everything works');
} finally {
    fs.rmSync(data, { recursive: true });
}
