// The match log: every way a game can end, records, paging, renames and deletions.
//
//   node tools/test-match-log.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import ServerGameManager from '../services/gameManager.js';
import { createBot, deleteBot } from '../services/botStore.js';
import { closeDb, getDb } from '../services/db.js';
import { nextElo, rateMatch } from '../services/elo.js';
import { getRecord, listMatches } from '../services/matchLog.js';
import { getUser, loginWithIdentity, setUserName } from '../services/users.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-log-'));
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
process.env.REPLAY_DIR = path.join(dir, 'replays');
let fail = 0;
const log = console.log;
console.log = () => {};

function check(label, ok, detail = '') {
    if (!ok) fail++;
    log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok ? '' : `  — ${JSON.stringify(detail)}`}`);
}

const ALL = Number.MAX_SAFE_INTEGER;
const roster = { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] };
const seats = new Map();
const games = new ServerGameManager({ store: { getMatchPlayers: id => seats.get(id), updateMatch() {} } });
let count = 0;

// Plays a match between two ids and ends it the way `finish` says
function play(blue, red, finish, options) {
    const id = `match_${++count}`;
    seats.set(id, [blue, red].map((userId, i) => ({
        userId, username: `name of ${userId}`, joinedAt: i, team: { teamId: i ? 'red' : 'blue' }
    })));
    const game = games.createGame(id, id, { blue: roster, red: roster }, options);
    game.addPlayer(blue);
    game.addPlayer(red);
    finish(game);
    return game;
}

const units = (game, team) => game.gameLogic.matchInfo[team === 'blue' ? 'team1' : 'team2'].units;
const endNow = game => game.endGame(game.gameLogic.isGameEnd());

try {
    const an = loginWithIdentity('google', 'an');
    const binh = loginWithIdentity('google', 'binh');
    setUserName(an, 'An An');
    setUserName(binh, 'Binh');

    const last = () => listMatches(an, ALL).matches[0];
    play(an, binh, game => { units(game, 'red').find(unit => unit.name === 'Base').hp = 0; endNow(game); });
    check('destroying the base', last().result === 'win' && last().endReason === 'base', last());
    play(an, binh, game => { units(game, 'blue').forEach(unit => { if (unit.name !== 'Base') unit.hp = 0; }); endNow(game); });
    check('losing the whole army', last().result === 'loss' && last().endReason === 'wipe', last());
    play(binh, an, game => { game.gameLogic.roundNo = 20; endNow(game); });
    check('round limit is a draw', last().result === 'draw' && last().endReason === 'draw' && last().rounds === 20, last());
    const twice = play(an, binh, game => game.forfeitGame(binh, 'opponent_disconnected'));
    check('losing the connection', last().result === 'loss' && last().endReason === 'disconnected', last());
    twice._finishReplay(twice.replay.winner);
    check('a match is logged once', getRecord(an)[0].wins + getRecord(an)[0].losses + getRecord(an)[0].draws === 4);
    play(an, binh, () => {});
    check('an unfinished match is not logged', listMatches(an, ALL).matches.length === 4);
    check('both sides agree', getRecord(an)[0].wins === getRecord(binh)[0].losses && getRecord(an)[0].draws === 1, getRecord(binh));

    setUserName(binh, 'Binh Moi');
    check('history shows the new name', last().opponent.name === 'Binh Moi' && last().opponent.hasProfile, last());

    const { bot } = createBot(an, 'Alpha');
    const house = level => ({ kind: 'bot', houseLevel: level });
    play(bot.id, 'house_ai', game => game.forfeitGame('house_ai', 'bot_disconnected'), house('hard'));
    play(bot.id, 'house_ai', game => { units(game, 'red').find(unit => unit.name === 'Base').hp = 0; endNow(game); }, house('easy'));
    check('bot records are split by level, easiest first',
        JSON.stringify(getRecord(bot.id).map(row => [row.level, row.wins, row.losses])) === '[["easy",1,0],["hard",0,1]]', getRecord(bot.id));
    check('bot matches do not count for the owner', getRecord(an).length === 1);
    play(an, bot.id, game => game.forfeitGame(an, 'opponent_left'));
    deleteBot(an, bot.id);
    check('matches of a deleted bot leave the history',
        listMatches(an, ALL).matches.every(match => match.opponent.id !== bot.id) && getRecord(bot.id).length === 0,
        listMatches(an, ALL).matches);

    for (let i = 0; i < 40; i++) play(an, binh, game => game.forfeitGame(an, 'opponent_left'));
    const seen = [];
    let cursor = ALL;
    let pages = 0;
    while (cursor) {
        const page = listMatches(an, cursor);
        seen.push(...page.matches.map(match => match.id));
        cursor = page.next;
        pages++;
    }
    check('paging covers every match once', seen.length === 44 && new Set(seen).size === 44 && pages === 3, { seen: seen.length, pages });

    // 400 points of difference means ten to one odds
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    const strong = { elo: 1400, rated: 50 };
    const weak = { elo: 1000, rated: 50 };
    check('Elo formula', near(nextElo(weak, strong, 1), 1000 + 20 * 10 / 11) && near(nextElo(strong, weak, 1), 1400 + 20 / 11) &&
        near(nextElo(strong, strong, 0.5), 1400) && near(nextElo({ elo: 1000, rated: 0 }, weak, 0), 980));
    const [a, b] = [getUser(an), getUser(binh)];
    check('players are rated, bots do not touch their Elo', a.rated === 44 && b.rated === 44 && a.elo > 1000 && b.elo < 1000 &&
        Math.abs(a.elo + b.elo - 2000) <= 1, [a, b]);
    play(an, 'guest_0123456789abcdef', game => game.forfeitGame(an, 'opponent_left'));
    check('guests are not rated', getUser(an).rated === 44 && last().eloChange === null);

    // The same matches rated again from scratch, as the migration does
    getDb().exec('UPDATE users SET elo = 1000, rated = 0');
    for (const seq of getDb().prepare('SELECT seq FROM matches ORDER BY seq').pluck().all()) rateMatch(getDb(), seq);
    check('rating old matches gives the same Elo', getUser(an).elo === a.elo && getUser(binh).elo === b.elo, [getUser(an), a]);

    const plan = getDb().prepare(
        'EXPLAIN QUERY PLAN SELECT * FROM match_players WHERE player_id = ? AND match_seq < ? ORDER BY match_seq DESC'
    ).all(an, ALL).map(row => row.detail).join();
    check('history reads use the index', /match_players_player/.test(plan) && !/TEMP B-TREE/.test(plan), plan);
} catch (error) {
    check('test crashed', false, error.stack);
} finally {
    games.shutdown();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(fail ? 1 : 0);
