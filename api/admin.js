import express from 'express';
import { loginAdmin, logoutAdmin, requireAdmin } from '../services/admins.js';
import {
    ban, bots, cancel, counts, deleteAccount, deleteAnyBot, deleteMatch, deleteMatches,
    finishedMatches, liveMatches, players
} from '../services/adminData.js';
import { listBotIncidents } from '../services/botIncidents.js';

const router = express.Router();

router.post('/login', async (req, res, next) => {
    try {
        const code = await loginAdmin(req, res, req.body?.name, req.body?.password);
        if (code) return res.status(code === 'locked' ? 429 : 401).json({ success: false, code });
        res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

router.post('/logout', (req, res) => {
    logoutAdmin(req, res);
    res.json({ success: true });
});

router.use(requireAdmin);

const pageOf = query => ({
    q: query.q,
    offset: Math.max(0, parseInt(query.offset, 10) || 0),
    filter: query.filter
});

router.get('/live', (req, res) => res.json({ success: true, admin: req.admin, counts: counts(), items: liveMatches(), next: null }));
router.get('/matches', (req, res) => res.json({ success: true, counts: counts(), ...finishedMatches(pageOf(req.query)) }));
router.get('/players', (req, res) => res.json({ success: true, counts: counts(), ...players(pageOf(req.query)) }));
router.get('/bots', (req, res) => res.json({ success: true, counts: counts(), ...bots(pageOf(req.query)) }));
router.get('/incidents', (req, res) => res.json({
    success: true,
    items: listBotIncidents({ matchId: req.query.matchId, limit: req.query.limit })
}));

// Does it, and leaves a line in the server log
function action(name, run) {
    return (req, res) => {
        try {
            run(req.params.id);
            console.log(`[admin] ${req.admin}: ${name} ${req.params.id}`);
            res.json({ success: true });
        } catch (error) {
            if (error.code !== 'not_found') throw error;
            res.status(404).json({ success: false, code: error.code });
        }
    };
}

router.post('/matches/delete', (req, res) => {
    try {
        const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
        deleteMatches(ids);
        console.log(`[admin] ${req.admin}: delete matches ${ids.join(',')}`);
        res.json({ success: true });
    } catch (error) {
        if (error.code !== 'not_found') throw error;
        res.status(404).json({ success: false, code: error.code });
    }
});
router.post('/matches/:id/cancel', action('cancel match', cancel));
router.delete('/matches/:id', action('delete match', deleteMatch));
router.post('/players/:id/ban', action('ban', id => ban(id, true)));
router.post('/players/:id/unban', action('unban', id => ban(id, false)));
router.delete('/players/:id', action('delete player', deleteAccount));
router.delete('/bots/:id', action('delete bot', deleteAnyBot));

export default router;
