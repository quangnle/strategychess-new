import express from 'express';
import { getDb } from '../services/db.js';
import { displayName } from '../services/users.js';

const router = express.Router();
const SIZE = 50;

const toRow = row => ({ id: row.id, name: row.name, elo: Math.round(row.elo), rated: row.rated, hero: row.hero });

// The hero each one plays most, to show beside the name
const favouriteHero = table => `(SELECT hero FROM match_players WHERE player_id = ${table}.id
    GROUP BY hero ORDER BY COUNT(*) DESC, hero LIMIT 1) AS hero`;

// Only those who have played a rated match and are not banned
router.get('/', (req, res) => {
    const db = getDb();
    const players = db.prepare(`
        SELECT *, ${favouriteHero('users')} FROM users
        WHERE rated > 0 AND banned_at IS NULL ORDER BY elo DESC, rated DESC, id LIMIT ?
    `).all(SIZE);
    const bots = db.prepare(`
        SELECT bots.*, users.name AS ownerName, ${favouriteHero('bots')} FROM bots LEFT JOIN users ON users.id = bots.owner_id
        WHERE bots.rated > 0 AND users.banned_at IS NULL ORDER BY bots.elo DESC, bots.rated DESC, bots.id LIMIT ?
    `).all(SIZE);
    res.json({
        success: true,
        players: players.map(user => toRow({ ...user, name: displayName(user) })),
        bots: bots.map(bot => ({
            ...toRow(bot),
            owner: bot.owner_id && { id: bot.owner_id, name: displayName({ id: bot.owner_id, name: bot.ownerName }) }
        }))
    });
});

export default router;
