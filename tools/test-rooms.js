// Bot rooms on a throwaway server: keys, who sees what, when the match starts,
// and watching it from the lobby.
//
//   node tools/test-rooms.js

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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-rooms-'));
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
    for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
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
    return {
        id, call, ...createBot(id, `${name} Bot`),
        create: (botId, extra = {}) => call('POST', '/api/rooms', { botId, ...extra }),
        join: (roomId, key, botId) => call('POST', `/api/rooms/${roomId}/join`, { key, botId }),
        leave: roomId => call('POST', `/api/rooms/${roomId}/leave`, {}),
        room: async roomId => (await call('GET', `/api/rooms/${roomId}`)).room,
        rooms: async () => (await call('GET', '/api/rooms')).rooms
    };
}
const get = url => fetch(origin + url).then(res => res.json());

// Joins every match it is sent and plays the first legal action, but only while `go` is set
function runBot(token, go = true) {
    const socket = io(`${origin}/bot`, { forceNew: true });
    sockets.push(socket);
    const bot = { socket, go, turn: null, matches: [] };
    const act = () => {
        if (!bot.go || !bot.turn) return;
        const { matchId, publicState } = bot.turn;
        bot.turn = null;
        socket.emit('bot:action', { matchId, seq: publicState.seq, ...publicState.legalActions[0] });
    };
    bot.start = () => { bot.go = true; act(); };
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    socket.on('bot:match', (data) => { bot.matches.push(data); socket.emit('bot:join', { matchId: data.matchId }); });
    socket.on('bot:your_turn', (data) => { bot.turn = data; act(); });
    return bot;
}

function watch(matchId) {
    const socket = io(`${origin}/game`, { forceNew: true });
    sockets.push(socket);
    const seen = { socket, viewers: 0, board: null, clock: null, error: null };
    socket.on('connect', () => socket.emit('game:spectate', { matchId }));
    socket.on('game:spectating', (data) => { seen.board = data; });
    socket.on('game:clock', ({ clock }) => { seen.clock = clock; });
    socket.on('game:viewers', ({ count }) => { seen.viewers = count; });
    for (const name of ['error', 'game:action_error']) socket.on(name, (data) => { seen.error = data; });
    return seen;
}

const an = person('An An');
const binh = person('Binh');
const chi = person('Chi');
const dung = person('Dung');
const second = createBot(an.id, 'An Second');

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log],
    env: { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'), ROOM_AWAY_MS: 2500, ROOM_GUEST_MS: 4000 }
});

