// Admin accounts: a name and a password, separate from players' accounts.
// They are only made on the server's own command line, with tools/set-admin.js.

import crypto from 'crypto';
import { promisify } from 'util';
import { getDb } from './db.js';
import { readCookie, setCookie } from './sessions.js';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'sc_admin';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MIN_PASSWORD = 8;
const MAX_WRONG = 10;
const WRONG_MS = 10 * 60 * 1000;

const wrong = new Map(); // name key -> { count, until }

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const nameKey = name => String(name ?? '').trim().normalize('NFKC').toLowerCase();
const hashPassword = (password, salt) => scrypt(password.normalize('NFC'), salt, 32);

// Makes the account, or gives it a new password. Everyone logged in to it is logged out.
export async function setAdmin(name, password) {
    const shown = String(name ?? '').trim();
    if (!shown) throw new Error('Thiếu tên tài khoản');
    if ([...password].length < MIN_PASSWORD) throw new Error(`Mật khẩu phải có ít nhất ${MIN_PASSWORD} ký tự`);
    const salt = crypto.randomBytes(16);
    const hash = await hashPassword(password, salt);
    const db = getDb();
    db.transaction(() => {
        db.prepare(`
            INSERT INTO admins (name_key, name, salt, hash) VALUES (?, ?, ?, ?)
            ON CONFLICT (name_key) DO UPDATE SET name = excluded.name, salt = excluded.salt, hash = excluded.hash
        `).run(nameKey(shown), shown, salt, hash);
        db.prepare('DELETE FROM admin_sessions WHERE name_key = ?').run(nameKey(shown));
    })();
}

// Returns null on success, otherwise an error code
export async function loginAdmin(req, res, name, password) {
    const key = nameKey(name);
    const now = Date.now();
    for (const [k, { until }] of wrong) if (until <= now) wrong.delete(k);
    const tries = wrong.get(key) || { count: 0, until: now + WRONG_MS };
    if (tries.count >= MAX_WRONG) return 'locked';
    // Counted before the slow part, so that many tries at once do not slip through
    tries.count++;
    wrong.set(key, tries);

    const admin = getDb().prepare('SELECT * FROM admins WHERE name_key = ?').get(key);
    // An unknown name takes as long as a wrong password
    const hash = await hashPassword(String(password ?? ''), admin?.salt || Buffer.alloc(16));
    if (!admin || !crypto.timingSafeEqual(hash, admin.hash)) return 'wrong_login';

    wrong.delete(key);
    const token = crypto.randomBytes(32).toString('base64url');
    getDb().prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now);
    getDb().prepare('INSERT INTO admin_sessions (token_hash, name_key, expires_at) VALUES (?, ?, ?)')
        .run(sha256(token), key, now + SESSION_MS);
    setCookie(req, res, COOKIE, token, SESSION_MS);
    return null;
}

export function logoutAdmin(req, res) {
    const token = readCookie(req.headers.cookie, COOKIE);
    if (token) getDb().prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha256(token));
    setCookie(req, res, COOKIE, '', 0);
}

export function adminOf(req) {
    const token = readCookie(req.headers.cookie, COOKIE);
    return (token && getDb().prepare(`
        SELECT admins.name FROM admin_sessions JOIN admins USING (name_key) WHERE token_hash = ? AND expires_at > ?
    `).pluck().get(sha256(token), Date.now())) || null;
}

export function requireAdmin(req, res, next) {
    req.admin = adminOf(req);
    if (!req.admin) return res.status(401).json({ success: false, code: 'admin_required' });
    next();
}
