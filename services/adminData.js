// What the admin page lists and does

import { getDb } from './db.js';
import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { findBot, removeBot } from './botStore.js';
import { kickBot, isOnline } from './botLobby.js';
import { cancelMatch } from './botMatchService.js';
import { disconnectBot, disconnectUser, viewerCount } from './gameBroadcast.js';
import { displayName, getUser, setBanned } from './users.js';

const PAGE_SIZE = 30;
const everyBotOf = userId => getDb().prepare('SELECT id FROM bots WHERE owner_id = ?').pluck().all(userId);

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function page(rows, toItem, offset) {
    return { items: rows.slice(0, PAGE_SIZE).map(toItem), next: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null };
}

export function counts() {
    return getDb().prepare(`SELECT
        (SELECT COUNT(*) FROM users) AS players,
        (SELECT COUNT(*) FROM bots) AS bots,
        (SELECT COUNT(*) FROM matches) AS matches`).get();
}

// Every match being played, also those between people
export function liveMatches() {
    return gameManager.listGames()
        .filter(game => game.status === 'active')
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((game) => {
            const players = matchService.store.getMatchPlayers(game.matchId);
            const side = team => players.find(player => (player.team?.teamId || game.getPlayerTeam(player.userId)) === team)?.username || team;
            return {
                id: game.matchId,
                kind: game.kind,
                level: game.houseLevel,
                blue: side('blue'),
                red: side('red'),
                round: game.gameLogic.roundNo,
                startedAt: game.createdAt.toISOString(),
                inRoom: viewerCount(game.matchId)
            };
        });
}

export function finishedMatches({ q, offset }) {
    const rows = getDb().prepare(`
        SELECT m.*, blue.name AS blue, red.name AS red FROM matches m
        JOIN match_players blue ON blue.match_seq = m.seq AND blue.team = 'blue'
        JOIN match_players red ON red.match_seq = m.seq AND red.team = 'red'
        WHERE @q = '' OR m.id = @raw OR instr(fold(blue.name), @q) OR instr(fold(red.name), @q)
            OR blue.player_id = @raw OR red.player_id = @raw
        ORDER BY m.seq DESC LIMIT ${PAGE_SIZE + 1} OFFSET @offset
    `).all({ ...search(q), offset });
    return page(rows, row => ({
        id: row.id, kind: row.kind, level: row.level, blue: row.blue, red: row.red,
        winner: row.winner, endReason: row.end_reason, rounds: row.rounds, endedAt: row.ended_at
    }), offset);
}

export function players({ q, offset }) {
    const rows = getDb().prepare(`
        SELECT users.*, (SELECT COUNT(*) FROM bots WHERE owner_id = users.id) AS bots FROM users
        WHERE @q = '' OR id = @raw OR instr(fold(name), @q)
        ORDER BY created_at DESC, id LIMIT ${PAGE_SIZE + 1} OFFSET @offset
    `).all({ ...search(q), offset });
    return page(rows, row => ({
        id: row.id, name: displayName(row), elo: Math.round(row.elo), rated: row.rated, bots: row.bots,
        createdAt: row.created_at, bannedAt: row.banned_at
    }), offset);
}

export function bots({ q, offset }) {
    const rows = getDb().prepare(`
        SELECT bots.*, users.name AS ownerName FROM bots LEFT JOIN users ON users.id = bots.owner_id
        WHERE @q = '' OR bots.id = @raw OR owner_id = @raw OR instr(fold(bots.name), @q) OR instr(fold(users.name), @q)
        ORDER BY bots.created_at DESC, bots.id LIMIT ${PAGE_SIZE + 1} OFFSET @offset
    `).all({ ...search(q), offset });
    return page(rows, row => ({
        id: row.id, name: row.name, elo: Math.round(row.elo), rated: row.rated, createdAt: row.created_at,
        online: isOnline(row.id),
        owner: row.owner_id && { id: row.owner_id, name: displayName({ id: row.owner_id, name: row.ownerName }) }
    }), offset);
}

function search(q) {
    const raw = String(q ?? '').trim();
    return { raw, q: raw.normalize('NFC').toLowerCase() };
}

export function cancel(matchId) {
    if (gameManager.getGame(matchId)?.status !== 'active') fail('not_found');
    cancelMatch(matchId, 'admin');
}

function dropBot(botId) {
    kickBot(botId);
    disconnectBot(botId);
}

// A banned player is logged out, cannot log in again, and their bots' tokens stop
// working. Matches they are in end like any match whose player left.
export function ban(userId, banned) {
    if (!getUser(userId)) fail('not_found');
    setBanned(userId, banned);
    if (!banned) return;
    disconnectUser(userId);
    everyBotOf(userId).forEach(dropBot);
}

export function deleteAnyBot(botId) {
    if (!findBot(botId)) fail('not_found');
    removeBot(botId);
    dropBot(botId);
}
