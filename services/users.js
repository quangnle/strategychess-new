import crypto from 'crypto';
import { getDb } from './db.js';

const NAME_RE = /^[\p{L}\p{N}]+(?:[ _-][\p{L}\p{N}]+)*$/u;
// Names the game itself uses for players
const RESERVED_RE = /^(house ai|ai|you|blue|red|admin|guest|player[ _-]?\d*)$/;

function nameKey(name) {
    return name.normalize('NFKC').toLowerCase();
}

function cleanName(input) {
    const name = String(input || '').trim().normalize('NFC');
    const length = [...name].length;
    if (length < 3 || length > 20 || !NAME_RE.test(name)) return null;
    return name;
}

// Before a player picks a name, and for guests
export function defaultName(id) {
    return `Player_${parseInt(id.slice(-6), 16) % 10000}`;
}

export function displayName(user) {
    return user.name || defaultName(user.id);
}

export function getUser(userId) {
    const user = getDb().prepare('SELECT id, name, created_at AS createdAt, ROUND(elo) AS elo, rated FROM users WHERE id = ?').get(userId);
    if (!user) return null;
    user.providers = getDb().prepare('SELECT provider FROM identities WHERE user_id = ? ORDER BY provider').pluck().all(userId);
    return user;
}

export function isNameTaken(input) {
    const key = nameKey(String(input || '').trim());
    return RESERVED_RE.test(key) || !!getDb().prepare('SELECT 1 FROM users WHERE name_key = ?').get(key);
}

// Returns null on success, otherwise an error code
export function setUserName(userId, input) {
    const name = cleanName(input);
    if (!name) return 'bad_name';
    const key = nameKey(name);
    if (RESERVED_RE.test(key)) return 'name_taken';
    const owner = getDb().prepare('SELECT id FROM users WHERE name_key = ?').pluck().get(key);
    if (owner && owner !== userId) return 'name_taken';
    getDb().prepare('UPDATE users SET name = ?, name_key = ? WHERE id = ?').run(name, key, userId);
    return null;
}

export function isBanned(userId) {
    return !!getDb().prepare('SELECT banned_at FROM users WHERE id = ?').pluck().get(userId);
}

export function setBanned(userId, banned) {
    getDb().prepare('UPDATE users SET banned_at = ? WHERE id = ?').run(banned ? new Date().toISOString() : null, userId);
    if (banned) getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function deleteUser(userId) {
    return getDb().prepare('DELETE FROM users WHERE id = ?').run(userId).changes > 0;
}

function addIdentity(userId, provider, subject) {
    getDb().prepare('INSERT INTO identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?)')
        .run(provider, subject, userId, new Date().toISOString());
}

function findIdentity(provider, subject) {
    return getDb().prepare('SELECT user_id FROM identities WHERE provider = ? AND subject = ?').pluck().get(provider, subject);
}

// The user behind a Google/GitHub account, created on the first login
export function loginWithIdentity(provider, subject) {
    const existing = findIdentity(provider, subject);
    if (existing) return existing;
    const userId = `user_${crypto.randomBytes(8).toString('hex')}`;
    getDb().transaction(() => {
        getDb().prepare('INSERT INTO users (id, created_at) VALUES (?, ?)').run(userId, new Date().toISOString());
        addIdentity(userId, provider, subject);
    })();
    return userId;
}

// Returns null on success, otherwise an error code
export function linkIdentity(userId, provider, subject) {
    const owner = findIdentity(provider, subject);
    if (owner === userId) return null;
    if (owner) return 'linked_elsewhere';
    if (getUser(userId)?.providers.includes(provider)) return 'provider_linked';
    addIdentity(userId, provider, subject);
    return null;
}
