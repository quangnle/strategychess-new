// The House AI runs on the page of whoever started the match, the server only checks
// it. Also tools/check-ai-match.js on real logs. Runs on a throwaway server.
//
//   node tools/test-ai-seat.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { io } from 'socket.io-client';
import { createBot } from '../services/botStore.js';
import { closeDb } from '../services/db.js';
import { loginWithIdentity } from '../services/users.js';
import { openAiPage } from './ai-page.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-seat-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
const env = { ...process.env, PORT: port, REPLAY_DIR: path.join(dir, 'replays'), AI_AWAY_MS: 1500, AI_THINK_MS: 2500 };
const sockets = [];
let fail = 0;

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, ms = 30000) {
    for (const end = Date.now() + ms; Date.now() < end; await wait(20)) {
        const value = await test();
        if (value) return value;
    }
    throw new Error(`timed out: ${test}`);
}

const owner = loginWithIdentity('google', 'tester');
const { bot, token } = createBot(owner, 'Tester');
const replayFile = matchId => path.join(dir, 'replays', `${matchId}.json`);
const replay = matchId => JSON.parse(fs.readFileSync(replayFile(matchId), 'utf8'));
const checkMatch = file => spawnSync('node', ['tools/check-ai-match.js', file], { cwd: root, env, encoding: 'utf8' });

// A match with a bot that plays the first attack it can, else the first action
async function start(level = 'easy') {
    const created = await fetch(`${origin}/api/bots/matches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ level, botTeam: 'blue' })
    }).then(res => res.json());
    const { matchId } = created;
    const socket = io(`${origin}/bot`, { forceNew: true, reconnection: false });
    sockets.push(socket);
    const match = { ...created, ended: null, cancelled: null };
    socket.on('connect', () => socket.emit('bot:auth', { token }));
    socket.on('bot:authenticated', () => socket.emit('bot:join', { matchId }));
    socket.on('bot:your_turn', ({ publicState: { seq, legalActions } }) => {
        socket.emit('bot:action', { matchId, seq, ...(legalActions.find(({ action }) => action === 'attack') || legalActions[0]) });
    });
    socket.on('bot:ended', (data) => { match.ended = data; });
    socket.on('bot:cancelled', (data) => { match.cancelled = data.reason; });
    return match;
}

function open(match, change) {
    const page = openAiPage(origin, match.watchUrl, change);
    sockets.push(page.socket);
    return page;
}

async function testWholeMatch() {
    const match = await start();
    check('the link of whoever started the match has the key', /#ai=[0-9a-f]{32}$/.test(match.watchUrl), match.watchUrl);
    const stranger = open({ watchUrl: match.watchUrl.replace(/ai=.*/, 'ai=0000') });
    await wait(300);
    const page = open(match);
    await until(() => match.ended);
    check('the page plays the AI to the end', page.turns > 3 && ['blue', 'red', 'draw'].includes(match.ended.winner), page.turns);
    check('a page with a wrong key is never asked', stranger.turns === 0);

    const log = replay(match.matchId);
    check('the log names the AI', log.ai?.level === 'easy' && log.ai.team === 'red' && log.ai.version > 0, log.ai);
    check('the log does not hold the key', !JSON.stringify(log).includes(page.key));
    const honest = checkMatch(match.matchId);
    check('an honest match passes the check', honest.status === 0 && /(\d+) of \1 AI turns/.test(honest.stdout), honest);
    const old = path.join(dir, 'old.json');
    fs.writeFileSync(old, JSON.stringify({ ...log, ai: { ...log.ai, version: 0 } }));
    check('another AI version is not judged', checkMatch(old).status === 2);
    const { record } = await fetch(`${origin}/api/profiles/bots/${bot.id}`).then(res => res.json());
    check('the result is in the history', record.length === 1 && record[0].level === 'easy', record);
}

async function testCheating() {
    const match = await start();
    // A page that lets the bot win: the AI never does anything
    open(match, answer => ({ ...answer, plan: { unitId: answer.plan.unitId, dest: null, action: null } }));
    await until(() => match.ended);
    const result = checkMatch(match.matchId);
    check('changed moves are found', result.status === 1 && /logged "end_turn .*the AI plays "/.test(result.stdout), result);
}

async function testReload() {
    const match = await start();
    let quiet = false;
    const first = open(match, answer => (quiet ? null : answer));
    await until(() => first.turns > 1);
    quiet = true; // still thinking when the page is closed
    const asked = first.turns;
    await until(() => first.turns > asked);
    first.socket.close();
    await wait(500);
    const second = open(match);
    await until(() => second.turns > 2 || match.ended);
    check('another page carries on after the first one closed', !match.cancelled && second.turns > 0);
}

async function testAway() {
    const match = await start();
    const viewer = open({ watchUrl: match.watchUrl.replace(/#.*/, '') });
    await until(() => match.cancelled);
    await until(() => viewer.cancelled);
    check('with no page the match is cancelled', match.cancelled === 'ai_away' && viewer.cancelled === 'ai_away' && viewer.status === 'away', { bot: match.cancelled, viewer: viewer.cancelled, status: viewer.status });
    check('and its replay says so', replay(match.matchId).endReason === 'ai_away' && !!replay(match.matchId).endedAt);
}

async function testBadAnswers() {
    const matches = await Promise.all([start(), start(), start()]);
    open(matches[0], answer => ({ ...answer, plan: { unitId: 'red_Taki', dest: { row: 0, col: 0 }, action: null } }));
    open(matches[1], answer => ({ ...answer, plan: { unitId: { a: 1 }, dest: 5, action: 'x' } }));
    open(matches[2], () => null);
    await until(() => matches.every(match => match.cancelled));
    check('an illegal, a broken and a missing answer all cancel the match',
        matches.map(match => match.cancelled).join() === 'ai_illegal,ai_illegal,ai_away', matches.map(match => match.cancelled));
}

const log = fs.openSync(path.join(dir, 'log.txt'), 'w');
const server = spawn('node', ['server.js'], { cwd: root, stdio: ['ignore', log, log], env });
try {
    await until(() => fetch(`${origin}/api/health`).then(res => res.ok, () => false));
    const results = [];
    // The first alone: it counts the matches in the history
    for (const group of [[testWholeMatch], [testCheating, testReload, testAway, testBadAnswers]]) {
        results.push(...await Promise.allSettled(group.map(test => test())));
    }
    for (const { reason } of results) if (reason) check('test crashed', false, reason.stack);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    sockets.forEach(socket => socket.close());
    server.kill();
    closeDb();
    const text = fs.readFileSync(path.join(dir, 'log.txt'), 'utf8');
    check('no server errors', !/TypeError|ReferenceError|Match log failed|Error handling/.test(text), text.match(/.*(TypeError|ReferenceError|Match log failed|Error handling).*/)?.[0]);
    check('the key is not in the server log', !/ai=[0-9a-f]{32}|"key"/.test(text));
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
