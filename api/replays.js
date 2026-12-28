import express from 'express';
import { upsertAiReplay } from '../services/replayStore.js';
import { getCatalogReplay, listCatalogReplays } from '../services/replayCatalog.js';

const router = express.Router();

router.get('/', (req, res) => {
    res.json({ replays: listCatalogReplays() });
});

router.get('/:id', (req, res) => {
    const replay = getCatalogReplay(req.params.id);
    if (!replay) {
        res.status(404).json({ error: 'Replay not found' });
        return;
    }
    res.json(replay);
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
