// What a bot hears after a wrong action, and how a match ends for one that stops
// answering. Runs on a throwaway server with short time limits.
//
//   node tools/test-bot-errors.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { createBot } from '../services/botStore.js';
import { closeDb } from '../services/db.js';
import { loginWithIdentity } from '../services/users.js';
import { openAiPage } from './ai-page.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-errors-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
const TURN_MS = 1000;
let fail = 0;
const sockets = [];

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 15000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
        const value = await test();
        if (value) return value;
    }
    throw new Error(`timed out: ${test}`);
}
const stateOf = async matchId => (await fetch(`${origin}/api/matches/${matchId}/public-state`).then(res => res.json())).state;

const owner = loginWithIdentity('google', 'tester');
const { bot, token } = createBot(owner, 'Tester');

// A new match against House AI. `answer` is called on every bot:your_turn.
async function start(answer = () => {}) {
    const { matchId, watchUrl } = await fetch(`${origin}/api/bots/matches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ level: 'easy', botTeam: 'blue' })
    }).then(res => res.json());
    sockets.push(openAiPage(origin, watchUrl).socket);
    const socket = io(`${origin}/bot`, { forceNew: true, reconnection: false });
    sockets.push(socket);
    const events = [];
    const all = name => events.filter(event => event.name === name).map(event => event.data);
    const act = action => socket.emit('bot:action', { matchId, ...action });
    socket.onAny((name, data) => events.push({ name, data }));
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:join', { matchId }));
    socket.on('bot:your_turn', ({ publicState }) => answer(publicState, act, all('bot:your_turn').length));
    await until(() => all('bot:your_turn').length);
    return { matchId, socket, events, all, act };
}

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log],
    env: {
        ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'),
        BOT_TURN_MS: TURN_MS, BOT_MAX_TIMEOUTS: 3, RECONNECT_GRACE_MS: 4500
    }
});

async function testMessages() {
    const game = await start();
    const { seq, legalActions, teams } = game.all('bot:your_turn')[0].publicState;
    const { unitId } = legalActions[0];
    const enemy = teams.red.units.find(unit => unit.name !== 'Base').id;
    const cases = [
        ['illegal_action', { seq, action: 'move', unitId, row: 0, col: 0 }],
        ['missing_field', { seq, action: 'move', row: 9, col: 3 }],
        ['missing_field', { action: 'end_turn', unitId }],
        ['missing_field', { seq, action: 'move', unitId }],
        ['missing_field', { seq, action: 'attack', unitId }],
        ['illegal_action', { seq, action: 'attack', unitId, targetId: enemy }],
        ['unknown_action', { seq, action: 'fly', unitId }],
        ['missing_field', { seq }],
        ['unit_not_found', { seq, action: 'end_turn', unitId: 'nobody' }],
        ['not_your_unit', { seq, action: 'end_turn', unitId: enemy }],
        ['stale_seq', { seq: seq + 5, action: 'end_turn', unitId }]
    ];
    cases.forEach(([, action]) => game.act(action));
    await until(() => game.all('bot:action_error').length >= cases.length);
    const errors = game.all('bot:action_error').slice(0, cases.length);
    check('every mistake has its own code', cases.every(([code], i) => errors[i].code === code), errors);
    check('no internal error text reaches the bot', errors.every(({ error }) => error && !/undefined|properties/.test(error)), errors);
    check('the bot is asked again 3 times, not more', errors.filter(({ retry }) => retry).length === 3 &&
        errors.slice(0, 3).every(({ retry }) => retry), errors.map(({ retry }) => retry));
    const asked = game.all('bot:your_turn').filter(({ publicState }) => publicState.seq === seq);
    check('asking again repeats the same turn', asked.length === 4 && asked.every(turn => turn.yourTurn && turn.publicState.legalActions.length));

    game.act({ seq, ...legalActions.find(({ action }) => action === 'move') });
    await until(() => game.all('bot:state').some(({ playerId }) => playerId === bot.id));
    check('a correct action still works after the mistakes', true);
    game.socket.close();
}

async function testRetry() {
    // Wrong first, right when asked again: no time is lost
    const wrong = new Set();
    const game = await start((state, act) => {
        const first = !wrong.has(state.seq);
        wrong.add(state.seq);
        act({ seq: state.seq, ...(first ? { action: 'attack', unitId: state.legalActions[0].unitId, targetId: 'nobody' } : state.legalActions.at(-1)) });
    });
    await until(() => wrong.size >= 8);
    const errors = game.all('bot:action_error');
    check('a bot that corrects itself keeps playing without timeouts', errors.length >= 7 && errors.every(({ code }) => code === 'illegal_action'), errors);
    game.socket.close();
}

async function testHanging() {
    const game = await start();
    const [ended] = await until(() => game.all('bot:ended').length && game.all('bot:ended'));
    check('a bot that never answers loses', ended.winner === 'red' && ended.publicState.endReason === 'bot_timeout', ended.publicState.endReason);
    const timeouts = game.all('bot:action_error');
    check('it is warned at every timeout', timeouts.length === 3 && timeouts.every(({ code }) => code === 'timeout') &&
        /1 of 3/.test(timeouts[0].error) && /lost/.test(timeouts[2].error), timeouts);
    const { matches } = await fetch(`${origin}/api/profiles/bots/${bot.id}/matches`).then(res => res.json());
    check('the history shows why', matches.find(match => match.id === game.matchId)?.endReason === 'timeout', matches);
}

async function testReset() {
    // Answers every third request only: never 3 timeouts in a row
    const game = await start((state, act, count) => {
        if (count % 3 === 0) act({ seq: state.seq, ...state.legalActions.at(-1) });
    });
    await until(() => game.all('bot:your_turn').length >= 6);
    check('a valid action resets the count', game.all('bot:action_error').length >= 3 && (await stateOf(game.matchId)).status === 'active');
    game.socket.close();
}

async function testDisconnected() {
    const game = await start();
    game.socket.close();
    await wait(TURN_MS * 3 + 700); // three of its turns have run out
    check('a disconnected bot keeps its time to come back', (await stateOf(game.matchId)).status === 'active');
    const state = await until(async () => { const s = await stateOf(game.matchId); return s.status === 'finished' && s; });
    check('then it loses for being away', state.endReason === 'bot_disconnected' && state.winner === 'red', state.endReason);
}

try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false), 20000);
    // Separate matches, so they can run side by side
    const results = await Promise.allSettled([testMessages(), testRetry(), testHanging(), testReset(), testDisconnected()]);
    for (const { reason } of results) if (reason) check('test crashed', false, reason.stack);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    closeDb();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('no server errors', !/TypeError|ReferenceError|Match log failed|Error handling/.test(text), text.match(/.*(TypeError|ReferenceError|Match log failed|Error handling).*/)?.[0]);
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
