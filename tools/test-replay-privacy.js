// Replays of a bot against the House AI are only for that bot's owner.
//
//   node tools/test-replay-privacy.js

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-privacy-'));
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
process.env.REPLAY_DIR = path.join(dir, 'replays');
const { getDb } = await import('../services/db.js');
const { createBot } = await import('../services/botStore.js');
const { loginWithIdentity, setUserName } = await import('../services/users.js');
const { saveReplay } = await import('../services/replayStore.js');
const { setAdmin } = await import('../services/admins.js');

const port = await freePort();
const origin = `http://localhost:${port}`;
let fail = 0;
function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const db = getDb();

function player(name) {
    const id = loginWithIdentity('google', name);
    setUserName(id, name);
    const cookie = `u.${crypto.randomBytes(32).toString('base64url')}`;
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .run(sha256(cookie), id, new Date().toISOString(), Date.now() + 600000);
    return { id, cookie: `sc_session=${cookie}`, bot: createBot(id, `${name} Bot`).bot };
}

const roster = { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] };
const house = { id: 'house_ai', name: 'House AI' };
function match(matchId, source, blue, red, level = null) {
    const now = new Date().toISOString();
    saveReplay({
        version: 1, matchId, source, createdAt: now, endedAt: now, winner: 'blue',
        players: [{ userId: blue.id, username: blue.name, team: 'blue' }, { userId: red.id, username: red.name, team: 'red' }],
        teams: { blue: roster, red: roster }, actions: [{ action: 'end_turn' }]
    });
    if (source !== 'bot') return;
    const { lastInsertRowid } = db.prepare(`
        INSERT INTO matches (id, kind, level, winner, end_reason, rounds, actions, created_at, ended_at)
        VALUES (?, 'bot', ?, 'blue', 'base', 1, 1, ?, ?)
    `).run(matchId, level, now, now);
    const seat = db.prepare('INSERT INTO match_players (match_seq, team, player_id, name, hero, units) VALUES (?, ?, ?, ?, ?, ?)');
    seat.run(lastInsertRowid, 'blue', blue.id, blue.name, roster.hero, JSON.stringify(roster.units));
    seat.run(lastInsertRowid, 'red', red.id, red.name, roster.hero, JSON.stringify(roster.units));
}

const an = player('An');
const binh = player('Binh');
match('house_match', 'bot', an.bot, house, 'easy');
match('versus_match', 'bot', an.bot, binh.bot);
match('ai_practice', 'ai', { id: 'guest_ai', name: 'You' }, house);
match('pvp_match', 'pvp', { id: an.id, name: 'An' }, { id: binh.id, name: 'Binh' });
await setAdmin('Boss', 'boss password');
db.prepare('INSERT INTO admin_sessions (token_hash, name_key, expires_at) VALUES (?, ?, ?)').run(sha256('adm'), 'boss', Date.now() + 600000);

async function get(url, cookie = '') {
    const res = await fetch(origin + url, { headers: { Cookie: cookie } });
    return { status: res.status, ...(await res.json()) };
}
const list = async cookie => (await get('/api/replays', cookie)).replays;
const ids = replays => replays.map(replay => replay.matchId).sort().join();
const publicIds = 'ai_practice,pvp_match,versus_match';

const logFile = path.join(dir, 'log.txt');
const log = fs.openSync(logFile, 'w');
const server = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: port }, stdio: ['ignore', log, log] });
try {
    while (!(await fetch(`${origin}/api/health`).then(res => res.ok, () => false))) await new Promise(r => setTimeout(r, 50));

    check('guests do not see House AI matches', ids(await list()) === publicIds, ids(await list()));
    check('other players do not see them', ids(await list(binh.cookie)) === publicIds, ids(await list(binh.cookie)));
    const own = await list(an.cookie);
    const houseReplay = own.find(replay => replay.matchId === 'house_match');
    check('the owner sees them as private', houseReplay?.private && houseReplay.mine, houseReplay);
    const versus = own.find(replay => replay.matchId === 'versus_match');
    check('bot versus bot is public and mine', versus?.mine && !versus.private, versus);
    check('other replays are not marked mine', own.filter(replay => replay.source !== 'bot').every(replay => !replay.mine && !replay.private));

    check('guests cannot open a House AI replay', (await get('/api/replays/house_match')).status === 404);
    check('other players cannot open it', (await get('/api/replays/house_match', binh.cookie)).status === 404);
    check('the owner can open it', (await get('/api/replays/house_match', an.cookie)).status === 200);
    check('an admin can open it', (await get('/api/replays/house_match', 'sc_admin=adm')).status === 200);
    check('an admin does not get it in the list', ids(await list('sc_admin=adm')) === publicIds);
    check('anyone can open bot versus bot', (await get('/api/replays/versus_match')).status === 200);

    const profile = async cookie => Object.fromEntries((await get(`/api/profiles/bots/${an.bot.id}/matches`, cookie)).matches.map(m => [m.id, m.replay]));
    const seen = await profile(binh.cookie);
    check('other players get no replay link on the profile', seen.house_match === false && seen.versus_match === undefined, seen);
    const mine = await profile(an.cookie);
    check('the owner gets the replay link on the profile', mine.house_match === undefined && 'house_match' in mine, mine);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    server.kill();
    const text = fs.readFileSync(logFile, 'utf8');
    check('no server errors', !/TypeError|ReferenceError|SqliteError|Error handling/.test(text), text);
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
