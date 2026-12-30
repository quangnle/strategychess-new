// The House AI in rust-bot/ plays exactly like the JavaScript one: the same turn, score,
// depth and number of boards searched, on boards from real games with every hero.
//
//   cargo build --release --manifest-path rust-bot/Cargo.toml
//   node tools/test-house-rust.js [games]
//
// Every level is compared with a small limit on many boards, and with its real limit on a few.

import { spawnSync } from 'child_process';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker, isMainThread, parentPort } from 'worker_threads';
import { createMatch, mulberry32 } from './selfplay.js';
import { LEVELS, planSteps, planTurn } from '../ai-processor/search/levels.js';
import { SearchState, snapshotFromGameLogic } from '../ai-processor/search/search-state.js';
import { Minimax } from '../ai-processor/search/minimax.js';
import { moveToPlan } from '../ai-processor/search/index.js';
import { applyLoggedAction } from '../core-logic/replay-actions.js';

const file = fileURLToPath(import.meta.url);
const program = path.resolve(path.dirname(file), '../rust-bot/target/release/taki-bot');
const SMALL = 5000;
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const TROOPS = ['Ranger', 'Tanker', 'Assassin'];
const engines = {};

// The two languages write the keys in a different order
const text = plan => JSON.stringify([plan.unitId, plan.dest?.row, plan.dest?.col, plan.action?.type, plan.action?.targetId]);

// planTurn of levels.js, but with the numbers behind the answer
function think(state, level, maxNodes) {
    const { expert = false, ...limits } = LEVELS[level];
    const engine = engines[expert] ||= new Minimax({ ttBits: 19, expert });
    engine.clear();
    const s = new SearchState(state);
    const from = performance.now();
    const { move, score, depth, nodes } = engine.search(s, { timeMs: Infinity, ...limits, ...(maxNodes && { maxNodes }) });
    const plan = moveToPlan(s, move);
    return { plan, score: s.currentTeam === 0 ? score : -score, depth, nodes, ms: performance.now() - from };
}

function boardsOf(g) {
    const rng = mulberry32(g * 6007 + 5);
    const pick = names => names[Math.floor(rng() * names.length)];
    const side = (teamId, hero) => ({ teamId, teamName: teamId, hero, units: Array.from({ length: 5 }, () => pick(TROOPS)) });
    const game = createMatch(side('blue', HEROES[g % 6]), side('red', pick(HEROES)));
    const boards = [];
    while (game.isGameEnd() === 0) {
        const state = snapshotFromGameLogic(game);
        boards.push(state);
        for (const [i, step] of planSteps(planTurn(state, 'easy')).entries()) {
            if (i > 0 && !game.currentTurnUnit) break; // the move ended the turn
            applyLoggedAction(game, step);
        }
    }
    return { boards, rng };
}

function compare(jobs) {
    const input = jobs.map(({ state, level, maxNodes }) => JSON.stringify({ state, house: level, ...(maxNodes && { maxNodes }) })).join('\n');
    const from = performance.now();
    const { stdout, stderr, status } = spawnSync(program, ['engine'], { input, encoding: 'utf8', maxBuffer: 2 ** 30 });
    if (status !== 0) throw new Error(stderr);
    const rust = performance.now() - from;
    const answers = stdout.trim().split('\n').map(line => JSON.parse(line));
    const wrong = [];
    let js = 0;
    jobs.forEach(({ state, level, maxNodes }, i) => {
        const a = think(state, level, maxNodes), b = answers[i];
        js += a.ms;
        const same = text(a.plan) === text(b.plan) && a.depth === b.depth && a.nodes === b.nodes
            && Math.fround(a.score) === Math.fround(b.score);
        if (!same) wrong.push({ level, maxNodes, js: a, rust: b });
    });
    return { count: jobs.length, wrong, js, rust };
}

if (!isMainThread) {
    parentPort.on('message', (g) => {
        const { boards, rng } = boardsOf(g);
        const levels = Object.keys(LEVELS);
        const small = boards.filter((_, i) => i % 4 === g % 4)
            .flatMap(state => levels.map(level => ({ state, level, maxNodes: level === 'easy' ? undefined : SMALL })));
        // One board for each game, the levels in turn
        const real = [{ state: boards[Math.floor(rng() * boards.length)], level: levels[1 + g % 3] }];
        parentPort.postMessage({ small: compare(small), real: compare(real) });
    });
} else {
    const games = Number(process.argv[2]) || 20;
    const sum = { small: { count: 0, wrong: [], js: 0, rust: 0 }, real: { count: 0, wrong: [], js: 0, rust: 0 } };
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(games, Math.max(1, os.cpus().length - 2)) }, () => new Promise((resolve, reject) => {
        const worker = new Worker(file);
        const more = () => (next < games ? worker.postMessage(next++) : worker.terminate().then(resolve));
        worker.on('error', reject);
        worker.on('message', (got) => {
            for (const kind of ['small', 'real']) {
                for (const key of ['count', 'js', 'rust']) sum[kind][key] += got[kind][key];
                sum[kind].wrong.push(...got[kind].wrong);
            }
            more();
        });
        more();
    })));
    for (const [kind, { count, wrong, js, rust }] of Object.entries(sum)) {
        console.log(`${kind === 'real' ? 'real limits' : `limit ${SMALL}`}: ${count} turns, ${wrong.length} different. JavaScript ${(js / 1000).toFixed(1)} s, Rust ${(rust / 1000).toFixed(1)} s`);
        for (const w of wrong.slice(0, 2)) console.log(JSON.stringify(w));
    }
    process.exit(sum.small.wrong.length || sum.real.wrong.length ? 1 : 0);
}
