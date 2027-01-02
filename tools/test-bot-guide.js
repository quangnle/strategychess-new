// Plays the bots shown to users: the downloadable sample and the starter code in
// the web guide, on both sides, against Easy House AI on a throwaway server.
//
//   node tools/test-bot-guide.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { closeDb } from '../services/db.js';
import { createBot } from '../services/botStore.js';
import { loginWithIdentity } from '../services/users.js';
import { starterBot, guideSections } from '../public/bots-guide.js';
import { rulesText } from '../public/bot-rules.js';
import { openAiPage } from './ai-page.js';
import { freePort } from './free-port.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-guide-'));
const port = await freePort();
const origin = `http://localhost:${port}`;
let fail = 0;

function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok || !detail ? '' : '  — ' + detail}`);
}

async function post(url, body, token) {
    const res = await fetch(origin + url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body)
    });
    return res.json();
}

async function play(file, botTeam, owner) {
    const { bot: { id }, token } = createBot(owner, `${file} ${botTeam}`);
    const { matchId, watchUrl } = await post('/api/bots/matches', { level: 'easy', botTeam }, token);
    const page = openAiPage(origin, watchUrl);
    const bot = spawn('node', [file], {
        cwd: dir,
        env: { ...process.env, SERVER_URL: origin, BOT_TOKEN: token, MATCH_ID: matchId },
        timeout: 50000
    });
    let output = '';
    bot.stdout.on('data', chunk => { output += chunk; });
    bot.stderr.on('data', chunk => { output += chunk; });
    const exitCode = await new Promise(resolve => bot.on('close', resolve));
    page.socket.close();
    const { state } = await (await fetch(`${origin}/api/matches/${matchId}/public-state`)).json();
    check(`${file} (${botTeam}) finishes with no errors`,
        exitCode === 0 && !/error/i.test(output) && state.status === 'finished' && ['blue', 'red', 'draw'].includes(state.winner),
        output);

    const { record } = await (await fetch(`${origin}/api/profiles/bots/${id}`)).json();
    const expected = state.winner === 'draw' ? 'draws' : state.winner === botTeam ? 'wins' : 'losses';
    check(`${file} (${botTeam}) has the result on its profile`,
        record.length === 1 && record[0].level === 'easy' && record[0][expected] === 1 &&
        record[0].wins + record[0].losses + record[0].draws === 1, JSON.stringify({ state: state.winner, record }));
}

process.env.GAME_DB_PATH = path.join(dir, 'game.db');

const server = spawn('node', ['server.js'], {
    cwd: root,
    stdio: 'ignore',
    env: { ...process.env, PORT: port, GAME_DB_PATH: process.env.GAME_DB_PATH, REPLAY_DIR: path.join(dir, 'replays') }
});

try {
    for (let i = 0; i < 200; i++) {
        if (await fetch(`${origin}/api/health`).then(res => res.ok, () => false)) break;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    // Bots belong to accounts now. The server shares this database file.
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.writeFileSync(path.join(dir, 'random-bot.mjs'), await (await fetch(`${origin}/random-bot.mjs`)).text());
    fs.writeFileSync(path.join(dir, 'my-bot.mjs'), starterBot(true));

    for (const mode of ['ai', 'versus']) {
        const sections = lang => guideSections(lang, origin, mode);
        const ids = lang => sections(lang).map(section => section.id).join();
        check(`${mode}: both languages have the same sections`, ids('vi') === ids('en'));
        const missing = ['vi', 'en'].flatMap(lang => sections(lang).flatMap(section => [...section.html.matchAll(/href="#guide-(\w+)"/g)].map(m => m[1])))
            .filter(id => !ids('vi').split(',').includes(id));
        check(`${mode}: links inside the guide lead somewhere`, !missing.length, missing.join());
        const page = await fetch(`${origin}/bots-${mode}.html`).then(res => res.text());
        check(`${mode}: the page is served`, page.includes('bot-mode.js') && page.includes(`${origin}/bots-${mode}.html`));
    }
    const howto = mode => guideSections('vi', origin, mode).find(section => section.id === 'howto').html;
    check('each mode has its own steps', howto('ai').includes('mức AI') && howto('versus').includes('Người được mời'));
    // The first character of each line tells headings, lists and tables apart
    const shape = lang => rulesText(lang).split('\n').map(line => line.match(/^(#+|-|\d\.|\||\*\*)?/)[0]).join();
    check('both languages have the same rules layout', shape('vi') === shape('en'));
    const rulesHtml = guideSections('vi', origin, 'ai').find(section => section.id === 'rules').html;
    check('the prompt holds the rules and the sample bot', rulesHtml.includes('# Code mẫu') && rulesHtml.includes('## 8. Kỹ năng'));
    const served = await fetch(`${origin}/bot-rules.js`).then(res => res.ok && fetch(`${origin}/core-logic/definitions.js`)).then(res => res.ok);
    check('the browser can load the rules', served);
    await Promise.all(['random-bot.mjs', 'my-bot.mjs'].flatMap(file => {
        const owner = loginWithIdentity('google', file);
        return ['blue', 'red'].map(team => play(file, team, owner));
    }));
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    server.kill();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
}

process.exit(fail ? 1 : 0);
