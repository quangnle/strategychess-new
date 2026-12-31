import gameManager from './gameRuntime.js';
import { broadcastGameAction, broadcastGameEnded, emitBotRoom, emitBotSeat } from './gameBroadcast.js';
import { closeMatchChat } from './matchChat.js';
import { botSeats } from './botMatchService.js';
import { publicWinner } from '../core-logic/public-state.js';
import { askAi, setAiClockListener, setAiPublisher } from './aiSeat.js';
import { armTurnClock, clearTurnClock, getTurnClockMs } from './turnClock.js';
import { broadcastMatchClock } from './matchClock.js';
import { logVersusTimeout } from './botIncidents.js';
import { armPvpClock, clearPvpClock, peekPvpClock } from './pvpClock.js';
import { humanTeam, isPractice } from './botMatchService.js';
import { canUndoPractice, skipHumanTimeout } from './practiceMatch.js';

// Fast bots finish within a second. This gives the watch page time to open first.
const VERSUS_DELAY_MS = 3000;
// Times a bot is asked again for one turn after a wrong action. A bot without
// randomness would repeat the same mistake forever.
const MAX_RETRIES = 3;

function seatPayload(matchId, game, team, extra = {}) {
    return {
        matchId,
        seq: game.seq,
        publicState: game.getPublicState(team),
        yourTurn: game.status === 'active' && game.gameLogic.currentTurnTeamId === team,
        ...extra
    };
}

// Every seat gets the board; the one to move is also asked for an action
function tellSeats(matchId, game, extra) {
    for (const { team } of botSeats(game)) {
        const payload = seatPayload(matchId, game, team, extra);
        emitBotSeat(matchId, team, 'bot:state', payload);
        if (payload.yourTurn) emitBotSeat(matchId, team, 'bot:your_turn', payload);
    }
}

function runNextTurn(matchId) {
    armTurnClock(matchId, (timeoutResult, clock) => {
        const { timeout, action } = timeoutResult;
        logVersusTimeout(matchId, timeoutResult, clock);
        if (timeout) {
            const { team, count, limit } = timeout;
            const outcome = count >= limit ? 'the match is lost' : 'one unit was skipped';
            emitBotSeat(matchId, team, 'bot:action_error', {
                matchId,
                code: 'timeout',
                error: `No valid action within ${getTurnClockMs() / 1000} seconds: ${outcome} (${count} of ${limit} in a row)`,
                seq: gameManager.getGame(matchId)?.seq,
                retry: false
            });
        }
        publishMatchUpdate(matchId, 'timeout', action, {}, timeoutResult);
    });
    askAi(matchId);
    syncPracticeClock(matchId);
    broadcastMatchClock(matchId);
}

// The person in a practice match gets the same 30 seconds as a PvP turn
function syncPracticeClock(matchId, restart = false) {
    const game = gameManager.getGame(matchId);
    if (!isPractice(game)) return;
    if (game.status !== 'active' || game.gameLogic.currentTurnTeamId !== humanTeam(game)) {
        clearPvpClock(matchId);
        return;
    }
    if (restart || !peekPvpClock(matchId)) {
        armPvpClock(matchId, id => {
            const skipped = skipHumanTimeout(id);
            if (!skipped.success) {
                syncPracticeClock(id, true);
                broadcastMatchClock(id);
                return;
            }
            publishMatchUpdate(id, skipped.playerId, 'end_turn', skipped.actionData, skipped);
        });
    }
}

export function publishMatchUpdate(matchId, playerId, action, actionData, result) {
    const game = gameManager.getGame(matchId);
    if (!game) return;

    broadcastGameAction(matchId, {
        matchId,
        action,
        actionData,
        playerId,
        result: result.result,
        gameState: result.gameState,
        gameEnded: result.gameEnded,
        actionDetails: result.actionDetails,
        canUndo: canUndoPractice(game)
    });
    tellSeats(matchId, game, { action, actionData, playerId, gameEnded: !!result.gameEnded });

    if (result.gameEnded) {
        const ended = {
            matchId,
            winner: game.winner,
            gameState: result.gameState,
            publicState: game.getPublicState()
        };
        broadcastGameEnded(matchId, ended);
        closeMatchChat(matchId);
        emitBotRoom(matchId, 'bot:ended', { ...ended, winner: publicWinner(game.winner) });
        clearTurnClock(matchId);
        clearPvpClock(matchId);
        askAi(matchId); // nothing to ask any more, so its clock stops
        broadcastMatchClock(matchId);
        return;
    }
    runNextTurn(matchId);
}

// Tells a bot why its action was refused and, when it can still correct it, asks
// again. The turn clock keeps running, so retrying buys no extra time.
export function rejectAction(socket, matchId, { code, error, retry }) {
    const game = gameManager.getGame(matchId);
    let again = false;
    if (game && retry) {
        if (game.retries.seq !== game.seq) game.retries = { seq: game.seq, count: 0 };
        again = game.retries.count < MAX_RETRIES;
        if (again) game.retries.count += 1;
    }
    socket.emit('bot:action_error', { matchId, code, error, seq: game?.seq, retry: again });
    if (again) socket.emit('bot:your_turn', seatPayload(matchId, game, socket.currentSeat));
}

// Starts the match once every bot has taken its seat
export function markBotJoined(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game) return;
    game.botJoined = true;
    tellSeats(matchId, game);
    runNextTurn(matchId);
}

// A bot took its seat. When it is a return to a running match, only that bot
// hears about it: repeating the turn to its opponent would make it act twice.
export function seatBot(socket, matchId, team) {
    const game = gameManager.getGame(matchId);
    game.seated.add(team);
    if (!game.botJoined) {
        const seats = botSeats(game);
        if (game.starting || !seats.every(seat => game.seated.has(seat.team))) return;
        game.starting = true;
        if (seats.length === 1) markBotJoined(matchId);
        else setTimeout(() => markBotJoined(matchId), VERSUS_DELAY_MS);
        return;
    }
    const payload = seatPayload(matchId, game, team);
    socket.emit('bot:state', payload);
    if (payload.yourTurn) socket.emit('bot:your_turn', payload);
}

// After a rewind the bot must see the new seq, and whoever is to move is asked again
export function afterPracticeUndo(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active') return;
    tellSeats(matchId, game);
    runNextTurn(matchId);
}

setAiPublisher(publishMatchUpdate);
setAiClockListener(broadcastMatchClock);
