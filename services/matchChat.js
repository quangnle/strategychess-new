// Chat of one match, on the /game namespace. Only the players and the people
// watching that match see it, and it is thrown away when the match ends.

import matchService from './matchService.js';
import gameManager from './gameRuntime.js';
import { newGuest } from './sessions.js';
import { isPractice, practiceOwner } from './botMatchService.js';

// Looked up when needed: gameBroadcast and gameManager lead back to this file
const namespace = async () => (await import('./gameBroadcast.js')).getGameNamespace();

const MAX_MESSAGES = 100;
const chats = new Map(); // matchId -> messages
const room = matchId => `chat_${matchId}`;

function isOver(matchId) {
    const game = gameManager.getGame(matchId);
    return !game || game.status !== 'active';
}

// Players of the match, and anyone watching a bot match (House AI replays are private, but watching them is open)
function mayChat(socket, matchId) {
    const match = matchService.getMatch(matchId);
    if (!match || match.status !== 'in_game' || isOver(matchId)) return false;
    if (match.kind === 'bot') {
        const game = gameManager.getGame(matchId);
        if (isPractice(game)) return practiceOwner(game) === socket.userId;
        return true;
    }
    return matchService.store.getMatchPlayers(matchId).some(player => player.userId === socket.userId);
}

export function joinMatchChat(socket, { matchId } = {}) {
    if (typeof matchId !== 'string' || !mayChat(socket, matchId)) {
        socket.emit('match_chat:closed', { matchId });
        return;
    }
    if (!socket.userId) {
        // No session cookie: chat under a throwaway guest
        const guest = newGuest();
        socket.userId = guest.userId;
        socket.username = guest.username;
    }
    if (socket.chatMatchId && socket.chatMatchId !== matchId) socket.leave(room(socket.chatMatchId));
    socket.chatMatchId = matchId;
    socket.join(room(matchId));
    socket.emit('match_chat:history', { matchId, userId: socket.userId, messages: chats.get(matchId) || [] });
}

export function sendMatchChat(socket, { matchId, message } = {}) {
    if (!socket.chatMatchId || socket.chatMatchId !== matchId || !mayChat(socket, matchId)) {
        socket.emit('match_chat:closed', { matchId });
        return;
    }
    if (typeof message !== 'string' || !message.trim()) return;
    if (message.length > 500) {
        socket.emit('error', { message: 'Message too long (max 500 characters)' });
        return;
    }
    const entry = { userId: socket.userId, username: socket.username, message: message.trim(), timestamp: new Date().toISOString() };
    const list = chats.get(matchId) || [];
    list.push(entry);
    if (list.length > MAX_MESSAGES) list.shift();
    chats.set(matchId, list);
    namespace().then(ns => ns?.to(room(matchId)).emit('match_chat:message', { matchId, ...entry }));
}

// Called whenever a match may have ended. Does nothing while it is still being played.
export function closeMatchChat(matchId) {
    if (!isOver(matchId)) return;
    chats.delete(matchId);
    namespace().then(ns => {
        ns?.to(room(matchId)).emit('match_chat:closed', { matchId });
        ns?.in(room(matchId)).socketsLeave(room(matchId));
    });
}
