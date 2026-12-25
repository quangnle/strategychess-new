// The House AI's seat in a bot match.
//
// The server does not search for moves. The browser that started the match does, on
// its watch page, and proves itself with the match's key. The server asks it for
// each unit, checks the answer against the rules and plays it. If nobody answers in
// time the match is cancelled, with no result.

import crypto from 'crypto';
import gameManager from './gameRuntime.js';
import { cancelMatch, HOUSE_AI_ID, houseTeam } from './botMatchService.js';
import { checkBotAction } from './botActionCheck.js';
import { broadcastGameEvent } from './gameBroadcast.js';
import { snapshotFromGameLogic } from '../ai-processor/search/search-state.js';
import { planSteps } from '../ai-processor/search/levels.js';

const AWAY_MS = Number(process.env.AI_AWAY_MS) || 60000; // no page is open
const THINK_MS = Number(process.env.AI_THINK_MS) || 180000; // a page is open but slow

const seats = new Map(); // matchId -> { pages: [socket], timer, playing }
let publishMatchUpdate = () => {};

export function setAiPublisher(fn) {
    publishMatchUpdate = fn;
}

function seatOfMatch(matchId) {
    if (!seats.has(matchId)) seats.set(matchId, { pages: [], timer: null, playing: false });
    return seats.get(matchId);
}

function sameKey(a, b) {
    const [x, y] = [a, b].map(key => crypto.createHash('sha256').update(String(key)).digest());
    return crypto.timingSafeEqual(x, y);
}

function isAiTurn(game) {
    return game?.status === 'active' && game.botJoined && !!houseTeam(game) && game.gameLogic.currentTurnTeamId === houseTeam(game);
}

// Asks the first open page for a move, when it is the AI's turn
export function askAi(matchId) {
    const seat = seats.get(matchId);
    if (seat?.playing) return;
    clearTimeout(seat?.timer);
    const game = gameManager.getGame(matchId);
    if (game?.status !== 'active') {
        seats.delete(matchId);
        return;
    }
    if (!isAiTurn(game)) return;

    const { pages } = seatOfMatch(matchId);
    broadcastGameEvent(matchId, 'ai:status', { matchId, away: !pages.length });
    pages[0]?.emit('ai:your_turn', {
        matchId, seq: game.seq, level: game.houseLevel, snapshot: snapshotFromGameLogic(game.gameLogic)
    });
    seatOfMatch(matchId).timer = setTimeout(() => {
        seats.delete(matchId);
        cancelMatch(matchId, 'ai_away');
    }, pages.length ? THINK_MS : AWAY_MS);
}

// For someone who starts watching while the match is waiting for a page
export function sendAiStatus(socket, matchId) {
    if (isAiTurn(gameManager.getGame(matchId))) socket.emit('ai:status', { matchId, away: !seats.get(matchId)?.pages.length });
}

// A page offers to run the AI. More pages than one wait in line.
export function offerAi(socket, { matchId, key } = {}) {
    const game = gameManager.getGame(matchId);
    if (game?.status !== 'active' || !game.aiKey || !sameKey(key, game.aiKey)) return;
    leaveAi(socket);
    const { pages } = seatOfMatch(matchId);
    pages.push(socket);
    socket.aiMatchId = matchId;
    if (pages.length === 1) askAi(matchId);
}

export function leaveAi(socket) {
    const matchId = socket.aiMatchId;
    const seat = seats.get(matchId);
    socket.aiMatchId = null;
    if (!seat) return;
    const wasFirst = seat.pages[0] === socket;
    seat.pages = seat.pages.filter(page => page !== socket);
    if (wasFirst) askAi(matchId);
}

export function playAiMove(socket, { matchId, seq, plan } = {}) {
    const seat = seats.get(matchId);
    const game = gameManager.getGame(matchId);
    // A late answer to a turn that is over, or from a page that is not in charge
    if (!seat || seat.pages[0] !== socket || !isAiTurn(game) || game.seq !== seq) return;

    seat.playing = true;
    let legal = true;
    try {
        for (const [i, step] of planSteps(plan).entries()) {
            // The move before it already ended the turn
            if (i > 0 && !(game.status === 'active' && game.gameLogic.currentTurnUnit?.id === step.unitId)) break;
            legal = !checkBotAction(game, houseTeam(game), step) && play(matchId, step);
            if (!legal) break;
        }
    } catch {
        legal = false; // not shaped like a plan
    } finally {
        seat.playing = false;
    }
    if (legal) {
        askAi(matchId); // the AI may move several units in a row
        return;
    }
    clearTimeout(seat.timer);
    seats.delete(matchId);
    cancelMatch(matchId, 'ai_illegal');
}

function play(matchId, { action, unitId, targetId, row, col }) {
    const data = {
        ...(unitId ? { unit: { id: unitId } } : {}),
        ...(targetId ? { target: { id: targetId } } : {}),
        ...(action === 'move' ? { row, col } : {})
    };
    const name = action === 'move' ? 'move_unit' : action;
    const result = gameManager.processAction(matchId, HOUSE_AI_ID, name, data);
    if (result.success) publishMatchUpdate(matchId, HOUSE_AI_ID, name, data, result);
    return result.success;
}
