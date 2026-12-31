let gameNamespace = null;
let botNamespace = null;
let ioRef = null;

export function setGameNamespaces({ io, game, bot }) {
    ioRef = io || ioRef;
    gameNamespace = game || gameNamespace;
    botNamespace = bot || botNamespace;
}

export function getIo() {
    return ioRef;
}

export function getGameNamespace() {
    return gameNamespace;
}

export function getBotNamespace() {
    return botNamespace;
}

export function broadcastGameAction(matchId, payload) {
    gameNamespace?.to(`game_${matchId}`).emit('game:action_result', payload);
}

export function broadcastGameEnded(matchId, payload) {
    gameNamespace?.to(`game_${matchId}`).emit('game:ended', payload);
}

export function broadcastGameEvent(matchId, event, payload) {
    gameNamespace?.to(`game_${matchId}`).emit(event, payload);
}

// People in the match room on /game. Bots use another namespace, so they do not count.
// The same person in two tabs is listed once.
export function listViewers(matchId) {
    const room = gameNamespace?.adapter?.rooms?.get(`game_${matchId}`);
    if (!room) return [];
    const seen = new Map();
    for (const socketId of room) {
        const socket = gameNamespace.sockets.get(socketId);
        if (!socket) continue;
        const key = socket.userId || socketId;
        if (seen.has(key)) continue;
        const guest = !socket.userId || !!socket.isGuest || String(socket.userId).startsWith('guest_');
        seen.set(key, {
            userId: guest ? null : socket.userId,
            name: socket.username || null,
            guest
        });
    }
    return [...seen.values()];
}

export function viewerCount(matchId) {
    return listViewers(matchId).length;
}

export function broadcastViewers(matchId) {
    const viewers = listViewers(matchId);
    broadcastGameEvent(matchId, 'game:viewers', { matchId, count: viewers.length, viewers });
}

function disconnectWhere(namespace, matches) {
    for (const socket of [...(namespace?.sockets?.values() || [])]) if (matches(socket)) socket.disconnect(true);
}

export function disconnectUser(userId) {
    for (const name of ['/game', '/lobby', '/chat']) disconnectWhere(ioRef?.of(name), socket => socket.userId === userId);
}

export function disconnectBot(botId) {
    disconnectWhere(botNamespace, socket => socket.botId === botId);
}

// Both bots of a match share `bot_<match>`; each seat also has its own room
export function emitBotSeat(matchId, team, event, payload) {
    botNamespace?.to(`bot_${matchId}_${team}`).emit(event, payload);
}

export function emitBotRoom(matchId, event, payload) {
    botNamespace?.to(`bot_${matchId}`).emit(event, payload);
}

export function isBotSeatConnected(matchId, team) {
    return (botNamespace?.adapter?.rooms?.get(`bot_${matchId}_${team}`)?.size || 0) > 0;
}
