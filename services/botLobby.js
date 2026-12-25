// Bots waiting online, and the matches they are put in.
//
// A bot that sends `bot:ready` stays online and is sent `bot:match` for every
// match its owner starts: against House AI, or in a room (botRooms.js).

import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import { createBotMatch, createVersusMatch, seatOf } from './botMatchService.js';
import { broadcastGameEvent, emitBotRoom } from './gameBroadcast.js';

const JOIN_MS = Number(process.env.BOT_JOIN_MS) || 15000;

const ready = new Map(); // botId -> socket
const playing = new Map(); // botId -> matchId of the last match it was sent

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

export const isOnline = botId => ready.has(botId);

// The match a waiting bot is playing right now, or null
export const matchOf = currentMatch;

function seatOnline(matchId, botIds) {
    for (const id of botIds) {
        playing.set(id, matchId);
        invite(id, matchId);
    }
    setTimeout(() => cancelIfNotStarted(matchId), JOIN_MS).unref();
    return matchId;
}

// Both bots must be online and free. The sides are drawn at random.
export function startVersus(bot, opponent) {
    const [blue, red] = Math.random() < 0.5 ? [bot, opponent] : [opponent, bot];
    return seatOnline(createVersusMatch(blue, red), [blue.id, red.id]);
}

// A match against House AI, sent to a bot that is waiting online
export function startHouse(bot, options) {
    if (!ready.has(bot.id)) fail('bot_offline', 'Your bot is not online');
    if (currentMatch(bot.id)) fail('bot_busy', 'Your bot is in a match');
    const created = createBotMatch(bot, options);
    seatOnline(created.matchId, [bot.id]);
    return created;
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
