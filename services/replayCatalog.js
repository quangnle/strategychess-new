// Replay list: drop matches of deleted bots, then attach each bot's owner.
// A bot's match against the House AI is private: only that bot's owner sees it.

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

// Among bot matches, only two users' bots playing each other are public
function isPrivate(replay) {
    if (replay.source !== 'bot') return false;
    const players = replay.players || [];
    return players.length !== 2 || !players.every(player => isUserBot(player.userId));
}

function ownsBotIn(players, viewerId) {
    return !!viewerId && players.some(player => player.owner?.id === viewerId);
}

// Public replays, plus the viewer's own private ones. `mine` marks matches of the viewer's bots.
export function listCatalogReplays(viewerId = null) {
    purgeOrphanBotMatches();
    const owners = ownersByBot();
    const list = [];
    for (const replay of listReplays()) {
        const players = withOwners(replay.players, owners);
        const mine = replay.source === 'bot' && ownsBotIn(players, viewerId);
        const hidden = isPrivate(replay);
        if (hidden && !mine) continue;
        list.push({ ...replay, players, ...(mine && { mine }), ...(hidden && { private: true }) });
    }
    return list;
}

export function getCatalogReplay(matchId, viewerId = null, isAdmin = () => false) {
    const replay = getReplay(matchId);
    if (!replay) return null;
    const owners = ownersByBot();
    if (goneBot(replay.players, owners)) {
        if (removeMatch(matchId)) rerateAll(getDb());
        return null;
    }
    const players = withOwners(replay.players, owners);
    if (isPrivate(replay) && !ownsBotIn(players, viewerId) && !isAdmin()) return null;
    return { ...replay, players, state: replayState(replay) };
}
