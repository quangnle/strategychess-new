// Bot against bot on a throwaway server: the sample bots play matches started in
// rooms, plus no-shows, reconnects, forfeits, double starts, and who gets rated.
//
//   node tools/test-versus.js

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { starterBot } from '../public/bots-guide.js';
import { createBot, deleteBot } from '../services/botStore.js';
import { closeDb, getDb } from '../services/db.js';
import { loginWithIdentity, setUserName } from '../services/users.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-versus-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
let fail = 0;
const children = [];
const sockets = [];

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 40000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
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
        .run(crypto.createHash('sha256').update(cookie).digest('hex'), id, new Date().toISOString(), Date.now() + 1e7);
    const who = { id, cookie };
    owners.push(who);
    return who;
}
function makeBot(who, name, roster) {
    const created = createBot(who.id, name, roster);
    created.bot.ownedBy = who.id;
    return created;
}
const get = url => fetch(origin + url).then(res => res.json());
const call = (who, method, url, body) => fetch(origin + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: `sc_session=${who.cookie}` },
    body: body && JSON.stringify(body)
}).then(res => res.json());
const owners = [];
const ownerOf = ({ bot }) => owners.find(({ id }) => bot.ownedBy === id);
// Every bot that is running now
const online = async () => (await Promise.all(owners.map(who => call(who, 'GET', '/api/bots'))))
    .flatMap(({ bots }) => bots).filter(bot => bot.online);

// Two owners meet in a room. Returns the match once the server has started it.
async function challenge(host, guest) {
    const { room } = await call(ownerOf(host), 'POST', '/api/rooms', { botId: host.bot.id });
    const joined = await call(ownerOf(guest), 'POST', `/api/rooms/${room.id}/join`, { key: room.key, botId: guest.bot.id });
    if (!joined.success) throw new Error(joined.error);
    const matchId = await until(async () => (await get(`/api/rooms/${room.id}`)).room.matchId, 10000);
    return { matchId, room };
}
const stateOf = async matchId => (await get(`/api/matches/${matchId}/public-state`)).state;
const eloOf = async bot => (await get(`/api/profiles/bots/${bot.bot.id}`)).bot;

// The real programs, started the way the page says
function run(file, { token }) {
    const child = spawn('node', [file], { cwd: dir, env: { ...process.env, SERVER_URL: origin, BOT_TOKEN: token, MATCH_ID: '' } });
    child.output = '';
    child.stdout.on('data', chunk => { child.output += chunk; });
    child.stderr.on('data', chunk => { child.output += chunk; });
    children.push(child);
    return child;
}

