// A person playing their own bot. The match stays private, unrated, and the
// person can rewind to the start of their last unit's turn.

import MatchInfo from '../core-logic/match-info.js';
import GameLogic from '../core-logic/game-logic.js';
import { applyLoggedAction } from '../core-logic/replay-actions.js';
import gameManager from './gameRuntime.js';
import { humanTeam, isPractice, practiceOwner } from './botMatchService.js';
import { clearTurnClock } from './turnClock.js';
import { clearPvpClock, unitSkippedByTimeout } from './pvpClock.js';

function side(teamId, data) {
    return { teamId, teamName: teamId === 'blue' ? 'Blue Team' : 'Red Team', hero: data.hero, units: [...data.units] };
}

function logicAfter(game, actions) {
    const logic = new GameLogic(MatchInfo.createNewMatch(
        game.matchId, game.matchName,
        side('blue', game.replay.teams.blue),
        side('red', game.replay.teams.red)
    ));
    logic.startMatch();
    for (const entry of actions) {
        const applied = applyLoggedAction(logic, entry);
        if (!applied.ok) throw new Error(applied.error || 'Could not rebuild the match');
    }
    return logic;
}

// Action counts at the start of each of the person's unit turns
function humanTurnStarts(game) {
    const human = humanTeam(game);
    const actions = game.replay?.actions || [];
    const marks = [];
    const logic = logicAfter(game, []);
    if (logic.currentTurnTeamId === human) marks.push(0);
    for (let i = 0; i < actions.length; i++) {
        applyLoggedAction(logic, actions[i]);
        if (logic.isGameEnd() === 0 && !logic.currentTurnUnit && logic.currentTurnTeamId === human) {
            marks.push(i + 1);
        }
    }
    return marks;
}

export function canUndoPractice(game) {
    if (!isPractice(game) || game.status !== 'active' || !game.botJoined) return false;
    return practiceUndoKeep(game) !== null;
}

// How many actions to keep. Null when there is nothing of the person's to take back.
export function practiceUndoKeep(game) {
    const marks = humanTurnStarts(game);
    if (!marks.length) return null;
    const last = marks[marks.length - 1];
    const count = game.replay.actions.length;
    if (count === last) return marks.length > 1 ? marks[marks.length - 2] : null;
    return last;
}

export function undoPractice(matchId, userId) {
    const game = gameManager.getGame(matchId);
    if (!game || !isPractice(game)) return { success: false, error: 'This match cannot be undone' };
    if (practiceOwner(game) !== userId) return { success: false, error: 'Only the player can undo' };
    if (game.status !== 'active' || !game.botJoined) return { success: false, error: 'The match is not running' };
    const keep = practiceUndoKeep(game);
    if (keep === null) return { success: false, error: 'Nothing to undo' };
    clearTurnClock(matchId);
    clearPvpClock(matchId);
    const gameState = game.rewindTo(keep);
    return { success: true, gameState, canUndo: canUndoPractice(game) };
}

export function skipHumanTimeout(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active' || !isPractice(game)) return { success: false };
    const team = game.gameLogic.currentTurnTeamId;
    if (game.controllers?.[team]?.type !== 'human') return { success: false };
    const playerId = practiceOwner(game);
    const unit = unitSkippedByTimeout(game);
    const actionData = unit ? { unit: { id: unit.id }, cause: 'timeout' } : { cause: 'timeout' };
    const result = gameManager.processAction(matchId, playerId, 'end_turn', actionData);
    return { ...result, playerId, actionData };
}
