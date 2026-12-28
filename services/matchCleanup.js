// Removing a saved match, including the ones left behind when a bot is deleted.

import { getDb } from './db.js';
import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { cancelMatch } from './botMatchService.js';
import { deleteReplay, getReplay, isSafeReplayId, listReplays } from './replayStore.js';
import { rerateAll } from './elo.js';

const isUserBot = id => typeof id === 'string' && id.startsWith('bot_');

function knownMatch(matchId) {
    return !!(gameManager.getGame(matchId) || getReplay(matchId)
        || getDb().prepare('SELECT 1 FROM matches WHERE id = ?').get(matchId));
}

// A live match is stopped first. Returns whether a logged result was removed.
export function removeMatch(matchId) {
    if (!isSafeReplayId(matchId) || !knownMatch(matchId)) return false;
    if (gameManager.getGame(matchId)?.status === 'active') cancelMatch(matchId, 'admin');
    const logged = getDb().prepare('SELECT 1 FROM matches WHERE id = ?').get(matchId);
    if (logged) getDb().prepare('DELETE FROM matches WHERE id = ?').run(matchId);
    deleteReplay(matchId);
    gameManager.removeGame?.(matchId);
    matchService.store.deleteMatch?.(matchId);
    return !!logged;
}

function dropMatches(ids) {
    let rated = false;
    for (const id of ids) rated = removeMatch(id) || rated;
    if (rated) rerateAll(getDb());
}

function matchIdsOfBot(botId) {
    const ids = new Set(
        getDb().prepare('SELECT m.id FROM matches m JOIN match_players p ON p.match_seq = m.seq WHERE p.player_id = ?')
            .pluck().all(botId)
    );
    for (const replay of listReplays()) {
        if ((replay.players || []).some(player => player.userId === botId)) ids.add(replay.matchId);
    }
    for (const game of gameManager.listGames()) {
        if (game.players?.includes(botId)) ids.add(String(game.matchId));
    }
    return ids;
}

// Matches of a bot that no longer exists, so its owner cannot be looked up
export function purgeMatchesOfBot(botId) {
    dropMatches(matchIdsOfBot(botId));
}

export function purgeOrphanBotMatches() {
    const known = new Set(getDb().prepare('SELECT id FROM bots').pluck().all());
    const gone = id => isUserBot(id) && !known.has(id);
    const ids = new Set();
    for (const replay of listReplays()) {
        if ((replay.players || []).some(player => gone(player.userId))) ids.add(replay.matchId);
    }
    for (const id of getDb().prepare(`
        SELECT DISTINCT m.id FROM matches m
        JOIN match_players p ON p.match_seq = m.seq
        WHERE p.player_id LIKE 'bot_%'
    `).pluck().all()) {
        const seats = getDb().prepare('SELECT player_id FROM match_players WHERE match_seq = (SELECT seq FROM matches WHERE id = ?)').pluck().all(id);
        if (seats.some(gone)) ids.add(id);
    }
    dropMatches(ids);
}
