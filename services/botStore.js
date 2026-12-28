import crypto from 'crypto';
import { getDb } from './db.js';
import { DEFAULT_ROSTERS, sanitizeRoster } from './roster.js';
import { purgeMatchesOfBot } from './matchCleanup.js';

export const MAX_BOTS_PER_USER = 3;
const NAME_RE = /^[\p{L}\p{N} _.-]{1,40}$/u;

// Errors the web page can translate
function fail(code, message) {
    throw Object.assign(new Error(message), { code });
}

function cleanName(name) {
    const trimmed = String(name || '').trim().normalize('NFC');
    if (!NAME_RE.test(trimmed)) fail('bad_name', 'Bot name must be 1-40 letters, numbers, spaces, or ._-');
    return trimmed;
}

function cleanRoster(roster) {
    try {
        return JSON.stringify(sanitizeRoster(roster, DEFAULT_ROSTERS.blue));
    } catch (error) {
        return fail('bad_roster', error.message);
    }
}

function newToken() {
    return `scb_${crypto.randomBytes(24).toString('hex')}`;
}

function fromRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        ownerId: row.owner_id,
        name: row.name,
        roster: row.roster ? JSON.parse(row.roster) : null,
        createdAt: row.created_at,
        elo: Math.round(row.elo),
        rated: row.rated
    };
}

export function hashToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function publicBot(bot) {
    if (!bot) return null;
    return {
        id: bot.id,
        name: bot.name,
        roster: bot.roster || DEFAULT_ROSTERS.blue,
        createdAt: bot.createdAt,
        elo: bot.elo,
        rated: bot.rated
    };
}

export function findBotByToken(token) {
    if (!token || typeof token !== 'string') return null;
    return fromRow(getDb().prepare(`
        SELECT bots.* FROM bots LEFT JOIN users ON users.id = bots.owner_id
        WHERE token_hash = ? AND users.banned_at IS NULL
    `).get(hashToken(token.trim())));
}

export function findBot(botId) {
    return fromRow(getDb().prepare('SELECT * FROM bots WHERE id = ?').get(botId));
}

export function findOwnedBot(ownerId, botId) {
    return fromRow(getDb().prepare('SELECT * FROM bots WHERE id = ? AND owner_id = ?').get(botId, ownerId));
}

export function listOwnedBots(ownerId) {
    return getDb().prepare('SELECT * FROM bots WHERE owner_id = ? ORDER BY created_at, id').all(ownerId).map(fromRow);
}

function checkRoom(ownerId) {
    if (listOwnedBots(ownerId).length >= MAX_BOTS_PER_USER) {
        fail('too_many_bots', `You can have at most ${MAX_BOTS_PER_USER} bots`);
    }
}

export function createBot(ownerId, name, roster) {
    const token = newToken();
    const bot = {
        id: `bot_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        name: cleanName(name),
        roster: cleanRoster(roster)
    };
    checkRoom(ownerId);
    getDb().prepare('INSERT INTO bots (id, owner_id, name, token_hash, roster, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(bot.id, ownerId, bot.name, hashToken(token), bot.roster, new Date().toISOString());
    return { bot: publicBot(findOwnedBot(ownerId, bot.id)), token };
}

// Takes over a bot made before accounts existed
export function claimBot(ownerId, token) {
    const bot = findBotByToken(token);
    if (!bot) fail('bad_token', 'Invalid bot token');
    if (bot.ownerId === ownerId) return publicBot(bot);
    if (bot.ownerId) fail('bot_owned', 'This bot belongs to another account');
    checkRoom(ownerId);
    getDb().prepare('UPDATE bots SET owner_id = ? WHERE id = ? AND owner_id IS NULL').run(ownerId, bot.id);
    return publicBot(findOwnedBot(ownerId, bot.id));
}

function requireOwned(ownerId, botId) {
    return findOwnedBot(ownerId, botId) || fail('not_found', 'Bot not found');
}

export function updateBot(ownerId, botId, { name, roster }) {
    const bot = requireOwned(ownerId, botId);
    getDb().prepare('UPDATE bots SET name = ?, roster = ? WHERE id = ?').run(
        name === undefined ? bot.name : cleanName(name),
        roster === undefined ? (bot.roster && JSON.stringify(bot.roster)) : cleanRoster(roster),
        botId
    );
    return publicBot(findOwnedBot(ownerId, botId));
}

// The old token stops working at once
export function rotateToken(ownerId, botId) {
    requireOwned(ownerId, botId);
    const token = newToken();
    getDb().prepare('UPDATE bots SET token_hash = ? WHERE id = ?').run(hashToken(token), botId);
    return token;
}

export function deleteBot(ownerId, botId) {
    requireOwned(ownerId, botId);
    removeBot(botId);
}

export function removeBot(botId) {
    getDb().prepare('DELETE FROM bots WHERE id = ?').run(botId);
    purgeMatchesOfBot(botId);
}
