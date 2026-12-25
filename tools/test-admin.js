// The admin page's API: login, lists, cancelling, banning, deleting. Runs on a
// throwaway server with a mock Google.
//
//   node tools/test-admin.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { startMockOAuth } from './mock-oauth.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-admin-'));
const port = await freePort();
const mockPort = await freePort();
const origin = `http://localhost:${port}`;
const PASSWORD = 'Test "pass\\word" 1';
const env = {
    ...process.env, PORT: port, GAME_DB_PATH: path.join(dir, 'game.db'), REPLAY_DIR: path.join(dir, 'replays'),
    OAUTH_MOCK_ORIGIN: `http://localhost:${mockPort}`, PUBLIC_ORIGIN: '', RECONNECT_GRACE_MS: 500,
    GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', GITHUB_CLIENT_ID: 'x', GITHUB_CLIENT_SECRET: 'x'
};
const sockets = [];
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

class Browser {
    cookies = new Map();

    async request(method, url, body) {
        const res = await fetch(new URL(url, origin), {
            method,
            redirect: 'manual',
            headers: {
                Cookie: [...this.cookies].map(pair => pair.join('=')).join('; '),
                ...(body ? { 'Content-Type': 'application/json' } : {})
            },
            body: body && JSON.stringify(body)
        });
        for (const line of res.headers.getSetCookie()) {
            const [name, ...value] = line.split(';')[0].split('=');
            this.cookies.set(name, value.join('='));
            this.lastSetCookie = line;
        }
        return res;
    }

    async call(method, url, body) {
        const res = await this.request(method, url, body);
        return { status: res.status, ...(await res.json()) };
    }

    async google(account) {
        const start = await this.request('GET', '/api/auth/google/start?next=/bots.html');
        const consent = await fetch(`${start.headers.get('location')}&as=${account}`, { redirect: 'manual' });
        return (await this.request('GET', consent.headers.get('location'))).headers.get('location');
    }
}

async function player(name) {
    const browser = new Browser();
    await browser.request('GET', '/');
    await browser.google(name);
    await browser.call('POST', '/api/auth/name', { name });
    const { bot, token } = await browser.call('POST', '/api/bots', { name: `Bot của ${name}` });
    return Object.assign(browser, { id: (await browser.call('GET', '/api/auth/me')).user.id, bot, token });
}

function runBot({ token }) {
    const socket = io(`${origin}/bot`, { forceNew: true, reconnection: false });
    sockets.push(socket);
    const bot = { socket, matchId: null, cancelled: null, ended: null, down: false };
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:ready'));
    socket.on('bot:match', ({ matchId }) => { bot.matchId = matchId; socket.emit('bot:join', { matchId }); });
    socket.on('bot:cancelled', ({ reason }) => { bot.cancelled = reason; });
    socket.on('bot:ended', (data) => { bot.ended = data; });
    socket.on('disconnect', () => { bot.down = true; });
    return bot;
}

const setAdmin = (name, input) => spawnSync('node', ['tools/set-admin.js', name], { cwd: root, env, input, encoding: 'utf8' });

