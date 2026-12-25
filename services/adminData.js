// What the admin page lists and does

import { getDb } from './db.js';
import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { findBot, removeBot } from './botStore.js';
import { kickBot, isOnline } from './botLobby.js';
import { cancelMatch } from './botMatchService.js';
import { disconnectBot, disconnectUser, viewerCount } from './gameBroadcast.js';
import { displayName, getUser, setBanned, deleteUser } from './users.js';
import { deleteReplay, getReplay, isSafeReplayId, listReplays } from './replayStore.js';
import { rerateAll } from './elo.js';

const PAGE_SIZE = 30;
const FILTERS = new Set(['all', 'live', 'finished', 'draw', 'abandoned']);
const everyBotOf = userId => getDb().prepare('SELECT id FROM bots WHERE owner_id = ?').pluck().all(userId);

function fail(code) {
    throw Object.assign(new Error(code), { code });
}

function page(rows, toItem, offset) {
    const items = rows.slice(offset, offset + PAGE_SIZE).map(toItem);
    return {
        items,
        next: offset + PAGE_SIZE < rows.length ? offset + PAGE_SIZE : null,
        total: rows.length,
        offset,
        pageSize: PAGE_SIZE
    };
}

function pageSql(rows, toItem, offset, total) {
    return {
        items: rows.slice(0, PAGE_SIZE).map(toItem),
        next: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
        total,
        offset,
        pageSize: PAGE_SIZE
    };
}

export function counts() {
    return {
        ...getDb().prepare(`SELECT
            (SELECT COUNT(*) FROM users) AS players,
            (SELECT COUNT(*) FROM bots) AS bots`).get(),
        matches: collectMatches().length
    };
}

function winnerOf(winner) {
    if (winner === 'blue' || winner === 'red' || winner === 'draw') return winner;
    if (winner && typeof winner === 'object') {
        if (winner.team === 'red' || winner.teamId === 'red') return 'red';
        if (winner.team === 'blue' || winner.teamId === 'blue') return 'blue';
    }
    return null;
}

function seatOf(players, team) {
    const player = (players || []).find(item => item.team === team);
    return { id: player?.userId || '', name: player?.username || team };
}

function liveById() {
    return new Map(liveMatches().map(match => [match.id, match]));
}

// Every saved match: live games, finished results, abandoned replays, and browser AI games
function collectMatches() {
    const live = liveById();
    const byId = new Map();

    for (const replay of listReplays()) {
        const blue = seatOf(replay.players, 'blue');
        const red = seatOf(replay.players, 'red');
        const winner = winnerOf(replay.winner);
        const running = live.get(replay.matchId);
        byId.set(replay.matchId, {
            id: replay.matchId,
            kind: replay.source === 'ai' ? 'ai' : replay.source === 'bot' ? 'bot' : 'pvp',
            level: running?.level || null,
            blue: running?.blue || blue.name,
            red: running?.red || red.name,
            blueId: blue.id,
            redId: red.id,
            status: running ? 'live' : winner ? 'finished' : 'abandoned',
            winner,
            endReason: null,
            rounds: running?.round ?? null,
            startedAt: running?.startedAt || replay.createdAt,
            endedAt: running ? null : replay.endedAt,
            inRoom: running?.inRoom || 0
        });
    }

    const logged = getDb().prepare(`
        SELECT m.*, blue.name AS blue, red.name AS red, blue.player_id AS blueId, red.player_id AS redId
        FROM matches m
        JOIN match_players blue ON blue.match_seq = m.seq AND blue.team = 'blue'
        JOIN match_players red ON red.match_seq = m.seq AND red.team = 'red'
    `).all();
    for (const row of logged) {
        const current = byId.get(row.id) || {};
        const running = live.get(row.id);
        byId.set(row.id, {
            ...current,
            id: row.id,
            kind: row.kind,
            level: row.level,
            blue: row.blue,
            red: row.red,
            blueId: row.blueId,
            redId: row.redId,
            status: running ? 'live' : 'finished',
            winner: row.winner,
            endReason: row.end_reason,
            rounds: row.rounds,
            startedAt: row.created_at,
            endedAt: running ? null : row.ended_at,
            inRoom: running?.inRoom || 0
        });
    }

    for (const match of live.values()) {
        const current = byId.get(match.id) || {};
        byId.set(match.id, {
            ...current,
            id: match.id,
            kind: match.kind,
            level: match.level,
            blue: match.blue,
            red: match.red,
            status: 'live',
            winner: null,
            rounds: match.round,
            startedAt: match.startedAt,
            endedAt: null,
            inRoom: match.inRoom
        });
    }

    return [...byId.values()].sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
}

