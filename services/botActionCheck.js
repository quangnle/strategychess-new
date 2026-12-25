// Says exactly what is wrong with a bot's action, before the game sees it.

import { listLegalActions } from '../core-logic/public-state.js';

const NEEDS_TARGET = new Set(['attack', 'heal', 'sacrifice']);
const ACTIONS = ['move', 'attack', 'heal', 'sacrifice', 'suicide', 'end_turn'];

const problem = (code, error) => ({ code, error });

// Returns null when the action can be played, else { code, error }
export function checkBotAction(game, team, { action, unitId, targetId, row, col }) {
    if (action === undefined) return problem('missing_field', `Send action: one of ${ACTIONS.join(', ')}`);
    if (!ACTIONS.includes(action)) {
        return problem('unknown_action', `Unknown action: ${JSON.stringify(action)}. Use one of: ${ACTIONS.join(', ')}`);
    }
    if (!unitId) {
        // Ending the turn without naming a unit skips the next one
        return action === 'end_turn' ? null : problem('missing_field', `"${action}" needs unitId`);
    }
    if (NEEDS_TARGET.has(action) && !targetId) return problem('missing_field', `"${action}" needs targetId`);
    if (action === 'move' && !(Number.isInteger(row) && Number.isInteger(col))) {
        return problem('missing_field', '"move" needs row and col as whole numbers');
    }

    const { gameLogic } = game;
    const unit = game.findUnitById(unitId);
    if (!unit) return problem('unit_not_found', `No unit has the id ${JSON.stringify(unitId)}`);
    if (unit.teamId !== team) return problem('not_your_unit', `${unitId} belongs to your opponent`);
    if (unit.hp <= 0) return problem('unit_dead', `${unitId} is dead`);
    if (gameLogic.hasEndedTurn(unit)) return problem('unit_ended', `${unitId} has already acted this round`);
    const current = gameLogic.currentTurnUnit;
    if (current && current.id !== unitId) {
        return problem('wrong_unit', `${current.id} has moved and must act or end its turn first`);
    }

    const legal = listLegalActions(gameLogic).some(option =>
        option.action === action && option.unitId === unitId &&
        (!NEEDS_TARGET.has(action) || option.targetId === targetId) &&
        (action !== 'move' || (option.row === row && option.col === col)));
    if (legal) return null;
    const detail = action === 'move' ? ` to row ${row}, col ${col}` : NEEDS_TARGET.has(action) ? ` ${targetId}` : '';
    return problem('illegal_action', `${unitId} cannot ${action}${detail} now. Pick one of legalActions`);
}
