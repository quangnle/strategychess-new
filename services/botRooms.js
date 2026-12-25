// Rooms where two people put their bots against each other.
//
// Everyone sees a waiting room in the lobby, but only someone with its key can
// take the second seat. The host sends the key by chat. Both people are logged
// in, so the server knows whose bots are playing before the match starts.
// Rooms live in memory, like the matches they lead to.

import crypto from 'crypto';
import { findBot, findOwnedBot, publicBot } from './botStore.js';
import { isOnline, matchOf, startVersus } from './botLobby.js';
import { isBanned } from './users.js';

const OPEN_MS = Number(process.env.ROOM_OPEN_MS) || 30 * 60 * 1000;
// Browsers slow down timers in background tabs to one a minute, so this must be longer
const HOST_AWAY_MS = Number(process.env.ROOM_AWAY_MS) || 3 * 60 * 1000;
const STARTED_MS = 5 * 60 * 1000; // both pages have moved on to the match by then
const CHECK_MS = 1000;
const MAX_WRONG_KEYS = 5;
const KEY_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const KEY_LENGTH = 6;

const rooms = new Map();

function fail(code, message, extra) {
    throw Object.assign(new Error(message), { code, extra });
}

const newKey = () => Array.from({ length: KEY_LENGTH }, () => KEY_LETTERS[crypto.randomInt(KEY_LETTERS.length)]).join('');
const cleanKey = key => String(key ?? '').replace(/[\s-]/g, '').toUpperCase();
const isMember = (room, userId) => !!userId && (room.host.userId === userId || room.guest?.userId === userId);

function roomOf(userId) {
    return [...rooms.values()].find(room => !room.matchId && isMember(room, userId)) || null;
}

function requireFree(userId, exceptId) {
    const room = roomOf(userId);
    if (room && room.id !== exceptId) fail('in_room', 'You are already in a room', { roomId: room.id });
}

function seatFor(identity, botId) {
    if (!findOwnedBot(identity.userId, botId)) fail('no_bot', 'Choose one of your bots');
    return { userId: identity.userId, name: identity.username, botId };
}

function requireRoom(roomId) {
    return rooms.get(roomId) || fail('room_closed', 'This room is closed');
}

export function createRoom(identity, botId) {
    requireFree(identity.userId);
    const now = Date.now();
    const room = {
        id: `room_${crypto.randomBytes(6).toString('hex')}`,
        key: newKey(),
        host: seatFor(identity, botId),
        guest: null,
        createdAt: now,
        expiresAt: now + OPEN_MS,
        hostSeenAt: now,
        wrongKeys: new Map(), // userId -> count
        matchId: null
    };
    rooms.set(room.id, room);
    return roomView(room, identity.userId);
}

export function joinRoom(identity, roomId, key, botId) {
    const room = requireRoom(roomId);
    const { userId } = identity;
    // The host may fill the second seat with another of their own bots, to test
    const isHost = room.host.userId === userId;
    if (room.guest || room.matchId) fail('room_full', 'This room is full');
    requireFree(userId, room.id);
    if (!isHost) {
        const wrong = room.wrongKeys.get(userId) || 0;
        if (wrong >= MAX_WRONG_KEYS) fail('key_locked', 'Too many wrong keys for this room');
        if (cleanKey(key) !== room.key) {
            room.wrongKeys.set(userId, wrong + 1);
            fail('wrong_key', 'Wrong key', { left: MAX_WRONG_KEYS - wrong - 1 });
        }
    }
    const seat = seatFor(identity, botId);
    if (seat.botId === room.host.botId) fail('same_bot', 'A bot cannot play itself');
    room.guest = seat;
    room.expiresAt = Date.now() + OPEN_MS;
    startWhenReady(room);
    return roomView(room, userId);
}

// The host leaving closes the room; the guest leaving frees the seat
export function leaveRoom(identity, roomId) {
    const room = requireRoom(roomId);
    if (room.matchId) fail('room_started', 'The match has started');
    if (room.host.userId === identity.userId) {
        rooms.delete(room.id);
    } else if (room.guest?.userId === identity.userId) {
        room.guest = null;
        room.hostSeenAt = Date.now();
    }
}

function startWhenReady(room) {
    if (room.matchId || !room.guest) return;
    const bots = [room.host, room.guest].map(seat => findBot(seat.botId));
    if (!bots.every(bot => bot && isOnline(bot.id) && !matchOf(bot.id))) return;
    room.matchId = startVersus(...bots);
    room.expiresAt = Date.now() + STARTED_MS;
}

function checkRooms() {
    const now = Date.now();
    for (const room of rooms.values()) {
        const hostLeft = !room.guest && now - room.hostSeenAt > HOST_AWAY_MS;
        const seatGone = !room.matchId && [room.host, room.guest].some(seat => seat && (!findBot(seat.botId) || isBanned(seat.userId)));
        if (now > room.expiresAt || hostLeft || seatGone) {
            rooms.delete(room.id);
            continue;
        }
        try {
            startWhenReady(room);
        } catch (error) {
            console.error(`Room ${room.id} could not start:`, error.message);
        }
    }
}
setInterval(checkRooms, CHECK_MS).unref();

function seatView(seat) {
    if (!seat) return null;
    const bot = findBot(seat.botId);
    return {
        user: { id: seat.userId, name: seat.name },
        bot: publicBot(bot),
        state: !isOnline(seat.botId) ? 'offline' : matchOf(seat.botId) ? 'busy' : 'online'
    };
}

// Only the two members get the key
function roomView(room, userId) {
    const member = isMember(room, userId);
    return {
        id: room.id,
        createdAt: new Date(room.createdAt).toISOString(),
        host: seatView(room.host),
        guest: seatView(room.guest),
        isHost: room.host.userId === userId,
        isMember: member,
        matchId: room.matchId,
        ...(member ? { key: room.key } : {})
    };
}

export function getRoom(roomId, userId) {
    const room = requireRoom(roomId);
    if (room.host.userId === userId) room.hostSeenAt = Date.now();
    return roomView(room, userId);
}

// Rooms with a free seat, and the viewer's own room even when it is full
export function listRooms(userId) {
    return [...rooms.values()]
        .filter(room => !room.matchId && (!room.guest || isMember(room, userId)))
        .map(room => {
            const { key, ...view } = roomView(room, userId);
            return view;
        });
}
