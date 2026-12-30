// How strong is the Rust bot? Two players meet in pairs of games with the same armies,
// each side once, so neither army nor side favours anyone.
//
//   node tools/taki-bench.js --a '{"ms":300}' --b '{"house":"easy"}' --games 40
//
// A player is { house: level, maxNodes? } for the House AI (its copy in Rust, or the
// original with js: true), or the options of
// `taki-bot engine` ({ ms, nodes, depth, threads, squares, rootSquares }) plus
// { program } for another build.
//
// { network } makes a player of the Rust bot use another network file.
//
// --json prints the totals after every game, one JSON object per line, for rust-bot/app.
//
// --mine and --other fix the army of A and of B, as the hero and the numbers of Rangers,
// Tankers and Assassins: --mine Taki302 --other Ara221

import { spawn } from 'child_process';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { parseArgs } from 'util';
import { Worker, isMainThread, parentPort } from 'worker_threads';
import { createMatch, mulberry32 } from './selfplay.js';
import { snapshotFromGameLogic } from '../ai-processor/search/search-state.js';
import { planSteps, planTurn } from '../ai-processor/search/levels.js';
import { applyLoggedAction } from '../core-logic/replay-actions.js';

const file = fileURLToPath(import.meta.url);
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const TROOPS = ['Ranger', 'Tanker', 'Assassin'];

function player({ house, js, network, program = path.resolve(path.dirname(file), '../rust-bot/target/release/taki-bot'), ...options }) {
    if (house && js) return { think: async state => ({ plan: planTurn(state, house, options) }), close() {} };
    const child = spawn(program, ['engine'], {
        stdio: ['pipe', 'pipe', 'inherit'],
        env: { ...process.env, TAKI_NETWORK: network || '' }
    });
    const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    return {
        async think(state) {
            child.stdin.write(JSON.stringify({ state, threads: 1, house, ...options }) + '\n');
            const { value, done } = await lines.next();
            if (done) throw new Error('the bot stopped');
            return JSON.parse(value);
        },
        close: () => child.stdin.end()
    };
}

async function play({ blue, red, players }) {
    const game = createMatch({ teamId: 'blue', teamName: 'BLUE', ...blue }, { teamId: 'red', teamName: 'RED', ...red });
    const seats = players.map(player);
    const stats = players.map(() => ({ ms: 0, slowest: 0, turns: 0, depth: 0, nodes: 0 }));
    while (game.isGameEnd() === 0) {
        const seat = game.currentTurnTeamId === 'blue' ? 0 : 1;
        const from = performance.now();
        const { plan, depth = 0, nodes = 0 } = await seats[seat].think(snapshotFromGameLogic(game));
        const ms = performance.now() - from;
        const s = stats[seat];
        s.ms += ms; s.turns++; s.depth += depth; s.nodes += nodes; s.slowest = Math.max(s.slowest, ms);
        for (const [i, step] of planSteps(plan).entries()) {
            if (i > 0 && !game.currentTurnUnit) break; // the move ended the turn
            const { ok, error } = applyLoggedAction(game, step);
            if (!ok) throw new Error(`${error}: ${JSON.stringify(step)}`);
        }
    }
    seats.forEach(seat => seat.close());
    return { winner: game.isGameEnd(), rounds: game.roundNo, stats };
}

if (!isMainThread) {
    parentPort.on('message', async job => parentPort.postMessage(await play(job)));
} else {
    const { values } = parseArgs({ options: {
        a: { type: 'string', default: '{"ms":300}' }, b: { type: 'string', default: '{"house":"easy"}' },
        games: { type: 'string', default: '20' }, mine: { type: 'string' }, other: { type: 'string' },
        json: { type: 'boolean' }, seed: { type: 'string', default: '1' }, jobs: { type: 'string', default: String(Math.max(1, os.cpus().length - 2)) }
    } });
    const rng = mulberry32(Number(values.seed));
    const pick = names => names[Math.floor(rng() * names.length)];
    const random = () => ({ hero: pick(HEROES), units: Array.from({ length: 5 }, () => pick(TROOPS)) });
    const army = (text) => {
        const [, hero, counts] = /^(\w+?)(\d{3})$/.exec(text);
        return { hero, units: [...counts].flatMap((n, k) => Array(Number(n)).fill(TROOPS[k])) };
    };
    const fixed = values.mine || values.other;
    const a = JSON.parse(values.a), b = JSON.parse(values.b);
    const jobs = [];
    while (jobs.length < Number(values.games)) {
        const mine = values.mine ? army(values.mine) : random();
        const other = values.other ? army(values.other) : random();
        jobs.push({ aSeat: 0, blue: mine, red: other, players: [a, b] });
        // The same two armies again: with the players swapped, or if A keeps its army, the sides
        jobs.push(fixed
            ? { aSeat: 1, blue: other, red: mine, players: [b, a] }
            : { aSeat: 1, blue: mine, red: other, players: [b, a] });
    }
    let wins = 0, losses = 0, draws = 0, rounds = 0, next = 0;
    const total = [0, 1].map(() => ({ ms: 0, turns: 0, depth: 0, nodes: 0, slowest: 0 }));
    await Promise.all(Array.from({ length: Math.min(Number(values.jobs), jobs.length) }, () => new Promise((resolve, reject) => {
        const worker = new Worker(file);
        let job;
        const more = () => {
            job = jobs[next++];
            if (job) worker.postMessage(job);
            else worker.terminate().then(resolve);
        };
        worker.on('error', reject);
        worker.on('message', ({ winner, rounds: n, stats }) => {
            if (winner === 3) draws++;
            else if (winner - 1 === job.aSeat) wins++;
            else losses++;
            rounds += n;
            stats.forEach((s, seat) => {
                const sum = total[seat === job.aSeat ? 0 : 1];
                for (const key of ['ms', 'turns', 'depth', 'nodes']) sum[key] += s[key];
                sum.slowest = Math.max(sum.slowest, s.slowest);
            });
            if (values.json) console.log(JSON.stringify({ wins, losses, draws, rounds, games: jobs.length, sides: total }));
            more();
        });
        more();
    })));
    if (!values.json) {
        const share = (wins + draws / 2) / jobs.length;
        const error = Math.sqrt(share * (1 - share) / jobs.length);
        console.log(`A ${values.a} vs B ${values.b}, armies ${values.mine || 'random'} vs ${values.other || 'random'}`);
        console.log(`A won ${wins}, lost ${losses}, drew ${draws}: ${(share * 100).toFixed(0)}% ±${(error * 100).toFixed(0)}, ${(rounds / jobs.length).toFixed(1)} rounds`);
        total.forEach((s, k) => console.log(`  ${'AB'[k]}: ${(s.ms / s.turns).toFixed(0)} ms a turn, slowest ${s.slowest.toFixed(0)}, depth ${(s.depth / s.turns).toFixed(1)}`));
    }
}
