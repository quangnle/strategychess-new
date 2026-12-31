// Accounts end to end, on a throwaway server with a mock Google/GitHub:
// login, linking, names, bot ownership, impersonation attempts, and a PvP match.
//
//   node tools/test-auth.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { io } from 'socket.io-client';
import { hashToken } from '../services/botStore.js';
import { startMockOAuth } from './mock-oauth.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-auth-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
const mockPort = await freePort();
const mockOrigin = `http://localhost:${mockPort}`;
let fail = 0;

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}

// A browser: keeps cookies, follows redirects one at a time
class Browser {
    cookies = new Map();
    get header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }

    async request(method, url, body) {
        const res = await fetch(new URL(url, origin), {
            method,
            redirect: 'manual',
            headers: { Cookie: this.header, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body && JSON.stringify(body)
        });
        for (const line of res.headers.getSetCookie()) {
            const [pair] = line.split(';');
            const at = pair.indexOf('=');
            this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
            this.lastSetCookie = line;
        }
        return res;
    }

    async json(method, url, body) {
        const res = await this.request(method, url, body);
        return { status: res.status, ...(await res.json()) };
    }

    async me() { return (await this.json('GET', '/api/auth/me')).user; }

    // Returns the page the login ends on
    async login(provider, account, query = '') {
        const start = await this.request('GET', `/api/auth/${provider}/start?next=/bots.html${query}`);
        const consent = await fetch(`${start.headers.get('location')}&as=${account}`, { redirect: 'manual' });
        this.callback = consent.headers.get('location');
        return (await this.request('GET', this.callback)).headers.get('location');
    }

    connect(namespace) {
        const socket = io(origin + namespace, { forceNew: true, extraHeaders: { Cookie: this.header } });
        sockets.push(socket);
        return socket;
    }
}

