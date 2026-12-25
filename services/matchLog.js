// Results of finished matches, for profiles. The moves themselves stay in the replay files.
//
// Only matches the server refereed are logged. Games against the AI run in the
// browser, which could report any result it likes.

import { getDb } from './db.js';
import { rateMatch } from './elo.js';
import { publicWinner } from '../core-logic/public-state.js';

const PAGE_SIZE = 20;
const TEAMS = ['blue', 'red'];

const FORFEITS = {
    opponent_left: 'left',
    opponent_disconnected: 'disconnected',
    bot_disconnected: 'disconnected',
    bot_timeout: 'timeout'
};

function endReasonOf(game, winner) {
    if (game.endReason) return FORFEITS[game.endReason] || 'left';
    if (winner === 'draw') return 'draw';
    const { team1, team2 } = game.gameLogic.matchInfo;
    const loser = [team1, team2].find(team => team.teamId !== winner);
    const base = loser.units.find(unit => unit.name === 'Base');
    return !base || base.hp <= 0 ? 'base' : 'wipe';
}

export function logMatch(game) {
    const { matchId, players, teams, actions, createdAt, endedAt } = game.replay;
    const winner = publicWinner(game.winner);
    const seats = TEAMS.map(team => players.find(player => player.team === team));
    if (!winner || seats.some(seat => !seat)) return;

    const db = getDb();
    db.transaction(() => {
        const { changes } = db.prepare(`
            INSERT OR IGNORE INTO matches (id, kind, level, winner, end_reason, rounds, actions, created_at, ended_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(matchId, game.kind, game.houseLevel, winner, endReasonOf(game, winner),
            game.gameLogic.roundNo, actions.length, createdAt, endedAt);
        if (!changes) return; // already logged
        const insert = db.prepare(
            'INSERT INTO match_players (match_seq, team, player_id, name, hero, units) VALUES (?, ?, ?, ?, ?, ?)'
        );
        const seq = db.prepare('SELECT seq FROM matches WHERE id = ?').pluck().get(matchId);
        for (const { team, userId, username } of seats) {
            insert.run(seq, team, userId, username, teams[team].hero, JSON.stringify(teams[team].units));
        }
        rateMatch(db, seq);
    })();
}

// Wins, losses and draws, split by opponent: other players, other bots (level is null), or each House AI level
export function getRecord(playerId) {
    return getDb().prepare(`
        SELECT m.kind, m.level,
            SUM(m.winner = me.team) AS wins,
            SUM(m.winner NOT IN (me.team, 'draw')) AS losses,
            SUM(m.winner = 'draw') AS draws
        FROM match_players me JOIN matches m ON m.seq = me.match_seq
        WHERE me.player_id = ?
        GROUP BY m.kind, m.level
        ORDER BY m.kind DESC, CASE m.level WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 WHEN 'hard' THEN 3 WHEN 'expert' THEN 4 ELSE 0 END
    `).all(playerId);
}

// Newest first. `next` is the cursor for the following page, or null on the last one.
export function listMatches(playerId, before) {
    const rows = getDb().prepare(`
        SELECT m.*, me.team, me.hero, me.units, me.elo_before, me.elo_after,
            foe.player_id AS foeId, foe.hero AS foeHero, foe.units AS foeUnits,
            COALESCE(users.name, bots.name, foe.name) AS foeName,
            users.id IS NOT NULL OR bots.id IS NOT NULL AS foeHasProfile
        FROM match_players me
        JOIN matches m ON m.seq = me.match_seq
        JOIN match_players foe ON foe.match_seq = me.match_seq AND foe.team <> me.team
        LEFT JOIN users ON users.id = foe.player_id
        LEFT JOIN bots ON bots.id = foe.player_id
        WHERE me.player_id = ? AND me.match_seq < ?
        ORDER BY me.match_seq DESC LIMIT ?
    `).all(playerId, before, PAGE_SIZE + 1);

    const page = rows.slice(0, PAGE_SIZE);
    return {
        matches: page.map(row => ({
            id: row.id,
            kind: row.kind,
            level: row.level,
            result: row.winner === 'draw' ? 'draw' : row.winner === row.team ? 'win' : 'loss',
            endReason: row.end_reason,
            rounds: row.rounds,
            endedAt: row.ended_at,
            eloChange: row.elo_after === null ? null : Math.round(row.elo_after) - Math.round(row.elo_before),
            team: row.team,
            hero: row.hero,
            units: JSON.parse(row.units),
            opponent: {
                id: row.foeId,
                name: row.foeName,
                hero: row.foeHero,
                units: JSON.parse(row.foeUnits),
                hasProfile: !!row.foeHasProfile
            }
        })),
        next: rows.length > PAGE_SIZE ? page.at(-1).seq : null
    };
}
