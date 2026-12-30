// Bot-versus-bot timeouts are written down with the clock that actually ran.
//
//   node tools/test-bot-incidents.js

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { createBot } from '../services/botStore.js';
import { closeDb, getDb } from '../services/db.js';
import { loginWithIdentity, setUserName } from '../services/users.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-incidents-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
const TURN_MS = 800;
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

function owner(name) {
    const id = loginWithIdentity('google', name);
    setUserName(id, name);
    const cookie = `u.${crypto.randomBytes(32).toString('base64url')}`;
    getDb().prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)')
        .run(crypto.createHash('sha256').update(cookie).digest('hex'), id, new Date().toISOString(), Date.now() + 6e5);
    return { id, cookie, ...createBot(id, `${name} Bot`) };
}
const call = (who, method, url, body) => fetch(origin + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: `sc_session=${who.cookie}` },
    body: body && JSON.stringify(body)
}).then(res => res.json());

function puppet(token, play) {
    const socket = io(`${origin}/bot`, { forceNew: true, reconnection: false });
    sockets.push(socket);
    const bot = { socket, matchId: null, turns: [], errors: [] };
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    socket.on('bot:match', ({ matchId }) => {
        bot.matchId = matchId;
        socket.emit('bot:join', { matchId });
    });
    socket.on('bot:your_turn', data => {
        bot.turns.push(data);
        play?.(bot, data);
    });
    socket.on('bot:action_error', data => bot.errors.push(data));
    return bot;
}

const incidents = () => {
    const file = path.join(dir, 'bot-incidents.jsonl');
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
};

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log],
    env: {
        ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'),
        BOT_TURN_MS: TURN_MS, BOT_MAX_TIMEOUTS: 2, RECONNECT_GRACE_MS: 4000
    }
});

try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false), 20000);
    const anh = owner('Anh');
    const binh = owner('Binh');

    const steady = puppet(anh.token, (bot, data) => {
        const pick = data.publicState.legalActions.find(action => action.action === 'end_turn')
            || data.publicState.legalActions[0];
        bot.socket.emit('bot:action', { matchId: data.matchId, seq: data.publicState.seq, ...pick });
    });
    const silent = puppet(binh.token);
    await until(() => steady.socket.connected && silent.socket.connected);

    const { room } = await call(anh, 'POST', '/api/rooms', { botId: anh.bot.id });
    await call(binh, 'POST', `/api/rooms/${room.id}/join`, { key: room.key, botId: binh.bot.id });
    const matchId = await until(() => steady.matchId && silent.matchId === steady.matchId && steady.matchId);

    const firstTimeout = await until(() => silent.errors.find(error => error.code === 'timeout'));
    const afterSkip = incidents();
    const timeoutRow = afterSkip.find(row => row.kind === 'timeout' && row.matchId === matchId);
    check('a silent bot versus another bot writes a timeout incident', !!timeoutRow, afterSkip);
    check('the incident names the silent bot and the match', timeoutRow?.botName === 'Binh Bot' && timeoutRow?.opponentName === 'Anh Bot', timeoutRow);
    check('the clock ran at least the allowed time', timeoutRow && timeoutRow.elapsedMs >= TURN_MS && timeoutRow.allowedMs === TURN_MS && timeoutRow.early === false, timeoutRow);
    check('the skipped unit is recorded', !!timeoutRow?.unitId && timeoutRow.connected === true, timeoutRow);

    const lateTurn = silent.turns[0];
    silent.socket.emit('bot:action', {
        matchId,
        seq: lateTurn.publicState.seq,
        ...lateTurn.publicState.legalActions.find(action => action.action === 'end_turn')
    });
    await until(() => silent.errors.some(error => error.code === 'stale_seq' || error.code === 'not_your_turn'));
    const afterLate = await until(() => {
        const rows = incidents();
        return rows.some(row => row.kind === 'late_refusal' && row.matchId === matchId) && rows;
    });
    const refusal = afterLate.find(row => row.kind === 'late_refusal');
    check('an answer that arrives after the skip is logged as a late refusal', refusal?.afterTimeout === true, refusal);

    const ended = await until(async () => {
        const state = (await fetch(`${origin}/api/matches/${matchId}/public-state`).then(res => res.json())).state;
        return state?.status === 'finished' && state;
    });
    check('two timeouts in a row lose the match', ended.endReason === 'bot_timeout', ended.endReason);
    check('the forfeit is logged too', incidents().some(row => row.kind === 'timeout_forfeit' && row.matchId === matchId), incidents());

    const replay = await fetch(`${origin}/api/replays/${matchId}`).then(res => res.json());
    check('the replay marks the skipped unit as a timeout', replay.actions?.some(action => action.cause === 'timeout'), replay.actions);

    const timely = incidents().filter(row => row.botName === 'Anh Bot' && row.kind !== 'late_refusal');
    check('the bot that answered in time has no timeout incident', timely.length === 0, timely);
    check('the first timeout warning reached the silent bot', firstTimeout.retry === false, firstTimeout);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    closeDb();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('the server log names the incident', /\[bot-incident\] timeout /.test(text), text.match(/.*bot-incident.*/)?.[0]);
    check('no server errors', !/TypeError|ReferenceError|Bot incident log failed|Error handling/.test(text), text.match(/.*(TypeError|ReferenceError|Bot incident log failed|Error handling).*/)?.[0]);
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