let key;
try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false), 20000);

    // Making a room
    const guest = await fetch(`${origin}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(res => res.json());
    check('a room needs a login', guest.code === 'login_required', guest);
    check('a room needs a bot of your own', (await an.create(binh.bot.id)).code === 'no_bot');
    check('a title that is too long is refused', (await an.create(an.bot.id, { title: 'x'.repeat(41) })).code === 'bad_title');
    const open = (await an.create(an.bot.id, { title: 'Open challenge', welcome: 'Come and play.' })).room;
    check('an empty key makes an open room', open.hasKey === false && !open.key && open.title === 'Open challenge' && open.welcome === 'Come and play.', open);
    check('one room per person', (await an.create(an.bot.id)).roomId === open.id);
    const listedOpen = [await binh.rooms(), (await get('/api/rooms')).rooms];
    check('everyone sees the open room title and challenge', listedOpen.every(rooms => rooms.length === 1 && rooms[0].title === 'Open challenge' && rooms[0].welcome === 'Come and play.' && rooms[0].hasKey === false));
    const openJoin = await binh.join(open.id, '', binh.bot.id);
    check('anyone can enter an open room without a key', openJoin.success && openJoin.room.guest.bot.name === 'Binh Bot', openJoin);
    await binh.leave(open.id);
    await an.leave(open.id);

    const { room } = await an.create(an.bot.id, { key: 'ab-12cd', title: 'Private', welcome: 'Bring the key.' });
    ({ key } = room);
    check('the host gets the key they typed', key === 'AB12CD' && room.hasKey && room.isHost && !room.guest, room);
    const listed = [await binh.rooms(), (await get('/api/rooms')).rooms];
    check('everyone sees the room, nobody else the key', listed.every(rooms => rooms.length === 1 && rooms[0].host.bot.name === 'An An Bot' && rooms[0].hasKey) &&
        !JSON.stringify([listed, await binh.room(room.id)]).includes(key));

    // Keys
    const wrong = await binh.join(room.id, 'AAAAAA', binh.bot.id);
    check('a wrong key is refused', wrong.code === 'wrong_key' && wrong.left === 4, wrong);
    for (let i = 0; i < 5; i++) await chi.join(room.id, 'AAAAAA', chi.bot.id);
    check('after 5 wrong keys even the right one is refused', (await chi.join(room.id, key, chi.bot.id)).code === 'key_locked');
    check('the host cannot play a bot against itself', (await an.join(room.id, '', an.bot.id)).code === 'same_bot');
    const joined = await binh.join(room.id, ` ${key.slice(0, 3)}-${key.slice(3).toLowerCase()} `, binh.bot.id);
    check('the key opens the room, however it is typed', joined.success && joined.room.guest.bot.name === 'Binh Bot', joined);
    check('a full room takes nobody else', (await dung.join(room.id, key, dung.bot.id)).code === 'room_full');
    check('a full room leaves the lobby, except for its members', (await chi.rooms()).length === 0 && (await binh.rooms()).length === 1);

    // Leaving and coming back
    await binh.leave(room.id);
    check('the guest leaving frees the seat', (await an.room(room.id)).guest === null);
    await binh.join(room.id, key, binh.bot.id);

    // The match waits for both programs
    const one = runBot(an.token, false);
    await until(async () => (await an.room(room.id)).host.state === 'online');
    await wait(1300);
    const half = await an.room(room.id);
    check('one running bot is not enough', half.matchId === null && half.guest.state === 'offline', half);
    const two = runBot(binh.token, false);
    const matchId = await until(async () => (await an.room(room.id)).matchId);
    check('the match starts once both bots run', (await until(() => one.matches[0] && two.matches[0])).matchId === matchId && one.matches[0].opponent === 'Binh Bot');
    check('the started room leaves the lobby', (await an.rooms()).length === 0);

    // Watching
    const live = await until(async () => (await get('/api/matches/live')).matches.find(match => match.id === matchId));
    check('the lobby lists the match', [live.blue.name, live.red.name].sort().join() === 'An An Bot,Binh Bot' && live.viewers === 0 && live.level === null, live);
    const first = watch(matchId);
    const other = watch(matchId);
    await until(() => first.viewers === 2 && other.board);
    check('anyone can watch without an account', first.board.matchId === matchId);
    const clock = await until(async () => first.board.clock || first.clock || (await get(`/api/matches/${matchId}/public-state`)).clock);
    check('watchers see the think clock', clock?.kind === 'bot' && clock.deadline > Date.now() && clock.allowedMs > 0, clock);
    check('the public state carries the same clock', (await get(`/api/matches/${matchId}/public-state`)).clock?.kind === 'bot');
    check('the lobby counts the viewers', (await get('/api/matches/live')).matches[0].viewers === 2);
    const watching = await get(`/api/matches/${matchId}/viewers`);
    check('the viewer list matches the count', watching.count === 2 && watching.viewers.length === 2, watching);
    first.socket.emit('game:action', { matchId, action: 'end_turn', actionData: {} });
    await until(() => first.error);
    check('viewers cannot play', (await get(`/api/matches/${matchId}/public-state`)).state.seq === 0, first.error);
    other.socket.close();
    await until(() => first.viewers === 1);
    check('leaving lowers the count', (await get(`/api/matches/${matchId}/viewers`)).count === 1);

    // A room whose bot is still playing waits for it
    const next = (await an.create(an.bot.id, { key: 'NEXT01' })).room;
    await dung.join(next.id, next.key, dung.bot.id);
    const four = runBot(dung.token);
    await until(async () => (await an.room(next.id)).guest.state === 'online');
    await wait(1300);
    const waiting = await an.room(next.id);
    check('a bot in a match is not pulled out of it', waiting.matchId === null && waiting.host.state === 'busy', waiting);
    one.start();
    two.start();
    const nextMatch = await until(async () => (await an.room(next.id)).matchId, 30000);
    check('the next match starts when it is over', nextMatch !== matchId && !(await get('/api/matches/live')).matches.some(match => match.id === matchId));
    await until(async () => !(await get('/api/matches/live')).matches.length, 30000);

    // House AI from the website
    check('the website needs the bot to be running', (await chi.call('POST', '/api/bots/matches', { botId: chi.bot.id })).code === 'bot_offline');
    const house = await dung.call('POST', '/api/bots/matches', { botId: dung.bot.id, level: 'easy', botTeam: 'red' });
    await until(() => four.matches.some(match => match.matchId === house.matchId));
    check('a running bot is called into a match with House AI', four.matches.at(-1).seat === 'red' && four.matches.at(-1).opponent === 'House AI', four.matches.at(-1));

    // Two bots of one person, and rooms nobody looks after
    const own = (await an.create(an.bot.id)).room;
    check('the host can test with another bot of their own', (await an.join(own.id, '', second.bot.id)).success);
    await an.leave(own.id);
    check('the host leaving closes the room', (await an.call('GET', `/api/rooms/${own.id}`)).code === 'room_closed');
    const left = (await chi.create(chi.bot.id)).room;
    await wait(1500);
    check('a room stays while its host is away for a moment', (await get('/api/rooms')).rooms.length === 1);
    await until(async () => (await get('/api/rooms')).rooms.length === 0, 6000);
    check('a room closes when its host is gone', (await chi.call('GET', `/api/rooms/${left.id}`)).code === 'room_closed');

    // A guest who never starts the bot loses the seat
    const idle = (await an.create(an.bot.id, { title: 'Idle guest' })).room;
    await chi.join(idle.id, '', chi.bot.id);
    await until(async () => (await an.room(idle.id)).guest === null, 7000);
    check('a guest whose bot stays offline is removed', (await an.room(idle.id)).guest === null && (await chi.rooms()).some(item => item.id === idle.id));
    await an.leave(idle.id);

    // A hanging bot opens its own room and keeps it while it is online
    const botCall = (token, method, url, body) => fetch(origin + url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: body && JSON.stringify(body)
    }).then(res => res.json());
    check('a room API needs a bot token', (await botCall('scb_nope', 'POST', '/api/bots/rooms', { title: 'Nope' })).code === 'bad_token');
    const hostBot = runBot(an.token, false);
    await until(async () => (await an.call('GET', '/api/bots')).bots.find(bot => bot.id === an.bot.id)?.online);
    const hosted = await botCall(an.token, 'POST', '/api/bots/rooms', { title: 'Hangout', welcome: 'I am waiting.' });
    check('a bot can open an open room', hosted.success && hosted.room.hasKey === false && hosted.room.title === 'Hangout' && hosted.room.hostedByBot, hosted);
    await wait(3000);
    check('a bot-hosted room stays without the host page', (await get('/api/rooms')).rooms.some(item => item.id === hosted.room.id));
    check('the bot can read its waiting room', (await botCall(an.token, 'GET', '/api/bots/rooms')).room?.id === hosted.room.id);
    const taken = await chi.join(hosted.room.id, '', chi.bot.id);
    check('someone can sit in the bot room without a key', taken.success, taken);
    await chi.leave(hosted.room.id);
    const closed = await botCall(an.token, 'POST', '/api/bots/rooms/close');
    const afterClose = await botCall(an.token, 'GET', '/api/bots/rooms');
    check('the bot can close its room', closed.success && afterClose.room === null, { closed, afterClose });
    const again = await botCall(an.token, 'POST', '/api/bots/rooms', { title: 'Hangout again', key: 'OPEN99' });
    check('after closing, the bot can open another room', again.success && again.room.key === 'OPEN99' && again.room.hasKey, again);
    await botCall(an.token, 'POST', '/api/bots/rooms/close');
    hostBot.socket.close();
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    closeDb();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('no server errors', !/TypeError|ReferenceError|Match log failed|could not start|Room request failed|Bot room request failed/.test(text), text.match(/.*(TypeError|ReferenceError|Match log failed|could not start|Room request failed|Bot room request failed).*/)?.[0]);
    check('room keys stay out of the log', !!key && !text.includes(key) && !text.includes('OPEN99'));
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
