import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME_RE = /^[\p{L}\p{N} _.-]{1,40}$/u;

function botsFile() {
    const configured = process.env.BOT_STORE_PATH;
    if (configured && String(configured).trim()) return path.resolve(String(configured));
    return path.join(projectRoot, 'data', 'bots.json');
}

function ensureDir(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
}

function readAll() {
    const file = botsFile();
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeAll(bots) {
    const file = botsFile();
    ensureDir(file);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(bots, null, 2));
    fs.renameSync(tmp, file);
}

export function hashToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createBot(name) {
    const trimmed = String(name || '').trim();
    if (!NAME_RE.test(trimmed)) {
        throw new Error('Bot name must be 1-40 letters, numbers, spaces, or ._-');
    }

    const token = `scb_${crypto.randomBytes(24).toString('hex')}`;
    const bot = {
        id: `bot_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        name: trimmed,
        tokenHash: hashToken(token),
        createdAt: new Date().toISOString()
    };

    const bots = readAll();
    bots.push(bot);
    writeAll(bots);
    return { bot: publicBot(bot), token };
}

export function publicBot(bot) {
    if (!bot) return null;
    return { id: bot.id, name: bot.name, createdAt: bot.createdAt };
}

export function findBotByToken(token) {
    if (!token || typeof token !== 'string') return null;
    const tokenHash = hashToken(token.trim());
    return readAll().find(bot => bot.tokenHash === tokenHash) || null;
}

export function findBotById(botId) {
    if (!botId) return null;
    return readAll().find(bot => bot.id === botId) || null;
}

export function listBots() {
    return readAll().map(publicBot);
}