const mock = await startMockOAuth(mockPort);
const logFile = path.join(dir, 'log.txt');
const log = fs.openSync(logFile, 'w');
const server = spawn('node', ['server.js'], { cwd: root, env, stdio: ['ignore', log, log] });
try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false));

    // The account
    check('a short password is refused', setAdmin('Legos', 'abc').status === 1);
    check('text with several lines is refused', setAdmin('Legos', 'long enough\nsecond line').status === 1);
    const made = setAdmin('Legos', `${PASSWORD}\n`);
    check('the tool makes the account without printing the password', made.status === 0 && !made.stdout.includes(PASSWORD), made);

    // Login
    const admin = new Browser();
    const an = await player('Anh');
    const binh = await player('Bình');
    for (const [method, url] of [['GET', '/live'], ['GET', '/matches'], ['GET', '/players'], ['GET', '/bots'],
        ['POST', '/matches/x/cancel'], ['DELETE', '/matches/x'], ['POST', '/matches/delete'],
        ['POST', `/players/${an.id}/ban`], ['POST', `/players/${an.id}/unban`], ['DELETE', `/players/${an.id}`],
        ['DELETE', `/bots/${an.bot.id}`]]) {
        const { status } = await an.call(method, `/api/admin${url}`);
        if (status !== 401) check(`a player may not ${method} ${url}`, false, status);
    }
    check('a player gets nothing from the admin API', (await an.call('GET', `/api/bots`)).bots.length === 1);
    check('a wrong password is refused', (await admin.call('POST', '/api/admin/login', { name: 'Legos', password: 'nope' })).code === 'wrong_login');
    check('a broken login is refused', (await admin.call('POST', '/api/admin/login', { name: { a: 1 }, password: ['x'] })).code === 'wrong_login');
    check('the right one is accepted, in any letter case of the name', (await admin.call('POST', '/api/admin/login', { name: 'legos', password: PASSWORD })).success);
    check('the cookie is HttpOnly and SameSite', /HttpOnly/.test(admin.lastSetCookie) && /SameSite=Lax/.test(admin.lastSetCookie));

    // Lists
    const live = await admin.call('GET', '/api/admin/live');
    check('the admin sees the counts', live.admin === 'Legos' && live.counts.players === 2 && live.counts.bots === 2, live);
    const found = await admin.call('GET', `/api/admin/players?q=${encodeURIComponent('BÌNH')}`);
    check('players are found by name in any letter case', found.items.length === 1 && found.items[0].id === binh.id && found.items[0].bots === 1, found);
    check('bots are found by their owner', (await admin.call('GET', '/api/admin/bots?q=anh')).items.some(bot => bot.owner.id === an.id));
    check('odd searches are harmless', (await admin.call('GET', `/api/admin/matches?q=${encodeURIComponent("%' OR 1=1 --")}&offset=-5`)).items.length === 0);

    // Cancelling a match
    const anBot = runBot(an), binhBot = runBot(binh);
    await until(async () => (await an.call('GET', '/api/bots')).bots[0].online && (await binh.call('GET', '/api/bots')).bots[0].online);
    const versus = async () => {
        const { room } = await an.call('POST', '/api/rooms', { botId: an.bot.id });
        const old = anBot.matchId;
        await binh.call('POST', `/api/rooms/${room.id}/join`, { key: room.key, botId: binh.bot.id });
        return until(() => anBot.matchId !== old && binhBot.matchId === anBot.matchId && anBot.matchId);
    };
    const first = await versus();
    const listed = await until(async () => (await admin.call('GET', '/api/admin/live')).items[0]);
    check('a match being played is listed', listed.id === first && [listed.blue, listed.red].sort().join() === 'Bot của Anh,Bot của Bình', listed);
    check('the admin cancels it', (await admin.call('POST', `/api/admin/matches/${first}/cancel`)).success);
    await until(() => anBot.cancelled && binhBot.cancelled);
    check('both bots are told', anBot.cancelled === 'admin' && (await admin.call('GET', '/api/admin/live')).items.length === 0);
    const abandoned = (await admin.call('GET', '/api/admin/matches?filter=abandoned')).items;
    check('a cancelled match is listed as abandoned', abandoned.length === 1 && abandoned[0].id === first && abandoned[0].status === 'abandoned', abandoned);
    check('it has no result', (await admin.call('GET', '/api/admin/matches?filter=finished')).items.length === 0);
    check('cancelling it again finds nothing', (await admin.call('POST', `/api/admin/matches/${first}/cancel`)).code === 'not_found');

    // Banning in the middle of a match
    const second = await versus();
    await wait(200);
    check('the admin bans a player', (await admin.call('POST', `/api/admin/players/${binh.id}/ban`)).success);
    await until(() => binhBot.down && anBot.ended);
    const [done] = (await admin.call('GET', `/api/admin/matches?q=${second}`)).items;
    check('the match is lost for the banned one', done && done[done.winner] === 'Bot của Anh', done);
    check('the banned player is logged out', (await binh.call('GET', '/api/bots')).code === 'login_required');
    await binh.request('GET', '/');
    check('and cannot log in again', (await binh.google('Bình')) === '/bots.html?login=banned');
    check('their bot cannot connect', (await fetch(`${origin}/api/bots/me`, { headers: { Authorization: `Bearer ${binh.token}` } })).status === 401);
    const board = await an.call('GET', '/api/leaderboard');
    check('they leave the leaderboard', board.bots.length === 1 && board.bots[0].id === an.bot.id, board.bots);
    await admin.call('POST', `/api/admin/players/${binh.id}/unban`);
    check('after unbanning they can log in', (await binh.google('Bình')) === '/bots.html?login=ok');

    // Deleting a bot
    check('the admin deletes a bot', (await admin.call('DELETE', `/api/admin/bots/${an.bot.id}`)).success);
    await until(() => anBot.down);
    check('its owner no longer has it', (await an.call('GET', '/api/bots')).bots.length === 0);
    check('its matches stay', (await admin.call('GET', '/api/admin/matches?filter=finished')).items.length === 1);

    // Draws, paging, deleting matches, deleting an account
    const roster = { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] };
    const upload = (id, extra) => fetch(`${origin}/api/replays`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            version: 1, matchId: id, source: 'ai', createdAt: new Date().toISOString(),
            players: [{ userId: 'guest_ai', username: 'You', team: 'blue' }, { userId: 'house_ai', username: 'House AI', team: 'red' }],
            teams: { blue: roster, red: roster }, actions: [], ...extra
        })
    });
    check('a drawn practice match is stored', (await upload('ai_draw_1', { winner: 'draw', endedAt: new Date().toISOString() })).ok);
    check('an abandoned practice match is stored', (await upload('ai_drop_1', { winner: null, endedAt: new Date().toISOString() })).ok);
    for (let i = 0; i < 32; i++) await upload(`ai_page_${i}`, { winner: 'blue', endedAt: new Date().toISOString() });
    const draws = await admin.call('GET', '/api/admin/matches?filter=draw');
    check('draws can be filtered', draws.items.length === 1 && draws.items[0].id === 'ai_draw_1', draws.items);
    const drops = await admin.call('GET', '/api/admin/matches?filter=abandoned');
    check('abandoned matches can be filtered', drops.items.some(match => match.id === first) && drops.items.some(match => match.id === 'ai_drop_1'), drops.items.map(match => match.id));
    const page1 = await admin.call('GET', '/api/admin/matches?offset=0');
    const page2 = await admin.call('GET', '/api/admin/matches?offset=30');
    check('the match list is paged', page1.items.length === 30 && page1.next === 30 && page1.total > 30 && page2.items.length === page1.total - 30, { total: page1.total, next: page1.next, page2: page2.items.length });
    check('the admin deletes one match', (await admin.call('DELETE', '/api/admin/matches/ai_drop_1')).success);
    check('the deleted replay is gone', (await fetch(`${origin}/api/replays/ai_drop_1`)).status === 404);
    check('the admin bulk-deletes matches', (await admin.call('POST', '/api/admin/matches/delete', { ids: ['ai_draw_1', first] })).success);
    check('those matches leave the list', !(await admin.call('GET', '/api/admin/matches')).items.some(match => match.id === 'ai_draw_1' || match.id === first));
    const ratedBefore = (await admin.call('GET', `/api/admin/bots?q=${binh.bot.id}`)).items[0];
    check('the admin deletes the finished rated match', (await admin.call('DELETE', `/api/admin/matches/${second}`)).success);
    const ratedAfter = (await admin.call('GET', `/api/admin/bots?q=${binh.bot.id}`)).items[0];
    check('Elo is rebuilt after a rated match is deleted', ratedAfter.rated === 0 && ratedBefore.rated > 0, { ratedBefore, ratedAfter });

    const chi = await player('Chi');
    check('the admin deletes an account', (await admin.call('DELETE', `/api/admin/players/${chi.id}`)).success);
    check('the deleted account is gone', (await admin.call('GET', `/api/admin/players?q=${chi.id}`)).items.length === 0);
    check('their bots are gone too', (await admin.call('GET', `/api/admin/bots?q=${chi.id}`)).items.length === 0);
    check('the deleted player is logged out', (await chi.call('GET', '/api/bots')).code === 'login_required');
    check('deleting the account again finds nothing', (await admin.call('DELETE', `/api/admin/players/${chi.id}`)).code === 'not_found');

    // Leaving, and guessing
    const other = new Browser();
    await other.call('POST', '/api/admin/login', { name: 'Legos', password: PASSWORD });
    await admin.call('POST', '/api/admin/logout');
    check('logging out ends the session', (await admin.call('GET', '/api/admin/live')).status === 401);
    setAdmin('Legos', 'another password');
    check('a new password logs everyone out', (await other.call('GET', '/api/admin/live')).status === 401);
    const guesses = await Promise.all(Array.from({ length: 14 }, () => new Browser().call('POST', '/api/admin/login', { name: 'Legos', password: 'guess' })));
    check('guessing is stopped after 10 tries', guesses.filter(({ code }) => code === 'locked').length === 4, guesses.map(({ code }) => code));
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    mock.close?.();
    const text = fs.readFileSync(logFile, 'utf8');
    check('no server errors', !/TypeError|ReferenceError|SqliteError|Error handling/.test(text), text.match(/.*(TypeError|ReferenceError|SqliteError|Error handling).*/)?.[0]);
    const leak = text.match(/Test \\*"pass|"guess"|sc_admin=[^*;"\s]/)?.[0];
    check('no password or admin cookie in the log', !leak, leak);
    check('actions are in the log', /\[admin\] Legos: ban user_/.test(text));
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
