// The think clock people can see: a bot has a few seconds per action, the House AI
// has longer, and a match with no clock running sends nothing.
import { peekTurnClock, getTurnClockMs } from './turnClock.js';
import { peekAiClock } from './aiSeat.js';
import { peekPvpClock, getPvpTurnMs } from './pvpClock.js';
import { broadcastGameEvent } from './gameBroadcast.js';

export function readMatchClock(matchId) {
    const now = Date.now();
    const bot = peekTurnClock(matchId);
    if (bot?.deadline) {
        return { deadline: bot.deadline, allowedMs: getTurnClockMs(), serverNow: now, kind: 'bot' };
    }
    const ai = peekAiClock(matchId);
    if (ai) return { ...ai, serverNow: now };
    const pvp = peekPvpClock(matchId);
    if (pvp?.deadline) {
        return { deadline: pvp.deadline, allowedMs: getPvpTurnMs(), serverNow: now, kind: 'pvp' };
    }
    return null;
}

export function broadcastMatchClock(matchId) {
    broadcastGameEvent(matchId, 'game:clock', { matchId, clock: readMatchClock(matchId) });
}
