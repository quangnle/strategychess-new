// Chat of a match: only its players and watchers see it, and it is gone when the match ends.
//
//   node tools/test-match-chat.js

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-match-chat-'));
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
const { getDb } = await import('../services/db.js');
const { createBot } = await import('../services/botStore.js');
const { loginWithIdentity, setUserName } = await import('../services/users.js');

const port = await freePort();
const origin = `http://localhost:${port}`;
let fail = 0;
function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 8000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
        const value = await test();
        if (value) return value;
    }
    throw new Error(`timed out: ${test}`);
}
const once = (socket, event) => new Promise(resolve => socket.once(event, resolve));

function person(name) {
    const id = loginWithIdentity('google', name);
    setUserName(id, name);
    const cookie = `u.${crypto.randomBytes(32).toString('base64url')}`;
    getDb().prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .run(crypto.createHash('sha256').update(cookie).digest('hex'), id, new Date().toISOString(), Date.now() + 600000);
    const call = (method, url, body) => fetch(origin + url, {
        method, headers: { 'Content-Type': 'application/json', Cookie: `sc_session=${cookie}` }, body: body && JSON.stringify(body)
    }).then(res => res.json());
    return { id, cookie, call, ...createBot(id, `${name} Bot`) };
}

function watcher(cookie) {
    const socket = io(`${origin}/game`, { forceNew: true, extraHeaders: cookie ? { Cookie: `sc_session=${cookie}` } : {} });
    socket.got = [];
    socket.on('match_chat:message', message => socket.got.push(message));
    return socket;
}

function runBot(token) {
    const socket = io(`${origin}/bot`, { forceNew: true });
    const bot = { socket, matchId: null };
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    socket.on('bot:match', ({ matchId }) => { bot.matchId = matchId; socket.emit('bot:join', { matchId }); });
    return bot;
}

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log],
    env: { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'), BOT_TURN_MS: 600000, RECONNECT_GRACE_MS: 500 }
});
const sockets = [];
try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false));
    const an = person('Anh');
    const binh = person('Binh');
    const bots = [runBot(an.token), runBot(binh.token)];
    sockets.push(...bots.map(bot => bot.socket));
    await wait(300);
    const { room } = await an.call('POST', '/api/rooms', { botId: an.bot.id });
    await binh.call('POST', `/api/rooms/${room.id}/join`, { key: room.key, botId: binh.bot.id });
    const matchId = await until(async () => (await an.call('GET', `/api/rooms/${room.id}`)).room?.matchId);

    const one = watcher(), two = watcher(), outsider = watcher();
    sockets.push(one, two, outsider);
    await Promise.all([once(one, 'connect'), once(two, 'connect'), once(outsider, 'connect')]);
    one.emit('match_chat:join', { matchId });
    await once(one, 'match_chat:history');
    two.emit('match_chat:join', { matchId });
    await once(two, 'match_chat:history');

    one.emit('match_chat:send', { matchId, message: '  xin chào  ' });
    await until(() => two.got.length === 1);
    check('a watcher sees what another watcher says', two.got[0].message === 'xin chào' && two.got[0].username, two.got);
    check('the sender sees it too', one.got.length === 1);

    outsider.emit('match_chat:send', { matchId, message: 'lén' });
    await wait(200);
    check('someone who did not join cannot send', one.got.length === 1, one.got);

    const late = watcher();
    sockets.push(late);
    await once(late, 'connect');
    late.emit('match_chat:join', { matchId });
    check('a late watcher gets the messages so far', (await once(late, 'match_chat:history')).messages.length === 1);

    // A PvP player cannot read a match they are not in
    outsider.emit('match_chat:join', { matchId: 'match_none' });
    check('an unknown match is refused', (await once(outsider, 'match_chat:closed')).matchId === 'match_none');

    const closed = Promise.all([one, two, late].map(socket => once(socket, 'match_chat:closed')));
    bots.forEach(bot => bot.socket.close());
    await until(async () => !(await fetch(`${origin}/api/matches/live`).then(res => res.json())).matches.length, 20000);
    await Promise.race([closed, wait(3000).then(() => { throw new Error('chat not closed'); })]);
    check('everyone in the chat is told when the match ends', true);

    const after = watcher();
    sockets.push(after);
    await once(after, 'connect');
    after.emit('match_chat:join', { matchId });
    check('the chat of a finished match is gone', (await once(after, 'match_chat:closed')).matchId === matchId);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close?.() || socket.disconnect?.());
    server.kill();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('no server errors', !/TypeError|ReferenceError|SqliteError|Error handling/.test(text), text.match(/.*(TypeError|ReferenceError|SqliteError|Error handling).*/)?.[0]);
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
