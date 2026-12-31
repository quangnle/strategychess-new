// A person playing their own bot: the match stays private, the person can move,
// and undo puts the board back.
//
//   node tools/test-practice.js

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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-practice-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
let fail = 0;
const sockets = [];

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 10000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(40)) {
        const value = await test();
        if (value) return value;
    }
    throw new Error(`timed out: ${test}`);
}

function person(name) {
    const id = loginWithIdentity('google', name);
    setUserName(id, name);
    const cookie = `u.${crypto.randomBytes(32).toString('base64url')}`;
    getDb().prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)')
        .run(crypto.createHash('sha256').update(cookie).digest('hex'), id, new Date().toISOString(), Date.now() + 1e7);
    const call = (method, url, body) => fetch(origin + url, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: `sc_session=${cookie}` },
        body: body && JSON.stringify(body)
    }).then(res => res.json());
    return { id, cookie, call, ...createBot(id, `${name} Bot`) };
}

function runBot(token) {
    const socket = io(`${origin}/bot`, { forceNew: true });
    sockets.push(socket);
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    socket.on('bot:match', ({ matchId }) => socket.emit('bot:join', { matchId }));
    socket.on('bot:your_turn', ({ matchId, publicState }) => {
        socket.emit('bot:action', { matchId, seq: publicState.seq, ...publicState.legalActions[0] });
    });
    return socket;
}

function playAs(cookie, matchId) {
    const socket = io(`${origin}/game`, { forceNew: true, extraHeaders: { Cookie: `sc_session=${cookie}` } });
    sockets.push(socket);
    const seen = { socket, joined: null, actions: [], undone: null, error: null };
    socket.on('connect', () => socket.emit('game:authenticate'));
    socket.on('game:authenticated', () => socket.emit('game:join', { matchId }));
    socket.on('game:joined', data => { seen.joined = data; });
    socket.on('game:action_result', data => { seen.actions.push(data); });
    socket.on('game:undone', data => { seen.undone = data; });
    socket.on('game:action_error', data => { seen.error = data; });
    return seen;
}

const owner = person('An An');
const other = person('Binh');
closeDb();

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log],
    env: { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'), BOT_TURN_MS: 8000, PVP_TURN_MS: 8000 }
});

try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false), 20000);

    check('practice needs the bot online', (await owner.call('POST', '/api/bots/practice', { botId: owner.bot.id })).code === 'bot_offline');

    runBot(owner.token);
    await until(async () => (await owner.call('GET', '/api/bots')).bots[0]?.online);

    const started = await owner.call('POST', '/api/bots/practice', {
        botId: owner.bot.id,
        botTeam: 'red',
        roster: { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] }
    });
    check('the owner can start a match against their bot', started.success && started.playUrl?.includes(started.matchId), started);
    const { matchId } = started;

    const live = await fetch(`${origin}/api/matches/live`).then(res => res.json());
    check('the practice match stays off the public list', !(live.matches || []).some(match => match.id === matchId), live);

    const strangerState = await fetch(`${origin}/api/matches/${matchId}/public-state`).then(res => res.json());
    check('a stranger cannot read the board', strangerState.success !== true, strangerState);
    const ownerState = await owner.call('GET', `/api/matches/${matchId}/public-state`);
    check('the owner can read the board', ownerState.success === true && ownerState.state, ownerState);

    const spy = io(`${origin}/game`, { forceNew: true, extraHeaders: { Cookie: `sc_session=${other.cookie}` } });
    sockets.push(spy);
    const spyError = new Promise(resolve => spy.on('error', resolve));
    spy.emit('game:spectate', { matchId });
    check('a stranger cannot watch', /private|not found|Spectating/i.test((await spyError).message || ''), await spyError);

    const player = playAs(owner.cookie, matchId);
    await until(() => player.joined);
    check('the player sits down in a practice match', player.joined.practice === true, player.joined);
    check('the think clock is running', player.joined.clock?.deadline > Date.now(), player.joined.clock);

    await until(() => player.joined.gameState?.gameBoard?.currentTurnTeamId === player.joined.playerInfo.teamId
        || player.actions.length > 0, 8000);

    const myTurn = () => {
        const board = player.actions.at(-1)?.gameState?.gameBoard || player.joined.gameState.gameBoard;
        return board.currentTurnTeamId === player.joined.playerInfo.teamId;
    };
    await until(myTurn, 8000);
    const before = JSON.stringify((player.actions.at(-1)?.gameState || player.joined.gameState).gameBoard.alreadyEndedTurnUnits || []);
    player.socket.emit('game:action', { matchId, action: 'end_turn', actionData: {} });
    await until(() => player.actions.some(item => item.playerId === owner.id));
    check('the person can skip a unit', player.actions.some(item => item.playerId === owner.id && item.canUndo), player.actions.at(-1));

    await until(() => player.actions.some(item => item.playerId === owner.bot.id), 8000);
    player.socket.emit('game:undo', { matchId });
    await until(() => player.undone);
    const after = JSON.stringify(player.undone.gameState.gameBoard.alreadyEndedTurnUnits || []);
    check('undo puts the board back', after === before && player.undone.canUndo === false, { before, after, undone: player.undone.canUndo });

    const catalog = await owner.call('GET', `/api/replays/${matchId}`);
    check('the owner can open the replay', !catalog.error, catalog);
    const hidden = await other.call('GET', `/api/replays/${matchId}`);
    check('someone else cannot open the replay', !!hidden.error || hidden.private !== true && !hidden.matchId, hidden);
} catch (error) {
    fail++;
    console.log('  HỎNG ', error);
} finally {
    for (const socket of sockets) socket.close();
    server.kill();
    console.log(fail ? `\n${fail} chỗ hỏng` : '\nTất cả đều đạt');
    process.exit(fail ? 1 : 0);
}
