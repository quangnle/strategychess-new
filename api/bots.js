import express from 'express';
import {
    MAX_BOTS_PER_USER, claimBot, createBot, deleteBot, findBotByToken, findOwnedBot,
    listOwnedBots, publicBot, rotateToken, updateBot
} from '../services/botStore.js';
import { createBotMatch, readBotToken } from '../services/botMatchService.js';
import { challenge, kickBot, listOnline } from '../services/botLobby.js';
import { displayName, getUser } from '../services/users.js';
import { requireUser } from '../services/sessions.js';

const router = express.Router();

const STATUS = {
    not_found: 404, too_many_bots: 409, bot_owned: 409,
    bot_offline: 409, opponent_offline: 409, bot_busy: 409, opponent_busy: 409
};

const watchUrl = matchId => `/watch.html?matchId=${encodeURIComponent(matchId)}`;

// Runs the handler and turns its errors into the API's JSON shape
function reply(handler) {
    return (req, res) => {
        try {
            res.json({ success: true, ...handler(req) });
        } catch (error) {
            res.status(STATUS[error.code] || 400).json({ success: false, error: error.message, code: error.code });
        }
    };
}

// ---- Called by the owner, from the website

router.get('/', requireUser, reply(req => ({
    bots: listOwnedBots(req.identity.userId).map(publicBot),
    max: MAX_BOTS_PER_USER
})));

router.post('/', requireUser, reply(req => createBot(req.identity.userId, req.body?.name, req.body?.roster)));

router.post('/claim', requireUser, reply(req => ({ bot: claimBot(req.identity.userId, req.body?.token) })));

router.post('/:botId/token', requireUser, reply(req => {
    const token = rotateToken(req.identity.userId, req.params.botId);
    kickBot(req.params.botId);
    return { token };
}));

// No acceptance step: both bots just have to be online
router.post('/:botId/challenge', requireUser, reply(req => {
    const bot = findOwnedBot(req.identity.userId, req.params.botId);
    if (!bot) throw Object.assign(new Error('Bot not found'), { code: 'not_found' });
    const matchId = challenge(bot, req.body?.opponentId);
    return { matchId, watchUrl: watchUrl(matchId) };
}));

router.patch('/:botId', requireUser, reply(req => ({ bot: updateBot(req.identity.userId, req.params.botId, req.body || {}) })));

router.delete('/:botId', requireUser, reply(req => {
    deleteBot(req.identity.userId, req.params.botId);
    kickBot(req.params.botId);
    return {};
}));

// ---- Public

router.get('/online', reply(() => ({
    bots: listOnline().map(({ bot, matchId }) => {
        const owner = bot.ownerId && getUser(bot.ownerId);
        return {
            ...publicBot(bot),
            owner: owner ? { id: owner.id, name: displayName(owner) } : null,
            watchUrl: matchId && watchUrl(matchId)
        };
    })
})));

// ---- Called with a bot token, from anywhere

router.get('/me', (req, res) => {
    const bot = findBotByToken(readBotToken(req));
    if (!bot) return res.status(401).json({ success: false, error: 'Invalid bot token' });
    res.json({ success: true, bot: publicBot(bot) });
});

// The bot is named by its token, or by `botId` when its owner is logged in
router.post('/matches', (req, res) => {
    const token = readBotToken(req);
    const bot = token
        ? findBotByToken(token)
        : req.identity && !req.identity.guest && findOwnedBot(req.identity.userId, req.body?.botId);
    if (!bot) return res.status(401).json({ success: false, error: 'Invalid bot token', code: 'bad_token' });
    try {
        const created = createBotMatch(bot, req.body || {});
        res.json({
            success: true,
            matchId: created.matchId,
            botTeam: created.botTeam,
            houseTeam: created.houseTeam,
            level: created.level,
            watchUrl: watchUrl(created.matchId),
            state: created.publicState
        });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

export default router;