// A bot driven by the test; passive unless told to play
function puppet({ token }) {
    const socket = io(`${origin}/bot`, { forceNew: true, reconnection: false });
    sockets.push(socket);
    const events = [];
    socket.onAny((name, data) => events.push({ name, data }));
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    const count = name => events.filter(event => event.name === name).length;
    const seen = name => until(() => events.find(event => event.name === name)?.data, 5000);
    return { socket, events, count, seen };
}

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
let server;
try {
    const an = owner('An An');
    const binh = owner('Binh');
    const random = makeBot(an, 'Random');
    const starter = makeBot(binh, 'Starter', { hero: 'Nizza', units: ['Ranger', 'Ranger', 'Ranger', 'Assassin', 'Assassin'] });
    const sibling = makeBot(an, 'Sibling');

    server = spawn('node', ['server.js'], {
        cwd: root, stdio: ['ignore', log, log],
        env: { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'), BOT_JOIN_MS: 1500, RECONNECT_GRACE_MS: 1200 }
    });
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false), 20000);
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.writeFileSync(path.join(dir, 'random-bot.mjs'), await (await fetch(`${origin}/random-bot.mjs`)).text());
    fs.writeFileSync(path.join(dir, 'my-bot.mjs'), starterBot(false));

    const randomRun = run('random-bot.mjs', random);
    const starterRun = run('my-bot.mjs', starter);
    const both = await until(async () => { const bots = await online(); return bots.length === 2 && bots; }, 8000);
    check('owners see that their bots are online', both.every(bot => bot.elo === 1000 && !bot.watchUrl), both);

    // One match, then another on the same two running programs
    for (const round of [1, 2]) {
        const { matchId } = await challenge(random, starter);
        if (round === 1) {
            const busy = await call(an, 'POST', '/api/bots/matches', { botId: random.bot.id });
            check('a playing bot cannot start another match', busy.code === 'bot_busy', busy);
            check('a playing bot links to its match', (await online()).every(bot => bot.watchUrl?.includes(matchId)));
        }
        const state = await until(async () => { const s = await stateOf(matchId); return s.status === 'finished' && s; });
        check(`match ${round} of the sample bots finishes`, ['blue', 'red', 'draw'].includes(state.winner) && !state.endReason, state.endReason);
        check(`match ${round} uses the saved armies`, [state.teams.blue.hero, state.teams.red.hero].includes('Nizza'));
    }
    check('the sample bots stay online with no errors',
        randomRun.exitCode === null && starterRun.exitCode === null && !/error/i.test(randomRun.output + starterRun.output),
        randomRun.output + starterRun.output);

    const [a, b] = [await eloOf(random), await eloOf(starter)];
    check('Elo moves from one bot to the other', a.rated === 2 && b.rated === 2 && Math.abs(a.elo + b.elo - 2000) <= 1, [a, b]);
    const board = await get('/api/leaderboard');
    check('the leaderboard is sorted and has the owners', board.bots.length === 2 && board.bots[0].elo >= board.bots[1].elo &&
        board.bots.every(bot => bot.owner.name) && board.players.length === 0, board);
    const { matches } = await get(`/api/profiles/bots/${random.bot.id}/matches`);
    check('history shows the Elo change', matches.length === 2 && matches.every(match => Number.isInteger(match.eloChange) && match.level === null), matches);
    randomRun.kill();
    starterRun.kill();
    await until(async () => (await online()).length === 0, 5000);

    // No-show
    let one = puppet(random);
    let two = puppet(starter);
    await until(async () => (await online()).length === 2, 5000);
    const missed = await challenge(random, starter);
    const invite = await one.seen('bot:match');
    check('both bots are invited', invite.matchId === missed.matchId && invite.opponent === 'Starter' && ['blue', 'red'].includes(invite.seat), invite);
    one.socket.emit('bot:join', { matchId: missed.matchId });
    await one.seen('bot:cancelled');
    check('a no-show cancels the match and frees both', one.count('bot:your_turn') === 0 && (await online()).every(bot => !bot.watchUrl));
    check('a cancelled match is not rated', (await eloOf(random)).rated === 2);

    // Reconnect
    const { matchId } = await challenge(random, starter);
    one.socket.emit('bot:join', { matchId });
    two.socket.emit('bot:join', { matchId });
    const turns = () => one.count('bot:your_turn') + two.count('bot:your_turn');
    await until(() => turns() === 1, 5000);
    check('only the bot to move is asked', turns() === 1);
    const mover = one.count('bot:your_turn') ? 'one' : 'two';
    const [stay, leaveBot] = mover === 'one' ? [one, starter] : [two, random];
    (mover === 'one' ? two : one).socket.close();
    await wait(300);
    let back = puppet(leaveBot);
    check('a returning bot is sent back to its match', (await back.seen('bot:match')).matchId === matchId);
    back.socket.emit('bot:join', { matchId });
    await back.seen('bot:joined');
    await wait(1500);
    check('coming back in time keeps the match', (await stateOf(matchId)).status === 'active');
    check('the opponent is not asked twice', stay.count('bot:your_turn') === 1, stay.count('bot:your_turn'));

    // Same token twice
    const twin = puppet(leaveBot);
    await back.seen('bot:error');
    await until(() => !back.socket.connected, 3000);
    check('a second program replaces the first', twin.socket.connected && (await online()).length === 2);
    twin.socket.emit('bot:join', { matchId });
    await twin.seen('bot:joined');

    // Leaving for good
    twin.socket.close();
    const end = await stay.seen('bot:ended');
    const seat = stay.events.find(event => event.name === 'bot:joined' && event.data.matchId === matchId).data.seat;
    check('staying away loses the match', end.winner === seat, end.winner);
    check('a forfeit is rated', (await eloOf(random)).rated === 3 && (await eloOf(starter)).rated === 3);
    [one, two, stay].forEach(({ socket }) => socket.close());
    await until(async () => (await online()).length === 0, 5000);

    // Same owner
    one = puppet(random);
    two = puppet(sibling);
    await until(async () => (await online()).length === 2, 5000);
    const friendly = await challenge(random, sibling);
    one.socket.emit('bot:join', { matchId: friendly.matchId });
    two.socket.emit('bot:join', { matchId: friendly.matchId });
    await two.seen('bot:joined');
    two.socket.close();
    await one.seen('bot:ended');
    check('bots of one owner can play, unrated', (await eloOf(random)).rated === 3 && (await eloOf(sibling)).rated === 0 &&
        (await get(`/api/profiles/bots/${sibling.bot.id}/matches`)).matches[0].eloChange === null);

    const rotated = await fetch(`${origin}/api/bots/${random.bot.id}/token`, { method: 'POST', headers: { Cookie: `sc_session=${an.cookie}` } });
    await one.seen('bot:error');
    check('a new token takes the running bot offline', rotated.ok && (await until(async () => (await online()).length === 0, 3000)));
    deleteBot(an.id, sibling.bot.id);
} catch (error) {
    check('test crashed', false, error.stack);
    console.log(children.map(child => child.output).join('\n---\n').slice(-1500));
} finally {
    sockets.forEach(socket => socket.close());
    children.forEach(child => child.kill());
    server?.kill();
    closeDb();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('no server errors', !/TypeError|ReferenceError|Match log failed/.test(text), text.match(/.*(TypeError|ReferenceError|Match log failed).*/)?.[0]);
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
