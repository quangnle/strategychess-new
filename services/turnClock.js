import gameManager from './gameRuntime.js';
import { applyTimeoutEndTurn, controllerForTeam } from './botMatchService.js';
import { isHouseAiThinking } from './houseAi.js';

const TURN_MS = Number(process.env.BOT_TURN_MS) || 15000;
const timers = new Map();

export function clearTurnClock(matchId) {
    const current = timers.get(matchId);
    if (!current) return;
    clearTimeout(current.timer);
    timers.delete(matchId);
}

export function armTurnClock(matchId, onTimeout) {
    clearTurnClock(matchId);
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active' || game.kind !== 'bot' || !game.botJoined) return;

    const teamId = game.gameLogic.currentTurnTeamId;
    const controller = controllerForTeam(game, teamId);
    if (!controller) return;

    const seq = game.seq;
    const timer = setTimeout(() => {
        timers.delete(matchId);
        const latest = gameManager.getGame(matchId);
        if (!latest || latest.status !== 'active' || latest.seq !== seq) return;
        if (isHouseAiThinking(matchId)) {
            armTurnClock(matchId, onTimeout);
            return;
        }
        const result = applyTimeoutEndTurn(matchId);
        if (result.success && onTimeout) onTimeout(result);
    }, TURN_MS);

    timers.set(matchId, { timer, seq, deadline: Date.now() + TURN_MS });
}

export function getTurnClockMs() {
    return TURN_MS;
}

export function clearAllTurnClocks() {
    for (const matchId of [...timers.keys()]) clearTurnClock(matchId);
}
