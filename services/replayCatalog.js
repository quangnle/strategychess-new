// Public replay list: drop matches of deleted bots, then attach each bot's owner.

import { getDb } from './db.js';
import { displayName } from './users.js';
import { getReplay, listReplays, replayState } from './replayStore.js';
import { purgeOrphanBotMatches, removeMatch } from './matchCleanup.js';
import { rerateAll } from './elo.js';

const isUserBot = id => typeof id === 'string' && id.startsWith('bot_');

function ownersByBot() {
    const rows = getDb().prepare(`
        SELECT bots.id, users.id AS ownerId, users.name AS ownerName
        FROM bots LEFT JOIN users ON users.id = bots.owner_id
    `).all();
    return new Map(rows.map(row => [row.id, row.ownerId && {
        id: row.ownerId,
        name: displayName({ id: row.ownerId, name: row.ownerName })
    }]));
}

function withOwners(players, owners) {
    return (players || []).map(player => {
        if (!isUserBot(player.userId) || !owners.has(player.userId)) return player;
        const owner = owners.get(player.userId);
        return owner ? { ...player, owner } : player;
    });
}

function goneBot(players, owners) {
    return (players || []).some(player => isUserBot(player.userId) && !owners.has(player.userId));
}

export function listCatalogReplays() {
    purgeOrphanBotMatches();
    const owners = ownersByBot();
    return listReplays().map(replay => ({ ...replay, players: withOwners(replay.players, owners) }));
}

export function getCatalogReplay(matchId) {
    const replay = getReplay(matchId);
    if (!replay) return null;
    const owners = ownersByBot();
    if (goneBot(replay.players, owners)) {
        if (removeMatch(matchId)) rerateAll(getDb());
        return null;
    }
    return { ...replay, players: withOwners(replay.players, owners), state: replayState(replay) };
}