function matchesQuery(match, raw, q) {
    if (!q) return true;
    if (match.id === raw || match.blueId === raw || match.redId === raw) return true;
    const fold = text => String(text || '').normalize('NFC').toLowerCase();
    return fold(match.blue).includes(q) || fold(match.red).includes(q);
}

function matchesFilter(match, filter) {
    if (filter === 'live') return match.status === 'live';
    if (filter === 'finished') return match.status === 'finished';
    if (filter === 'draw') return match.winner === 'draw';
    if (filter === 'abandoned') return match.status === 'abandoned';
    return true;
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

export function finishedMatches({ q, offset, filter }) {
    const { raw, q: folded } = search(q);
    const chosen = FILTERS.has(filter) ? filter : 'all';
    const rows = collectMatches().filter(match => matchesFilter(match, chosen) && matchesQuery(match, raw, folded));
    return page(rows, match => match, Math.max(0, offset || 0));
}

export function players({ q, offset }) {
    const params = { ...search(q), offset };
    const where = `WHERE @q = '' OR id = @raw OR instr(fold(name), @q)`;
    const total = getDb().prepare(`SELECT COUNT(*) FROM users ${where}`).pluck().get(params);
    const rows = getDb().prepare(`
        SELECT users.*, (SELECT COUNT(*) FROM bots WHERE owner_id = users.id) AS bots FROM users
        ${where}
        ORDER BY created_at DESC, id LIMIT ${PAGE_SIZE + 1} OFFSET @offset
    `).all(params);
    return pageSql(rows, row => ({
        id: row.id, name: displayName(row), elo: Math.round(row.elo), rated: row.rated, bots: row.bots,
        createdAt: row.created_at, bannedAt: row.banned_at
    }), offset, total);
}

export function bots({ q, offset }) {
    const params = { ...search(q), offset };
    const where = `WHERE @q = '' OR bots.id = @raw OR owner_id = @raw OR instr(fold(bots.name), @q) OR instr(fold(users.name), @q)`;
    const total = getDb().prepare(`
        SELECT COUNT(*) FROM bots LEFT JOIN users ON users.id = bots.owner_id ${where}
    `).pluck().get(params);
    const rows = getDb().prepare(`
        SELECT bots.*, users.name AS ownerName FROM bots LEFT JOIN users ON users.id = bots.owner_id
        ${where}
        ORDER BY bots.created_at DESC, bots.id LIMIT ${PAGE_SIZE + 1} OFFSET @offset
    `).all(params);
    return pageSql(rows, row => ({
        id: row.id, name: row.name, elo: Math.round(row.elo), rated: row.rated, createdAt: row.created_at,
        online: isOnline(row.id),
        owner: row.owner_id && { id: row.owner_id, name: displayName({ id: row.owner_id, name: row.ownerName }) }
    }), offset, total);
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

function knownMatch(matchId) {
    return !!(gameManager.getGame(matchId) || getReplay(matchId)
        || getDb().prepare('SELECT 1 FROM matches WHERE id = ?').get(matchId));
}

function removeMatch(matchId) {
    if (!isSafeReplayId(matchId) || !knownMatch(matchId)) fail('not_found');
    if (gameManager.getGame(matchId)?.status === 'active') cancelMatch(matchId, 'admin');
    const logged = getDb().prepare('SELECT 1 FROM matches WHERE id = ?').get(matchId);
    if (logged) getDb().prepare('DELETE FROM matches WHERE id = ?').run(matchId);
    deleteReplay(matchId);
    gameManager.removeGame?.(matchId);
    matchService.store.updateMatch?.(matchId, { status: 'finished', gameOver: true });
    return !!logged;
}

// A live match is stopped first. A logged result is taken out of Elo as well.
export function deleteMatch(matchId) {
    const rated = removeMatch(matchId);
    if (rated) rerateAll(getDb());
}

export function deleteMatches(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string'))];
    if (!list.length) fail('not_found');
    let found = 0;
    let rated = false;
    for (const id of list) {
        try {
            rated = removeMatch(id) || rated;
            found++;
        } catch (error) {
            if (error.code !== 'not_found') throw error;
        }
    }
    if (!found) fail('not_found');
    if (rated) rerateAll(getDb());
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

export function deleteAccount(userId) {
    if (!getUser(userId)) fail('not_found');
    disconnectUser(userId);
    everyBotOf(userId).forEach(dropBot);
    deleteUser(userId);
}

export function deleteAnyBot(botId) {
    if (!findBot(botId)) fail('not_found');
    removeBot(botId);
    dropBot(botId);
}
