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

export function emitBotRoom(matchId, event, payload) {
    botNamespace?.to(`bot_${matchId}`).emit(event, payload);
}