const sockets = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function next(socket, event) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no ${event}`)), 5000);
        socket.once(event, data => { clearTimeout(timer); resolve(data); });
    });
}
async function visitor() {
    const browser = new Browser();
    await browser.request('GET', '/');
    return browser;
}

// A bot from before accounts existed
const oldToken = 'scb_old';
fs.writeFileSync(path.join(dir, 'bots.json'), JSON.stringify([
    { id: 'bot_old', name: 'Old Bot', tokenHash: hashToken(oldToken), createdAt: '2026-01-01T00:00:00.000Z' }
]));

const mock = await startMockOAuth(mockPort);
const logFile = path.join(dir, 'log.txt');
const log = fs.openSync(logFile, 'w');
const server = spawn('node', ['server.js'], {
    cwd: root,
    stdio: ['ignore', log, log],
    env: {
        ...process.env, PORT: port, GAME_DB_PATH: path.join(dir, 'game.db'), REPLAY_DIR: path.join(dir, 'replays'),
        OAUTH_MOCK_ORIGIN: mockOrigin, RECONNECT_GRACE_MS: 1500, PUBLIC_ORIGIN: '',
        GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', GITHUB_CLIENT_ID: 'x', GITHUB_CLIENT_SECRET: 'x'
    }
});

async function testLogin() {
    const an = await visitor();
    const guest = await an.me();
    check('a visitor is a guest', guest.guest && guest.id.startsWith('guest_'), guest);
    check('the cookie is HttpOnly and SameSite', /HttpOnly/.test(an.lastSetCookie) && /SameSite=Lax/.test(an.lastSetCookie));

    const forged = new Browser();
    forged.cookies.set('sc_session', `g.${'0'.repeat(16)}.forged`);
    check('a forged guest cookie is refused', (await forged.json('GET', '/api/auth/me')).status === 401);

    check('login returns to the page', await an.login('google', 'an') === '/bots.html?login=ok');
    const user = await an.me();
    check('login creates a user without a name', !user.guest && user.needsName, user);
    const replay = await an.request('GET', an.callback);
    check('a callback cannot be used twice', replay.headers.get('location') === '/?login=expired');
    const stranger = await visitor();
    const stolen = await stranger.request('GET', an.callback);
    check('a callback fails in another browser', stolen.headers.get('location') === '/?login=expired');
    const bad = await an.request('GET', '/api/auth/google/start?next=https://evil.test');
    check('login only returns to our pages', !decodeURIComponent(bad.headers.get('location')).includes('evil'));

    check('a bot needs a display name first', (await an.json('POST', '/api/bots', { name: 'X' })).code === 'name_required');
    check('a bad name is refused', (await an.json('POST', '/api/auth/name', { name: '<b>x</b>' })).code === 'bad_name');
    check('a reserved name is refused', (await an.json('POST', '/api/auth/name', { name: 'House AI' })).code === 'name_taken');
    check('a Vietnamese name works', (await an.json('POST', '/api/auth/name', { name: 'Rồng Lửa' })).name === 'Rồng Lửa');

    const binh = await visitor();
    await binh.login('github', 'binh');
    check('names are unique, ignoring case', (await binh.json('POST', '/api/auth/name', { name: 'rồng lửa' })).code === 'name_taken');
    await binh.json('POST', '/api/auth/name', { name: 'Binh' });

    check('GitHub links to a Google user', await an.login('github', 'an', '&link=1') === '/bots.html?login=linked');
    check('an account of someone else cannot be linked',
        await binh.login('google', 'an', '&link=1') === '/bots.html?login=linked_elsewhere');
    const other = await visitor();
    await other.login('github', 'an');
    check('either account opens the same user', (await other.me()).id === user.id);

    const oldCookie = other.header;
    await other.json('POST', '/api/auth/logout');
    const back = new Browser();
    back.cookies.set('sc_session', oldCookie.match(/sc_session=([^;]+)/)[1]);
    check('logout ends the session on the server', (await other.me()).guest && (await back.json('GET', '/api/auth/me')).status === 401);
    return { an, binh };
}

async function testBots({ an, binh }) {
    const guest = await visitor();
    check('a guest cannot create a bot', (await guest.json('POST', '/api/bots', { name: 'X' })).code === 'login_required');

    const roster = { hero: 'nizza', units: ['Assassin', 'Assassin', 'Ranger', 'Tanker', 'Tanker'] };
    const { bot, token } = await an.json('POST', '/api/bots', { name: 'Alpha', roster });
    check('a bot keeps its roster', bot.roster.hero === 'Nizza' && bot.roster.units.length === 5, bot);
    check('a bad roster is refused', (await an.json('POST', '/api/bots', { name: 'B', roster: { hero: 'Nizza', units: [] } })).code === 'bad_roster');

    const match = await an.json('POST', '/api/bots/matches', { token, botTeam: 'red' });
    check('a match uses the roster', match.state?.teams.red.hero === 'Nizza', match);
    for (const [label, call] of Object.entries({
        'start a match with': ['POST', '/api/bots/matches', { botId: bot.id }],
        edit: ['PATCH', `/api/bots/${bot.id}`, { name: 'Hacked' }],
        'take the token of': ['POST', `/api/bots/${bot.id}/token`, {}],
        delete: ['DELETE', `/api/bots/${bot.id}`]
    })) check(`another user cannot ${label} the bot`, (await binh.json(...call)).success === false);

    const rotated = (await an.json('POST', `/api/bots/${bot.id}/token`, {})).token;
    const auth = value => fetch(`${origin}/api/bots/me`, { headers: { Authorization: `Bearer ${value}` } }).then(res => res.status);
    check('a new token replaces the old one', await auth(token) === 401 && await auth(rotated) === 200);

    check('an old bot still works', await auth(oldToken) === 200);
    check('an old bot can be claimed', (await an.json('POST', '/api/bots/claim', { token: oldToken })).bot?.name === 'Old Bot');
    check('a claimed bot cannot be claimed again', (await binh.json('POST', '/api/bots/claim', { token: oldToken })).code === 'bot_owned');
    await an.json('POST', '/api/bots', { name: 'Third' });
    check('the fourth bot is refused', (await an.json('POST', '/api/bots', { name: 'Fourth' })).code === 'too_many_bots');
    await an.json('DELETE', `/api/bots/${bot.id}`);
    check('a deleted bot is gone', (await an.json('GET', '/api/bots')).bots.length === 2 && await auth(rotated) === 401);
}

async function testPvp(an) {
    const guest = await visitor();
    const anId = (await an.me()).id;
    const guestId = (await guest.me()).id;

    check('playing needs a session', (await new Browser().json('POST', '/api/matches/create', {})).code === 'no_session');
    const created = await an.json('POST', '/api/matches/create', { matchName: 'Test', creatorUserId: guestId, creatorUsername: 'Fake' });
    const matchId = created.match?.id;
    check('the creator is the session user, not the request body', created.match?.creatorUsername === 'Rồng Lửa', created);
    check('a second match is refused, with the way back',
        (await an.json('POST', '/api/matches/create', {})).activeMatch?.id === matchId);
    check('a guest can join', (await guest.json('POST', '/api/matches/join', { matchId, userId: anId })).success === true);

    const join = async (browser, namespace, claim) => {
        const socket = browser.connect(`/${namespace}`);
        await next(socket, 'connect');
        const authed = next(socket, `${namespace}:authenticated`);
        socket.emit(`${namespace}:authenticate`, claim);
        const identity = await authed;
        const joined = next(socket, `${namespace}:joined`);
        socket.emit(`${namespace}:join`, { matchId });
        return { socket, identity, joined: await joined };
    };

    const lobbyAn = await join(an, 'lobby', {});
    const lobbyGuest = await join(guest, 'lobby', { userId: anId, username: 'Rồng Lửa' });
    check('claiming another id over a socket does nothing', lobbyGuest.identity.userId === guestId, lobbyGuest.identity);

    const secondTab = await join(an, 'lobby', {});
    secondTab.socket.close();
    await wait(200);
    check('closing a second tab keeps the player in the lobby',
        (await (await fetch(`${origin}/api/matches/${matchId}`)).json()).match.playerCount === 2);

    const ready = next(lobbyAn.socket, 'lobby:match_ready');
    for (const [{ socket }, teamId] of [[lobbyAn, 'blue'], [lobbyGuest, 'red']]) {
        const updated = next(socket, 'lobby:team_updated');
        socket.emit('lobby:select_team', {
            matchId,
            teamData: { teamId, hero: { type: 'taki' }, units: Array(5).fill({ type: 'ranger' }) }
        });
        await updated;
        socket.emit('lobby:ready', { matchId, isReady: true });
    }
    await ready;
    const gameAn = await join(an, 'game', {});
    const gameGuest = await join(guest, 'game', { userId: anId });
    check('each player gets their own seat', gameAn.joined.playerInfo.userId === anId && gameGuest.joined.playerInfo.userId === guestId);
    check('players see the think clock', gameAn.joined.clock?.kind === 'pvp' && gameAn.joined.clock.deadline > Date.now(), gameAn.joined.clock);
    lobbyAn.socket.close();
    lobbyGuest.socket.close();

    const intruder = (await visitor()).connect('/game');
    await next(intruder, 'connect');
    const refused = next(intruder, 'error');
    intruder.emit('game:join', { matchId, userId: anId });
    check('an outsider cannot take a seat', /not in this match/.test((await refused).message));

    const away = next(gameGuest.socket, 'game:player_disconnected');
    gameAn.socket.close();
    await away;
    const rejoined = await join(an, 'game', {});
    await wait(1800);
    check('reloading during a match keeps the seat', rejoined.joined.gameState.status === 'active' &&
        (await (await fetch(`${origin}/api/matches/${matchId}/public-state`)).json()).state.status === 'active');

    const ended = next(rejoined.socket, 'game:ended');
    gameGuest.socket.emit('game:leave', {});
    check('leaving gives the win to the other player', (await ended).winner.playerId === anId);
    const profile = await (await fetch(`${origin}/api/profiles/users/${anId}`)).json();
    check('the win is on the public profile', profile.user?.name === 'Rồng Lửa' &&
        profile.record.length === 1 && profile.record[0].wins === 1 && profile.record[0].losses === 0, profile);
    check('the profile says nothing about linked accounts', !/google|github|provider/i.test(JSON.stringify(profile)), profile);
    const { matches: [logged] } = await (await fetch(`${origin}/api/profiles/users/${anId}/matches`)).json();
    check('the match is in the history', logged?.id === matchId && logged.result === 'win' && logged.endReason === 'left' &&
        logged.hero === 'Taki' && logged.opponent.id === guestId && !logged.opponent.hasProfile, logged);
    check('guests have no profile', (await fetch(`${origin}/api/profiles/users/${guestId}`)).status === 404);
    check('both can start a new match right away', (await an.json('POST', '/api/matches/create', {})).success === true);

    const chatOne = an.connect('/chat');
    await next(chatOne, 'user:connected');
    const chatTwo = an.connect('/chat');
    const online = (await next(chatTwo, 'user:connected')).onlineUsers;
    check('two tabs count as one person online', online.filter(user => user.username === 'Rồng Lửa').length === 1, online);
}

try {
    for (let i = 0; i < 200; i++) {
        if (await fetch(`${origin}/api/health`).then(res => res.ok, () => false)) break;
        await wait(100);
    }
    const users = await testLogin();
    await testBots(users);
    await testPvp(users.an);

    const text = fs.readFileSync(logFile, 'utf8');
    check('no secrets in the log', !/sc_session=(?!\*)|sc_oauth=(?![*;"\s])|scb_(?!\*)|[?&](code|state)=(?!\*)/.test(text),
        text.match(/.*(?:sc_session=(?!\*)|scb_(?!\*)|[?&](?:code|state)=(?!\*)).*/)?.[0]);
    const db = new Database(path.join(dir, 'game.db'), { readonly: true });
    const sessionKeys = db.prepare('SELECT token_hash FROM sessions').pluck().all();
    check('only hashes of sessions are stored', sessionKeys.length > 0 && sessionKeys.every(key => /^[0-9a-f]{64}$/.test(key)));
    db.close();
} catch (error) {
    check('test crashed', false, error.stack);
    console.log(fs.readFileSync(logFile, 'utf8').split('\n').slice(-15).join('\n'));
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
