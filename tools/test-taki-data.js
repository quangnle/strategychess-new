// The games the Rust bot plays against itself (rust-bot/, `taki-bot selfplay`) are real
// games: every recorded turn is played again with the JavaScript rules and must lead to
// the next recorded board, and the last one to the recorded result.
//
//   cargo build --release --manifest-path rust-bot/Cargo.toml
//   node tools/test-taki-data.js

import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createMatch } from './selfplay.js';
import {
    SearchState, EF_ADJACENT_PENALTY, EF_LOCK, EF_DASH, EF_SUICIDE, AB_BERSERK, AB_SUICIDE,
    ACT_ATTACK, ACT_HEAL, ACT_SACRIFICE, ACT_SUICIDE, NO_DEST, N_CELLS, ONGOING,
    moveUnit, moveDest, moveAction, moveTarget
} from '../ai-processor/search/search-state.js';

const RECORD = 80;
const KINDS = ['Base', 'Ranger', 'Tanker', 'Assassin', 'Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const program = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../rust-bot/target/release/taki-bot');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-selfplay-'));
let fail = 0;
function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}

function run(name, ...options) {
    const out = path.join(dir, name);
    const child = spawn(program, ['selfplay', '--games', '80', '--nodes', '2000', '--out', out, ...options], { stdio: ['ignore', 'ignore', 'inherit'] });
    return new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('exit', code => (code === 0 ? resolve(fs.readFileSync(out)) : reject(new Error(`exit ${code}`))));
    });
}

function decode(buffer, at) {
    const bytes = from => [...buffer.subarray(at + from, at + from + 14)];
    return {
        kinds: bytes(0), cells: bytes(14), hp: bytes(28), conditions: bytes(42),
        ended: buffer.readUInt16LE(at + 56), round: buffer[at + 58], priority: buffer[at + 59], current: buffer[at + 60],
        result: buffer.readInt8(at + 61), turn: buffer.readUInt16LE(at + 62), score: buffer.readFloatLE(at + 64),
        move: buffer.readUInt32LE(at + 68), game: Number(buffer.readBigUInt64LE(at + 72))
    };
}

function newMatch({ kinds }) {
    const side = (teamId, from) => ({ teamId, teamName: teamId, hero: KINDS[kinds[from]], units: kinds.slice(from + 1, from + 6).map(kind => KINDS[kind]) });
    return new SearchState(createMatch(side('blue', 0), side('red', 7)));
}

function toState(record) {
    const s = newMatch(record);
    s.occ.fill(-1);
    for (let i = 0; i < 14; i++) {
        const alive = record.hp[i] > 0, condition = record.conditions[i];
        s.hp[i] = record.hp[i];
        s.row[i] = alive ? Math.floor(record.cells[i] / 11) : -1;
        s.col[i] = alive ? record.cells[i] % 11 : -1;
        if (alive) s.occ[record.cells[i]] = i;
        s.lockDur[i] = condition >> 1 & 3;
        s.dashDur[i] = condition >> 3 & 3;
        s.dashValX2[i] = s.dashDur[i] ? 2 : 0;
        s.effects[i] = (condition & 1 ? EF_ADJACENT_PENALTY : 0) | (s.lockDur[i] ? EF_LOCK : 0) | (s.dashDur[i] ? EF_DASH : 0);
        if (s.abilities[i] & AB_SUICIDE && s.hp[i] === 1) s.effects[i] |= EF_SUICIDE;
        if (condition >> 5 & 1) {
            s.abilities[i] &= ~AB_BERSERK;
            s.speedX2[i] += 2;
        }
    }
    s.endedMask = record.ended;
    s.roundNo = record.round;
    s.priorityTeam = record.priority;
    s.currentTeam = record.current;
    return s;
}

const summary = s => JSON.stringify([
    Array.from(s.hp, hp => Math.max(0, hp)), Array.from(s.row, (row, i) => (s.hp[i] > 0 ? row * 11 + s.col[i] : -1)),
    Array.from(s.effects, (effects, i) => (s.hp[i] > 0 ? [effects & 7, s.lockDur[i], s.dashDur[i], s.speedX2[i]] : 0)),
    s.endedMask, s.roundNo, s.priorityTeam, s.currentTeam
]);

