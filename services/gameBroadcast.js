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

// People on the watch page. Bots connect to another namespace, so they do not count.
export function viewerCount(matchId) {
    return gameNamespace?.adapter?.rooms?.get(`game_${matchId}`)?.size || 0;
}

export function broadcastViewers(matchId) {
    broadcastGameEvent(matchId, 'game:viewers', { matchId, count: viewerCount(matchId) });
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
