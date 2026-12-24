// Bots waiting to be challenged, and matches between two of them.
//
// A bot that sends `bot:ready` stays online and is sent `bot:match` for every
// match it is put in. Being online is the consent: the owner does not have to
// accept each challenge.

import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { createVersusMatch, seatOf } from './botMatchService.js';
import { broadcastGameEvent, emitBotRoom } from './gameBroadcast.js';
import { findBot } from './botStore.js';

const JOIN_MS = Number(process.env.BOT_JOIN_MS) || 15000;

const ready = new Map(); // botId -> socket
const playing = new Map(); // botId -> matchId of its last match against another bot

function fail(code, message) {
    throw Object.assign(new Error(message), { code });
}

function currentMatch(botId) {
    const matchId = playing.get(botId);
    if (matchId && gameManager.getGame(matchId)?.status === 'active') return matchId;
    playing.delete(botId);
    return null;
}

function invite(botId, matchId) {
    const seat = seatOf(gameManager.getGame(matchId), botId);
    const opponent = matchService.store.getMatchPlayers(matchId).find(player => player.userId !== botId);
    ready.get(botId)?.emit('bot:match', { matchId, seat, opponent: opponent.username });
}

function dismiss(socket, error) {
    socket.emit('bot:error', { error });
    socket.disconnect(true);
}

export function setReady(socket) {
    const previous = ready.get(socket.botId);
    ready.set(socket.botId, socket);
    // Two programs with one token would both answer every turn
    if (previous && previous !== socket) dismiss(previous, 'This bot connected from somewhere else');
    socket.emit('bot:waiting');
    const matchId = currentMatch(socket.botId);
    if (matchId) invite(socket.botId, matchId); // back after losing the connection
}

export function dropReady(socket) {
    if (ready.get(socket.botId) === socket) ready.delete(socket.botId);
}

// After its token changed or the bot was deleted
export function kickBot(botId) {
    if (ready.has(botId)) dismiss(ready.get(botId), 'Invalid bot token');
}

// Fresh from the database: names, armies and ratings change while a bot is online
export function listOnline() {
    return [...ready.keys()]
        .map(findBot)
        .filter(Boolean)
        .map(bot => ({ bot, matchId: currentMatch(bot.id) }));
}

export function challenge(bot, opponentId) {
    const opponent = findBot(opponentId);
    if (!opponent || !ready.has(opponent.id)) fail('opponent_offline', 'That bot is not online');
    if (opponent.id === bot.id) fail('same_bot', 'A bot cannot play itself');
    if (!ready.has(bot.id)) fail('bot_offline', 'Your bot is not online');
    if (currentMatch(bot.id)) fail('bot_busy', 'Your bot is in a match');
    if (currentMatch(opponent.id)) fail('opponent_busy', 'That bot is in a match');

    const [blue, red] = Math.random() < 0.5 ? [bot, opponent] : [opponent, bot];
    const matchId = createVersusMatch(blue, red);
    for (const { id } of [blue, red]) {
        playing.set(id, matchId);
        invite(id, matchId);
    }
    setTimeout(() => cancelIfNotStarted(matchId), JOIN_MS).unref();
    return matchId;
}

// A bot that is online but never joins costs nobody a match
function cancelIfNotStarted(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.starting || game.status !== 'active') return;
    matchService.store.updateMatch(matchId, { status: 'finished', gameOver: true });
    gameManager.removeGame(matchId);
    emitBotRoom(matchId, 'bot:cancelled', { matchId });
    broadcastGameEvent(matchId, 'game:cancelled', { matchId });
}