function isLegal(s, move) {
    const i = moveUnit(move), dest = moveDest(move), action = moveAction(move), target = moveTarget(move);
    if (s.team[i] !== s.currentTeam || s.hp[i] <= 0 || s.isBase[i] || s.endedMask & (1 << i)) return false;
    if (dest !== NO_DEST && (s.effects[i] & EF_LOCK || !s.reachableCells(i).includes(dest))) return false;
    const cell = dest === NO_DEST ? s.idx(i) : dest;
    const away = target === i ? 0 : Math.abs(Math.floor(cell / 11) - s.row[target]) + Math.abs(cell % 11 - s.col[target]);
    const friend = s.team[target] === s.team[i] && s.hp[target] > 0 && s.hp[target] < s.maxHp[target];
    if (action === ACT_ATTACK) return s.team[target] !== s.team[i] && s.hp[target] > 0 && away <= s.range[i] && !(s.effects[i] & EF_ADJACENT_PENALTY);
    if (action === ACT_HEAL) return friend && away <= s.magicRange[i];
    if (action === ACT_SACRIFICE) return friend && away === 1 && s.hp[i] > 1;
    if (action === ACT_SUICIDE) return s.name[i] === 'Nizza' && s.hp[i] === 1;
    return true;
}

try {
    const [data, again, other] = await Promise.all([run('a', '--jobs', '4'), run('b', '--jobs', '2'), run('c', '--jobs', '2', '--seed', '2')]);
    check('whole records', data.length > 0 && data.length % RECORD === 0, data.length);
    const sorted = buffer => Array.from({ length: buffer.length / RECORD }, (_, k) => buffer.subarray(k * RECORD, (k + 1) * RECORD).toString('hex')).sort().join();
    check('the same seed gives the same games on any number of threads', sorted(data) === sorted(again));
    // As if it was stopped in the middle of writing a game
    fs.writeFileSync(path.join(dir, 'd'), data.subarray(0, Math.floor(data.length / 3) + 7));
    check('a file that was cut short is finished as if nothing happened', sorted(await run('d', '--resume')) === sorted(data));
    check('another seed gives other games', sorted(data) !== sorted(other));

    const games = new Map();
    for (let at = 0; at < data.length; at += RECORD) {
        const record = decode(data, at);
        if (!games.has(record.game)) games.set(record.game, []);
        games.get(record.game).push(record);
    }
    check('every game is there', games.size === 80, games.size);

    const wrong = { move: 0, next: 0, result: 0, home: 0 };
    let followed = 0, ends = 0, agree = 0, clear = 0;
    for (const records of games.values()) {
        records.forEach((record, k) => {
            const s = toState(record);
            // Who has not had a turn in round 0 still stands where the game put it
            const home = newMatch(record);
            for (let i = 0; i < 14; i++) if (record.round === 0 && !(record.ended & (1 << i)) && s.hp[i] > 0 && s.idx(i) !== home.idx(i)) wrong.home++;
            if (!isLegal(s, record.move)) wrong.move++;
            s.make(record.move);
            const next = records[k + 1];
            if (next?.turn === record.turn + 1) {
                followed++;
                if (summary(s) !== summary(toState(next))) wrong.next++;
            } else if (!next && s.gameResult() !== ONGOING) {
                ends++;
                if ([0, 1, -1, 0][s.gameResult()] !== record.result) wrong.result++;
            }
            if (Math.abs(record.score) > 150) {
                clear++;
                if (Math.sign(record.score) === record.result) agree++;
            }
        });
    }
    check(`${followed} turns lead to the next recorded board`, followed > 1000 && wrong.next === 0, wrong);
    check('every recorded turn is legal', wrong.move === 0, wrong);
    check('units start where the game puts them', wrong.home === 0, wrong);
    check(`${ends} games end with the recorded result`, ends > 60 && wrong.result === 0, wrong);
    check(`a clear lead mostly wins (${Math.round(agree / clear * 100)}%)`, agree / clear > 0.7);
    check('cells are on the board', [...games.values()].flat().every(({ cells, hp }) => cells.every((cell, i) => (hp[i] ? cell < N_CELLS : cell === 255))));
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
