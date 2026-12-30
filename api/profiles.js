import express from 'express';
import { findBot, listOwnedBots, publicBot } from '../services/botStore.js';
import { getRecord, listMatches } from '../services/matchLog.js';
import { displayName, getUser } from '../services/users.js';
import { adminOf } from '../services/admins.js';
import { HOUSE_AI_ID } from '../services/botMatchService.js';

const router = express.Router();

// Profiles are public, so only names and results go out: no linked accounts
const publicUser = user => ({ id: user.id, name: displayName(user), createdAt: user.createdAt, elo: user.elo, rated: user.rated });

function sendMatches(req, res, playerId, ownerId = null) {
    const before = Number(req.query.before);
    const page = listMatches(playerId, Number.isSafeInteger(before) && before > 0 ? before : Number.MAX_SAFE_INTEGER);
    const viewer = req.identity && !req.identity.guest ? req.identity.userId : null;
    const seesAll = (ownerId && ownerId === viewer) || !!adminOf(req);
    res.json({
        success: true,
        ...page,
        // House AI replays are only for the bot's owner, see replayCatalog.js
        matches: page.matches.map(match => (match.kind === 'bot' && match.opponent.id === HOUSE_AI_ID && !seesAll
            ? { ...match, replay: false }
            : match))
    });
}

const notFound = res => res.status(404).json({ success: false, code: 'not_found', error: 'Profile not found' });

router.get('/users/:id', (req, res) => {
    const user = getUser(req.params.id);
    if (!user) return notFound(res);
    res.json({
        success: true,
        user: publicUser(user),
        record: getRecord(user.id),
        bots: listOwnedBots(user.id).map(bot => ({ ...publicBot(bot), record: getRecord(bot.id) }))
    });
});

router.get('/bots/:id', (req, res) => {
    const bot = findBot(req.params.id);
    if (!bot) return notFound(res);
    const owner = bot.ownerId && getUser(bot.ownerId);
    res.json({
        success: true,
        bot: publicBot(bot),
        owner: owner ? publicUser(owner) : null,
        record: getRecord(bot.id)
    });
});

router.get('/users/:id/matches', (req, res) => {
    if (!getUser(req.params.id)) return notFound(res);
    sendMatches(req, res, req.params.id);
});

router.get('/bots/:id/matches', (req, res) => {
    const bot = findBot(req.params.id);
    if (!bot) return notFound(res);
    sendMatches(req, res, bot.id, bot.ownerId);
});

export default router;
