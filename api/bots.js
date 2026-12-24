import express from 'express';
import { createBot, publicBot, findBotByToken } from '../services/botStore.js';
import { createBotMatch, readBotToken } from '../services/botMatchService.js';
import { startBotMatchLoop } from '../services/botMatchLoop.js';

const router = express.Router();

router.post('/', (req, res) => {
    try {
        const created = createBot(req.body?.name);
        res.json({
            success: true,
            bot: created.bot,
            token: created.token
        });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
});

router.get('/me', (req, res) => {
    const bot = findBotByToken(readBotToken(req));
    if (!bot) return res.status(401).json({ success: false, error: 'Invalid bot token' });
    res.json({ success: true, bot: publicBot(bot) });
});

router.post('/matches', (req, res) => {
    try {
        const token = readBotToken(req);
        const created = createBotMatch(token, req.body || {});
        startBotMatchLoop(created.matchId);
        res.json({
            success: true,
            matchId: created.matchId,
            botTeam: created.botTeam,
            houseTeam: created.houseTeam,
            level: created.level,
            watchUrl: `/watch.html?matchId=${encodeURIComponent(created.matchId)}`,
            state: created.publicState
        });
    } catch (error) {
        const status = error.message === 'Invalid bot token' ? 401 : 400;
        res.status(status).json({ success: false, error: error.message });
    }
});

export default router;
