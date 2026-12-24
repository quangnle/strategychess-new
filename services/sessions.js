// Who is making this request. Players who log in get a row in `sessions`; everyone
// else gets a signed guest cookie, which costs no storage. Either way the server
// issues the id, so nobody can play as someone else.

import crypto from 'crypto';
import { getDb, serverSecret } from './db.js';
import { getUser } from './users.js';
import { publicOrigin } from '../utils/public-origin.js';

const SESSION_COOKIE = 'sc_session';
const SESSION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

export function sign(text) {
    return crypto.createHmac('sha256', serverSecret()).update(text).digest('base64url');
}

export function isSigned(text, signature) {
    const expected = Buffer.from(sign(text));
    const actual = Buffer.from(String(signature));
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function readCookie(header, name) {
    for (const part of String(header || '').split(';')) {
        const at = part.indexOf('=');
        if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
    }
    return null;
}

export function setCookie(req, res, name, value, maxAgeMs) {
    res.append('Set-Cookie', [
        `${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax',
        `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
        ...(publicOrigin(req).startsWith('https:') ? ['Secure'] : [])
    ].join('; '));
}

function defaultName(id) {
    return `Player_${parseInt(id.slice(-6), 16) % 10000}`;
}

export function newGuest() {
    const userId = `guest_${crypto.randomBytes(8).toString('hex')}`;
    return { userId, username: defaultName(userId), guest: true };
}

export function identityFromCookies(cookieHeader) {
    const value = readCookie(cookieHeader, SESSION_COOKIE);
    if (!value) return null;

    const [kind, secret, signature] = value.split('.');
    if (kind === 'g') {
        const userId = `guest_${secret}`;
        if (!/^[0-9a-f]{16}$/.test(secret || '') || !isSigned(userId, signature)) return null;
        return { userId, username: defaultName(userId), guest: true };
    }

    const userId = getDb().prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
        .pluck().get(sha256(value), Date.now());
    const user = userId && getUser(userId);
    if (!user) return null;
    return { userId, username: user.name || defaultName(userId), guest: false, needsName: !user.name };
}

export function startGuest(req, res) {
    const guest = newGuest();
    setCookie(req, res, SESSION_COOKIE, `g.${guest.userId.slice(6)}.${sign(guest.userId)}`, SESSION_DAYS * DAY_MS);
    req.identity = guest;
}

export function startUserSession(req, res, userId) {
    endUserSession(req);
    const value = `u.${crypto.randomBytes(32).toString('base64url')}`;
    const now = Date.now();
    getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    getDb().prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .run(sha256(value), userId, new Date(now).toISOString(), now + SESSION_DAYS * DAY_MS);
    setCookie(req, res, SESSION_COOKIE, value, SESSION_DAYS * DAY_MS);
}

export function endUserSession(req) {
    const value = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (value) getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(value));
}

// ---- Express

export function attachIdentity(req, res, next) {
    req.identity = identityFromCookies(req.headers.cookie);
    next();
}

export function ensureIdentity(req, res) {
    if (!req.identity) startGuest(req, res);
}

export function requireIdentity(req, res, next) {
    if (req.identity) return next();
    res.status(401).json({ success: false, error: 'No session. Open the website first.', code: 'no_session' });
}

export function requireUser(req, res, next) {
    if (!req.identity || req.identity.guest) {
        return res.status(401).json({ success: false, error: 'Log in first', code: 'login_required' });
    }
    if (req.identity.needsName) {
        return res.status(403).json({ success: false, error: 'Choose a display name first', code: 'name_required' });
    }
    next();
}

// ---- Socket.IO

export function attachSocketIdentity(socket, next) {
    const identity = identityFromCookies(socket.handshake.headers.cookie);
    if (identity) {
        socket.userId = identity.userId;
        socket.username = identity.username;
        socket.isGuest = identity.guest;
    }
    next();
}
