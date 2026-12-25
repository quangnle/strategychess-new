// Elo for two separate ladders: people (PvP) and bots (bot against bot).
//
// Not rated: guests, matches against the House AI, and two bots of the same
// owner (or of nobody), since one person decides both sides of those.

export const START_ELO = 1000;
const NEW_PLAYER_GAMES = 20;

// New players move fast so they reach their level in a few matches
const kFactor = rated => (rated < NEW_PLAYER_GAMES ? 40 : 20);

export function nextElo(player, opponent, score) {
    const expected = 1 / (1 + 10 ** ((opponent.elo - player.elo) / 400));
    return player.elo + kFactor(player.rated) * (score - expected);
}

function findRated(db, [a, b]) {
    const both = prefix => a.player_id.startsWith(prefix) && b.player_id.startsWith(prefix);
    const table = both('user_') ? 'users' : both('bot_') ? 'bots' : null;
    if (!table || a.player_id === b.player_id) return null;
    const find = db.prepare(`SELECT * FROM ${table} WHERE id = ?`);
    const rows = [find.get(a.player_id), find.get(b.player_id)];
    if (!rows[0] || !rows[1]) return null;
    if (table === 'bots' && (!rows[0].owner_id || !rows[1].owner_id || rows[0].owner_id === rows[1].owner_id)) return null;
    return { table, rows };
}

// After a logged match is removed, Elo is rebuilt from the matches that remain
export function rerateAll(db) {
    db.exec(`
        UPDATE users SET elo = ${START_ELO}, rated = 0;
        UPDATE bots SET elo = ${START_ELO}, rated = 0;
        UPDATE match_players SET elo_before = NULL, elo_after = NULL;
    `);
    for (const seq of db.prepare('SELECT seq FROM matches ORDER BY seq').pluck().all()) rateMatch(db, seq);
}

// Rates one logged match. Call it once per match, in the order they were played.
export function rateMatch(db, seq) {
    const winner = db.prepare('SELECT winner FROM matches WHERE seq = ?').pluck().get(seq);
    const seats = db.prepare('SELECT team, player_id FROM match_players WHERE match_seq = ? ORDER BY team').all(seq);
    const found = findRated(db, seats);
    if (!found) return;

    const { table, rows } = found;
    seats.forEach((seat, i) => {
        const score = winner === 'draw' ? 0.5 : winner === seat.team ? 1 : 0;
        const elo = nextElo(rows[i], rows[1 - i], score);
        db.prepare(`UPDATE ${table} SET elo = ?, rated = rated + 1 WHERE id = ?`).run(elo, seat.player_id);
        db.prepare('UPDATE match_players SET elo_before = ?, elo_after = ? WHERE match_seq = ? AND team = ?')
            .run(rows[i].elo, elo, seq, seat.team);
    });
}
