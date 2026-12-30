// The Rust bot (rust-bot/) plays real matches on a throwaway server: against the House
// AI with the connection cut in the middle, then against another copy of itself.
//
//   cargo build --release --manifest-path rust-bot/Cargo.toml
//   node tools/test-taki-online.js

import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createBot } from '../services/botStore.js';
import { closeDb, getDb } from '../services/db.js';
import { loginWithIdentity, setUserName } from '../services/users.js';
import { openAiPage } from './ai-page.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-taki-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
const ROSTER = { hero: 'Taki', units: ['Ranger', 'Ranger', 'Assassin', 'Assassin', 'Assassin'] };
const children = [];
let fail = 0;

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${detail}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 60000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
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
    return { ...createBot(id, name, ROSTER), cookie };
}
const call = (who, method, url, body) => fetch(origin + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: `sc_session=${who.cookie}` },
    body: body && JSON.stringify(body)
}).then(res => res.json());
const stateOf = async matchId => (await call({}, 'GET', `/api/matches/${matchId}/public-state`)).state;
const finished = matchId => until(async () => { const state = await stateOf(matchId); return state?.status === 'finished' && state; });

// The program as an owner runs it
function run({ token }, server) {
    const child = spawn(path.join(root, 'rust-bot/target/release/taki-bot'), {
        env: { ...process.env, SERVER_URL: server, BOT_TOKEN: token, MATCH_ID: '', THINK_SECONDS: '0.3', THREADS: '3' }
    });
    child.output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.output += chunk; });
    children.push(child);
    return child;
}

// Stands between the bot and the server, so that the connection can be cut
const lines = new Set();
const proxy = net.createServer((client) => {
    const server = net.connect(port, 'localhost');
    client.pipe(server).pipe(client);
    for (const line of [client, server]) line.on('error', () => {}).on('close', () => { client.destroy(); server.destroy(); lines.delete(client); });
    lines.add(client);
});

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], {
    cwd: root, stdio: ['ignore', log, log], env: { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays') }
});
let page;
try {
    const an = owner('Taki An'), binh = owner('Taki Binh');
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false));
    await new Promise(resolve => proxy.listen(0, 'localhost', resolve));
    const anBot = run(an, `http://localhost:${proxy.address().port}`);
    const binhBot = run(binh, origin);
    await until(() => [anBot, binhBot].every(bot => bot.output.includes('waiting for matches')));

    const house = await call(an, 'POST', '/api/bots/matches', { botId: an.bot.id, level: 'easy', botTeam: 'red' });
    page = openAiPage(origin, house.watchUrl);
    // While the bot is thinking: its answer must not get lost
    await until(async () => { const { round, currentTurnTeamId } = await stateOf(house.matchId); return round >= 1 && currentTurnTeamId === 'red'; });
    for (const line of [...lines]) line.destroy();
    const end = await finished(house.matchId);
    check('a match with the House AI is played to the end', ['blue', 'red', 'draw'].includes(end.winner) && !end.endReason, end.endReason);
    check('the bot came back after the connection was cut', /Trying again/.test(anBot.output) && anBot.output.split('connected to').length === 3, anBot.output);
    console.log(`        ${anBot.output.match(/(won|lost|draw) in round \d+/)?.[0] || 'no result seen'} against Easy`);

    await until(() => /(won|lost|draw) in round/.test(anBot.output));
    const { room, error } = await call(an, 'POST', '/api/rooms', { botId: an.bot.id });
    if (!room) throw new Error(error);
    await call(binh, 'POST', `/api/rooms/${room.id}/join`, { key: room.key, botId: binh.bot.id });
    const matchId = await until(async () => (await call(an, 'GET', `/api/rooms/${room.id}`)).room.matchId);
    const versus = await finished(matchId);
    check('two bots play each other to the end', ['blue', 'red', 'draw'].includes(versus.winner) && !versus.endReason, versus.endReason);
    const output = anBot.output + binhBot.output;
    check('no action was refused or late', !output.includes('refused ['), output);
    check('both bots are still running', [anBot, binhBot].every(bot => bot.exitCode === null));
} catch (error) {
    check('test crashed', false, `${error.stack}\n${children.map(child => child.output).join('\n---\n')}`);
} finally {
    page?.socket.close();
    children.forEach(child => child.kill());
    proxy.close();
    lines.forEach(line => line.destroy());
    server.kill();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
