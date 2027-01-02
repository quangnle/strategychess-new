import express from 'express';
import {
    MAX_BOTS_PER_USER, claimBot, createBot, deleteBot, findBotByToken, findOwnedBot,
    listOwnedBots, publicBot, rotateToken, updateBot
} from '../services/botStore.js';
import { createBotMatch, readBotToken, watchUrl } from '../services/botMatchService.js';
import { isOnline, kickBot, matchOf, startHouse, startPractice } from '../services/botLobby.js';
import { closeRoomForBot, createRoomForBot, getRoomForBot } from '../services/botRooms.js';
import { requireUser } from '../services/sessions.js';

const router = express.Router();

const STATUS = {
    not_found: 404, too_many_bots: 409, bot_owned: 409,
    bot_offline: 409, bot_busy: 409, active_match: 409, room_closed: 404, room_started: 409,
    in_room: 409, no_owner: 403, bad_title: 400, bad_welcome: 400, bad_key: 400
};

// Runs the handler and turns its errors into the API's JSON shape
function reply(handler) {
    return (req, res) => {
        try {
            res.json({ success: true, ...handler(req) });
        } catch (error) {
            res.status(STATUS[error.code] || 400).json({ success: false, error: error.message, code: error.code, ...error.extra });
        }
    };
}

// ---- Called by the owner, from the website

router.get('/', requireUser, reply(req => ({
    bots: listOwnedBots(req.identity.userId).map(bot => {
        const matchId = matchOf(bot.id);
        return { ...publicBot(bot), online: isOnline(bot.id), watchUrl: matchId && watchUrl(matchId) };
    }),
    max: MAX_BOTS_PER_USER
})));

router.post('/', requireUser, reply(req => createBot(req.identity.userId, req.body?.name, req.body?.roster)));

router.post('/claim', requireUser, reply(req => ({ bot: claimBot(req.identity.userId, req.body?.token) })));

router.post('/practice', requireUser, (req, res) => {
    const bot = findOwnedBot(req.identity.userId, req.body?.botId);
    if (!bot) return res.status(404).json({ success: false, error: 'Bot not found', code: 'not_found' });
    try {
        const created = startPractice(req.identity.userId, bot, req.body || {});
        res.json({
            success: true,
            matchId: created.matchId,
            botTeam: created.botTeam,
            humanTeam: created.humanTeam,
            playUrl: created.playUrl,
            state: created.publicState
        });
    } catch (error) {
        res.status(STATUS[error.code] || 400).json({ success: false, error: error.message, code: error.code });
    }
});

router.post('/:botId/token', requireUser, reply(req => {
    const token = rotateToken(req.identity.userId, req.params.botId);
    kickBot(req.params.botId);
    return { token };
}));

router.patch('/:botId', requireUser, reply(req => ({ bot: updateBot(req.identity.userId, req.params.botId, req.body || {}) })));

router.delete('/:botId', requireUser, reply(req => {
    deleteBot(req.identity.userId, req.params.botId);
    kickBot(req.params.botId);
    return {};
}));

// ---- Called with a bot token, from anywhere

function requireBot(req, res) {
    const bot = findBotByToken(readBotToken(req));
    if (!bot) {
        res.status(401).json({ success: false, error: 'Invalid bot token', code: 'bad_token' });
        return null;
    }
    return bot;
}

function botReply(handler) {
    return (req, res) => {
        const bot = requireBot(req, res);
        if (!bot) return;
        try {
            res.json({ success: true, ...handler(bot, req) });
        } catch (error) {
            if (!error.code) console.error('Bot room request failed:', error);
            res.status(STATUS[error.code] || 400)
                .json({ success: false, error: error.message, code: error.code, ...error.extra });
        }
    };
}

router.get('/me', (req, res) => {
    const bot = findBotByToken(readBotToken(req));
    if (!bot) return res.status(401).json({ success: false, error: 'Invalid bot token' });
    res.json({ success: true, bot: publicBot(bot) });
});

// A hanging bot opens a waiting room, then opens another after each match.
router.get('/rooms', botReply(bot => ({ room: getRoomForBot(bot) })));
router.post('/rooms', botReply((bot, req) => ({ room: createRoomForBot(bot, req.body || {}) })));
router.post('/rooms/close', botReply(bot => {
    closeRoomForBot(bot);
    return {};
}));

// With a token: the match waits for the bot to join by its id.
// With `botId`, from the website: the bot must be online and is called into the match.
router.post('/matches', (req, res) => {
    const token = readBotToken(req);
    const bot = token
        ? findBotByToken(token)
        : req.identity && !req.identity.guest && findOwnedBot(req.identity.userId, req.body?.botId);
    if (!bot) return res.status(401).json({ success: false, error: 'Invalid bot token', code: 'bad_token' });
    try {
        const created = (token ? createBotMatch : startHouse)(bot, req.body || {});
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
        res.status(STATUS[error.code] || 400).json({ success: false, error: error.message, code: error.code });
    }
});

export default router;
