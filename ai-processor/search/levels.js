// The House AI in bot matches. The browser of whoever started the match runs it.
//
// The same board and level must give the same move on every computer, because
// tools/check-ai-match.js plays logged matches again to see if someone changed the
// moves. So a turn is limited by the number of boards searched, never by time, and
// the engine remembers nothing from earlier turns.

import { SearchState } from './search-state.js';
import { Minimax } from './minimax.js';
import { moveToPlan } from './index.js';

// Saved with every match. Raise it whenever a change makes the AI play differently
// (tools/test-ai-levels.js notices), or old matches will look tampered with.
export const AI_VERSION = 1;

export const LEVELS = {
    easy: { maxDepth: 2 },
    medium: { maxNodes: 150000 },
    hard: { maxNodes: 500000 },
    expert: { maxNodes: 750000, expert: true }
};

const engines = {};

// What the House AI does with one unit: { unitId, dest, action }, or null
export function planTurn(snapshot, level, limits = {}) {
    const { expert = false, ...levelLimits } = LEVELS[level];
    const engine = engines[expert] ||= new Minimax({ ttBits: 19, expert });
    engine.clear();
    const state = new SearchState(snapshot);
    const { move } = engine.search(state, { timeMs: Infinity, ...levelLimits, ...limits });
    return moveToPlan(state, move);
}

// A plan as the actions that are sent and logged, one by one. A move with nothing
// left to do ends the turn by itself, so the last end_turn may not be needed.
export function planSteps(plan) {
    if (!plan) return [{ action: 'end_turn' }];
    const { unitId, dest, action } = plan;
    const steps = [];
    if (dest) steps.push({ action: 'move', unitId, row: dest.row, col: dest.col });
    if (action) steps.push({ action: action.type, unitId, ...(action.targetId ? { targetId: action.targetId } : {}) });
    else steps.push({ action: 'end_turn', unitId });
    return steps;
}
