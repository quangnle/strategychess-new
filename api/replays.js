import express from 'express';
import { upsertAiReplay } from '../services/replayStore.js';
import { getCatalogReplay, listCatalogReplays } from '../services/replayCatalog.js';
import { readMatchClock } from '../services/matchClock.js';
import { adminOf } from '../services/admins.js';

const router = express.Router();

const viewerOf = req => (req.identity && !req.identity.guest ? req.identity.userId : null);

router.get('/', (req, res) => {
    res.json({ replays: listCatalogReplays(viewerOf(req)) });
});

router.get('/:id', (req, res) => {
    const replay = getCatalogReplay(req.params.id, viewerOf(req), () => !!adminOf(req));
    if (!replay) {
        res.status(404).json({ error: 'Replay not found' });
        return;
    }
    res.json(replay.state === 'live' ? { ...replay, clock: readMatchClock(req.params.id) } : replay);
});

router.post('/', (req, res) => {
    const result = upsertAiReplay(req.body);
    if (result.status !== 200) {
        res.status(result.status).json({ error: result.error });
        return;
    }
    res.json({ ok: true, matchId: result.matchId, ignored: !!result.ignored });
});

export default router;
