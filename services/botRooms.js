// Rooms where two people put their bots against each other.
//
// Everyone sees a waiting room in the lobby. A room with a key needs that key
// to take the second seat; a room without a key is open. Both people are logged
// in, so the server knows whose bots are playing before the match starts.
// Rooms live in memory, like the matches they lead to.

import crypto from 'crypto';
import { findBot, findOwnedBot, publicBot } from './botStore.js';
import { isOnline, matchOf, startVersus } from './botLobby.js';
import { displayName, getUser, isBanned } from './users.js';

const OPEN_MS = Number(process.env.ROOM_OPEN_MS) || 30 * 60 * 1000;
// Browsers slow down timers in background tabs to one a minute, so this must be longer
const HOST_AWAY_MS = Number(process.env.ROOM_AWAY_MS) || 3 * 60 * 1000;
const GUEST_IDLE_MS = Number(process.env.ROOM_GUEST_MS) || 60 * 1000;
const STARTED_MS = 5 * 60 * 1000; // both pages have moved on to the match by then
const CHECK_MS = 1000;
const MAX_WRONG_KEYS = 5;
const TITLE_MAX = 40;
const WELCOME_MAX = 200;
const KEY_RE = /^[A-Z0-9]{4,12}$/;

const rooms = new Map();

function fail(code, message, extra) {
    throw Object.assign(new Error(message), { code, extra });
}

const cleanKey = key => String(key ?? '').replace(/[\s-]/g, '').toUpperCase();
const isMember = (room, userId) => !!userId && (room.host.userId === userId || room.guest?.userId === userId);
const textLength = text => [...text].length;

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

function cleanTitle(title, fallback) {
    const text = String(title ?? '').trim().normalize('NFC').replace(/\s+/g, ' ');
    if (!text) return fallback;
    if (textLength(text) > TITLE_MAX || /[\u0000-\u001f]/.test(text)) {
        fail('bad_title', `Room title must be 1-${TITLE_MAX} characters`);
    }
    return text;
}

function cleanWelcome(welcome) {
    const text = String(welcome ?? '').trim().normalize('NFC').replace(/\r\n/g, '\n');
    if (!text) return '';
    if (textLength(text) > WELCOME_MAX || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
        fail('bad_welcome', `Welcome text must be at most ${WELCOME_MAX} characters`);
    }
    return text;
}

// Empty means an open room. A key is whatever the host typed, after spaces and dashes are dropped.
function cleanOptionalKey(key) {
    const cleaned = cleanKey(key);
    if (!cleaned) return null;
    if (!KEY_RE.test(cleaned)) fail('bad_key', 'A room key must be 4-12 letters or digits');
    return cleaned;
}

function identityOfBot(bot) {
    if (!bot.ownerId) fail('no_owner', 'This bot needs an owner to host a room');
    const user = getUser(bot.ownerId);
    if (!user || isBanned(bot.ownerId)) fail('no_owner', 'This bot needs an owner to host a room');
    return { userId: bot.ownerId, username: displayName(user) };
}

function markGuestPresence(room) {
    if (!room.guest) {
        room.guestOfflineAt = null;
        return;
    }
    if (isOnline(room.guest.botId)) room.guestOfflineAt = null;
    else if (!room.guestOfflineAt) room.guestOfflineAt = Date.now();
}

export function createRoom(identity, botId, options = {}) {
    requireFree(identity.userId);
    const host = seatFor(identity, botId);
    const bot = findBot(host.botId);
    const now = Date.now();
    const room = {
        id: `room_${crypto.randomBytes(6).toString('hex')}`,
        key: cleanOptionalKey(options.key),
        title: cleanTitle(options.title, bot?.name || 'Bot'),
        welcome: cleanWelcome(options.welcome),
        hostedByBot: !!options.hostedByBot,
        host,
        guest: null,
        createdAt: now,
        expiresAt: now + OPEN_MS,
        hostSeenAt: now,
        guestOfflineAt: null,
        wrongKeys: new Map(), // userId -> count
        matchId: null
    };
    rooms.set(room.id, room);
    return roomView(room, identity.userId);
}

export function createRoomForBot(bot, options = {}) {
    return createRoom(identityOfBot(bot), bot.id, { ...options, hostedByBot: true });
}

export function joinRoom(identity, roomId, key, botId) {
    const room = requireRoom(roomId);
    const { userId } = identity;
    // The host may fill the second seat with another of their own bots, to test
    const isHost = room.host.userId === userId;
    if (room.guest || room.matchId) fail('room_full', 'This room is full');
    requireFree(userId, room.id);
    if (!isHost && room.key) {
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
    markGuestPresence(room);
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
        room.guestOfflineAt = null;
        room.hostSeenAt = Date.now();
    }
}

export function closeRoomForBot(bot) {
    const identity = identityOfBot(bot);
    const room = [...rooms.values()].find(item => item.host.botId === bot.id && !item.matchId);
    if (!room) fail('room_closed', 'This room is closed');
    leaveRoom(identity, room.id);
}

function startWhenReady(room) {
    if (room.matchId || !room.guest) return;
    const bots = [room.host, room.guest].map(seat => findBot(seat.botId));
    if (!bots.every(bot => bot && isOnline(bot.id) && !matchOf(bot.id))) return;
    room.matchId = startVersus(...bots);
    room.expiresAt = Date.now() + STARTED_MS;
}

function hostStillHere(room, now) {
    if (room.hostedByBot && isOnline(room.host.botId)) {
        room.hostSeenAt = now;
        if (!room.matchId) room.expiresAt = now + OPEN_MS;
        return true;
    }
    return now - room.hostSeenAt <= HOST_AWAY_MS;
}

function kickIdleGuest(room, now) {
    if (!room.guest || room.matchId) return;
    markGuestPresence(room);
    if (room.guestOfflineAt && now - room.guestOfflineAt > GUEST_IDLE_MS) {
        room.guest = null;
        room.guestOfflineAt = null;
        room.hostSeenAt = now;
    }
}

function checkRooms() {
    const now = Date.now();
    for (const room of rooms.values()) {
        const hostLeft = !room.guest && !hostStillHere(room, now);
        const seatGone = !room.matchId && [room.host, room.guest].some(seat => seat && (!findBot(seat.botId) || isBanned(seat.userId)));
        if (now > room.expiresAt || hostLeft || seatGone) {
            rooms.delete(room.id);
            continue;
        }
        try {
            kickIdleGuest(room, now);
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
        title: room.title,
        welcome: room.welcome,
        hasKey: !!room.key,
        hostedByBot: room.hostedByBot,
        createdAt: new Date(room.createdAt).toISOString(),
        host: seatView(room.host),
        guest: seatView(room.guest),
        isHost: room.host.userId === userId,
        isMember: member,
        matchId: room.matchId,
        ...(member && room.key ? { key: room.key } : {})
    };
}

export function getRoom(roomId, userId) {
    const room = requireRoom(roomId);
    if (room.host.userId === userId) room.hostSeenAt = Date.now();
    return roomView(room, userId);
}

export function getRoomForBot(bot) {
    const identity = identityOfBot(bot);
    const room = [...rooms.values()].find(item => item.host.botId === bot.id && !item.matchId);
    return room ? roomView(room, identity.userId) : null;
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
