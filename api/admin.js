import express from 'express';
import { loginAdmin, logoutAdmin, requireAdmin } from '../services/admins.js';
import { ban, bots, cancel, counts, deleteAnyBot, finishedMatches, liveMatches, players } from '../services/adminData.js';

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

const pageOf = query => ({ q: query.q, offset: Math.max(0, parseInt(query.offset, 10) || 0) });

router.get('/live', (req, res) => res.json({ success: true, admin: req.admin, counts: counts(), items: liveMatches(), next: null }));
router.get('/matches', (req, res) => res.json({ success: true, ...finishedMatches(pageOf(req.query)) }));
router.get('/players', (req, res) => res.json({ success: true, ...players(pageOf(req.query)) }));
router.get('/bots', (req, res) => res.json({ success: true, ...bots(pageOf(req.query)) }));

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

router.post('/matches/:id/cancel', action('cancel match', cancel));
router.post('/players/:id/ban', action('ban', id => ban(id, true)));
router.post('/players/:id/unban', action('unban', id => ban(id, false)));
router.delete('/bots/:id', action('delete bot', deleteAnyBot));

export default router;
