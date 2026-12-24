import gameManager from './gameRuntime.js';
import matchService from './matchService.js';
import {
    broadcastGameAction,
    broadcastGameEnded,
    emitBotRoom
} from './gameBroadcast.js';
import { publicWinner } from '../core-logic/public-state.js';
import { maybeRunHouseAi, setHouseAiPublisher } from './houseAi.js';
import { armTurnClock, clearTurnClock } from './turnClock.js';

function botPayload(matchId, game, extra = {}) {
    const match = matchService.getMatch(matchId);
    const botTeam = match?.botTeam || null;
    return {
        matchId,
        seq: game.seq,
        publicState: game.getPublicState(botTeam),
        yourTurn: game.status === 'active' && game.gameLogic.currentTurnTeamId === botTeam,
        ...extra
    };
}

export function publishMatchUpdate(matchId, playerId, action, actionData, result) {
    const game = gameManager.getGame(matchId);
    if (!game) return;

    const payload = {
        matchId,
        action,
        actionData,
        playerId,
        result: result.result,
        gameState: result.gameState,
        gameEnded: result.gameEnded,
        actionDetails: result.actionDetails
    };
    broadcastGameAction(matchId, payload);

    const statePayload = botPayload(matchId, game, {
        action,
        actionData,
        playerId,
        gameEnded: !!result.gameEnded
    });
    emitBotRoom(matchId, 'bot:state', statePayload);
    if (statePayload.yourTurn) emitBotRoom(matchId, 'bot:your_turn', statePayload);

    if (result.gameEnded) {
        const ended = {
            matchId,
            winner: game.winner,
            gameState: result.gameState,
            publicState: game.getPublicState()
        };
        broadcastGameEnded(matchId, ended);
        emitBotRoom(matchId, 'bot:ended', { ...ended, winner: publicWinner(game.winner) });
        clearTurnClock(matchId);
        return;
    }

    armTurnClock(matchId, (timeoutResult) => {
        publishMatchUpdate(matchId, 'timeout', 'end_turn', {}, timeoutResult);
        maybeRunHouseAi(matchId);
    });
    maybeRunHouseAi(matchId);
}

export function markBotJoined(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game) return;
    game.botJoined = true;
    const match = matchService.getMatch(matchId);
    const botTeam = match?.botTeam || null;
    const payload = botPayload(matchId, game);
    emitBotRoom(matchId, 'bot:state', payload);
    if (payload.yourTurn) emitBotRoom(matchId, 'bot:your_turn', payload);

    armTurnClock(matchId, (timeoutResult) => {
        publishMatchUpdate(matchId, 'timeout', 'end_turn', {}, timeoutResult);
        maybeRunHouseAi(matchId);
    });
    maybeRunHouseAi(matchId);
}

export function startBotMatchLoop(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game) return;
    game.botJoined = false;
}

setHouseAiPublisher(publishMatchUpdate);
