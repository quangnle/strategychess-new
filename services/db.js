import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';
import { START_ELO, rateMatch } from './elo.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let db = null;

function databaseFile() {
    const configured = process.env.GAME_DB_PATH;
    return configured?.trim() ? path.resolve(configured) : path.join(projectRoot, 'data', 'game.db');
}

// Each entry runs once, in order. Never edit one that has shipped: add another.
const MIGRATIONS = [
    (database, file) => {
        database.exec(`
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE users (
                id TEXT PRIMARY KEY,
                name TEXT,
                name_key TEXT UNIQUE,
                created_at TEXT NOT NULL
            );
            CREATE TABLE identities (
                provider TEXT NOT NULL,
                subject TEXT NOT NULL,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                PRIMARY KEY (provider, subject),
                UNIQUE (user_id, provider)
            );
            CREATE TABLE sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE bots (
                id TEXT PRIMARY KEY,
                owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                roster TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX bots_owner ON bots(owner_id);
        `);
        database.prepare('INSERT INTO meta (key, value) VALUES (?, ?)')
            .run('secret', crypto.randomBytes(32).toString('hex'));
        importJsonBots(database, path.join(path.dirname(file), 'bots.json'));
    },
    // Finished matches. player_id has no foreign key: guests and the House AI have
    // no row anywhere, and a match outlives a deleted bot.
    database => database.exec(`
        CREATE TABLE matches (
            seq INTEGER PRIMARY KEY,
            id TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL,
            level TEXT,
            winner TEXT NOT NULL,
            end_reason TEXT NOT NULL,
            rounds INTEGER NOT NULL,
            actions INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            ended_at TEXT NOT NULL
        );
        CREATE TABLE match_players (
            match_seq INTEGER NOT NULL REFERENCES matches(seq) ON DELETE CASCADE,
            team TEXT NOT NULL,
            player_id TEXT NOT NULL,
            name TEXT NOT NULL,
            hero TEXT NOT NULL,
            units TEXT NOT NULL,
            PRIMARY KEY (match_seq, team)
        );
        CREATE INDEX match_players_player ON match_players(player_id, match_seq);
    `),
    // Elo, starting with the matches already logged
    database => {
        database.exec(`
            ALTER TABLE users ADD COLUMN elo REAL NOT NULL DEFAULT ${START_ELO};
            ALTER TABLE users ADD COLUMN rated INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE bots ADD COLUMN elo REAL NOT NULL DEFAULT ${START_ELO};
            ALTER TABLE bots ADD COLUMN rated INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE match_players ADD COLUMN elo_before REAL;
            ALTER TABLE match_players ADD COLUMN elo_after REAL;
        `);
        for (const seq of database.prepare('SELECT seq FROM matches ORDER BY seq').pluck().all()) rateMatch(database, seq);
    },
    // Admin page
    database => database.exec(`
        ALTER TABLE users ADD COLUMN banned_at TEXT;
        CREATE TABLE admins (
            name_key TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            salt BLOB NOT NULL,
            hash BLOB NOT NULL
        );
        CREATE TABLE admin_sessions (
            token_hash TEXT PRIMARY KEY,
            name_key TEXT NOT NULL REFERENCES admins(name_key) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        );
    `)
];

// Bots made before accounts existed have no owner until someone claims them with the token
function importJsonBots(database, file) {
    if (!fs.existsSync(file)) return;
    const bots = JSON.parse(fs.readFileSync(file, 'utf8'));
    const insert = database.prepare(
        'INSERT OR IGNORE INTO bots (id, owner_id, name, token_hash, roster, created_at) VALUES (?, NULL, ?, ?, NULL, ?)'
    );
    for (const bot of bots) insert.run(bot.id, bot.name, bot.tokenHash, bot.createdAt);
    console.log(`Imported ${bots.length} bots from ${file}`);
}

export function getDb() {
    if (db) return db;
    const file = databaseFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const database = new Database(file);
    database.pragma('foreign_keys = ON');
    // SQLite's own lower() only knows a-z
    database.function('fold', { deterministic: true }, text => text && text.normalize('NFC').toLowerCase());
    const version = database.pragma('user_version', { simple: true });
    for (let i = version; i < MIGRATIONS.length; i++) {
        database.transaction(() => {
            MIGRATIONS[i](database, file);
            database.pragma(`user_version = ${i + 1}`);
        })();
    }
    db = database;
    return db;
}

export function closeDb() {
    db?.close();
    db = null;
}

export function serverSecret() {
    return getDb().prepare("SELECT value FROM meta WHERE key = 'secret'").pluck().get();
}
