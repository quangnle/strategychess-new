import express from 'express';
import { createRoom, getRoom, joinRoom, leaveRoom, listRooms } from '../services/botRooms.js';
import { requireUser } from '../services/sessions.js';

const router = express.Router();

const STATUS = {
    room_closed: 404, wrong_key: 403, key_locked: 429, in_room: 409, room_full: 409, room_started: 409,
    bad_title: 400, bad_welcome: 400, bad_key: 400
};

function reply(handler) {
    return (req, res) => {
        try {
            res.json({ success: true, ...handler(req) });
        } catch (error) {
            if (!error.code) console.error('Room request failed:', error);
            res.status(STATUS[error.code] || 400)
                .json({ success: false, error: error.message, code: error.code, ...error.extra });
        }
    };
}

const viewer = req => (req.identity?.guest ? null : req.identity?.userId);

router.get('/', reply(req => ({ rooms: listRooms(viewer(req)) })));
router.get('/:roomId', reply(req => ({ room: getRoom(req.params.roomId, viewer(req)) })));
router.post('/', requireUser, reply(req => ({
    room: createRoom(req.identity, req.body?.botId, {
        title: req.body?.title,
        welcome: req.body?.welcome,
        key: req.body?.key
    })
})));
router.post('/:roomId/join', requireUser, reply(req => ({
    room: joinRoom(req.identity, req.params.roomId, req.body?.key, req.body?.botId)
})));
router.post('/:roomId/leave', requireUser, reply(req => {
    leaveRoom(req.identity, req.params.roomId);
    return {};
}));

export default router;
