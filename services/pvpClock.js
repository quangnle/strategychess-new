// Human matches: each action has a think limit. Running out skips one unit,
// the same way a bot timeout does. The clock does not restart after a refused action.
import gameManager from './gameRuntime.js';

const TURN_MS = Number(process.env.PVP_TURN_MS) || 30000;
const timers = new Map();

export function clearPvpClock(matchId) {
    const current = timers.get(matchId);
    if (!current) return;
    clearTimeout(current.timer);
    timers.delete(matchId);
}

export function armPvpClock(matchId, onTimeout) {
    clearPvpClock(matchId);
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active') return;
    // Bot matches have their own clock, except when a person is the one to move
    if (game.kind === 'bot') {
        const team = game.gameLogic.currentTurnTeamId;
        if (game.controllers?.[team]?.type !== 'human') return;
    }

    const seq = game.seq;
    const armedAt = Date.now();
    const timer = setTimeout(() => {
        timers.delete(matchId);
        const latest = gameManager.getGame(matchId);
        if (!latest || latest.status !== 'active' || latest.seq !== seq) return;
        onTimeout(matchId);
    }, TURN_MS);
    timers.set(matchId, { timer, seq, armedAt, deadline: armedAt + TURN_MS });
}

export function peekPvpClock(matchId) {
    return timers.get(matchId) || null;
}

export function getPvpTurnMs() {
    return TURN_MS;
}

export function clearAllPvpClocks() {
    for (const matchId of [...timers.keys()]) clearPvpClock(matchId);
}

// Same unit end_turn would skip when nobody chose one
export function unitSkippedByTimeout(game) {
    const logic = game.gameLogic;
    if (logic.currentTurnUnit) return logic.currentTurnUnit;
    const team = logic.matchInfo?.team1?.teamId === logic.currentTurnTeamId
        ? logic.matchInfo.team1
        : logic.matchInfo?.team2;
    return team?.units?.find(unit =>
        unit.hp > 0 && unit.name !== 'Base' && !logic.hasEndedTurn(unit)
    ) || null;
}
