// Plays the House AI's turns of a logged match again, to see if its moves were changed.
//
//   node tools/check-ai-match.js <match id, or path of a replay file>
//
// Exit code: 0 every turn matches, 1 some do not, 2 the match cannot be checked.

import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { isMainThread, parentPort, Worker, workerData } from 'worker_threads';
import MatchInfo from '../core-logic/match-info.js';
import GameLogic from '../core-logic/game-logic.js';
import { RULES_VERSION } from '../core-logic/definitions.js';
import { applyLoggedAction } from '../core-logic/replay-actions.js';
import { snapshotFromGameLogic } from '../ai-processor/search/search-state.js';
import { AI_VERSION, LEVELS, planSteps, planTurn } from '../ai-processor/search/levels.js';
import { getReplay } from '../services/replayStore.js';

const thisFile = fileURLToPath(import.meta.url);

// Every turn of the AI: the board before it and the actions that were logged
export function aiTurns({ matchId, teams, actions, ai }) {
    const side = teamId => ({ teamId, teamName: teamId, ...teams[teamId] });
    const game = new GameLogic(MatchInfo.createNewMatch(matchId, 'check', side('blue'), side('red')));
    game.startMatch();
    const turns = [];
    let turn = null;
    for (const [i, action] of actions.entries()) {
        if (!turn && game.currentTurnTeamId === ai.team) {
            turn = { at: i + 1, round: game.roundNo, snapshot: snapshotFromGameLogic(game), logged: [] };
            turns.push(turn);
        }
        turn?.logged.push(action);
        if (!applyLoggedAction(game, action).ok) throw new Error(`Action ${i + 1} of the log is not legal`);
        if (!game.currentTurnUnit) turn = null;
    }
    // A match cancelled between a move and its attack leaves half a turn
    if (turn) turns.pop();
    return turns;
}

const text = steps => steps.map(({ action, unitId, targetId, row, col }) =>
    [action, unitId, targetId, row === undefined ? null : `(${row},${col})`].filter(Boolean).join(' ')).join(', ');

// Null when the log agrees with the AI, else { logged, expected }
export function compareTurn({ snapshot, logged }, level) {
    const expected = planSteps(planTurn(snapshot, level));
    // A move that leaves nothing to do ends the turn with no end_turn in the log
    const full = expected.length === logged.length + 1 && expected.at(-1).action === 'end_turn' ? expected.slice(0, -1) : expected;
    return text(full) === text(logged) ? null : { logged: text(logged), expected: text(expected) };
}

export function whyNotCheckable(replay) {
    if (!replay) return 'No such replay';
    if (!replay.ai) return 'This match was not played against the House AI, or is older than this check';
    if (!Object.hasOwn(LEVELS, replay.ai.level)) return `Unknown level: ${replay.ai.level}`;
    if (replay.ai.version !== AI_VERSION) return `Played by AI version ${replay.ai.version}, this code is version ${AI_VERSION}. Check it with the code of that version`;
    if (replay.rulesVersion !== RULES_VERSION) return `Played with rules version ${replay.rulesVersion}, this code has version ${RULES_VERSION}`;
    return null;
}

async function main() {
    const arg = process.argv[2];
    if (!arg) {
        console.error('Usage: node tools/check-ai-match.js <match id or replay file>');
        return 2;
    }
    const replay = arg.endsWith('.json') ? JSON.parse(fs.readFileSync(arg, 'utf8')) : getReplay(arg);
    const reason = whyNotCheckable(replay);
    if (reason) {
        console.error(reason);
        return 2;
    }

    const turns = aiTurns(replay);
    const results = [];
    let next = 0;
    // Turns do not depend on each other, so each CPU core but one takes the next
    const threads = Math.min(turns.length, Math.max(1, os.availableParallelism() - 1));
    await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
        const worker = new Worker(thisFile, { workerData: { level: replay.ai.level } });
        const give = () => {
            if (next < turns.length) worker.postMessage(next++);
            else worker.terminate().then(resolve);
        };
        worker.on('message', (message) => {
            if (message === 'ready') return give();
            results[message.index] = message.difference;
            if (process.stderr.isTTY) process.stderr.write(`\r${Object.keys(results).length}/${turns.length}`);
            give();
        });
        worker.on('error', reject);
        worker.postMessage({ turns });
    })));
    if (process.stderr.isTTY) process.stderr.write('\r');

    const different = turns.filter((turn, i) => results[i]);
    for (const [i, turn] of turns.entries()) {
        if (results[i]) console.log(`Round ${turn.round}, action ${turn.at}: logged "${results[i].logged}", the AI plays "${results[i].expected}"`);
    }
    console.log(`${replay.matchId}, ${replay.ai.level}: ${turns.length - different.length} of ${turns.length} AI turns match the AI`);
    return different.length ? 1 : 0;
}

if (!isMainThread && workerData?.level) {
    let turns = null;
    parentPort.on('message', (message) => {
        if (message.turns) {
            turns = message.turns;
            parentPort.postMessage('ready');
            return;
        }
        parentPort.postMessage({ index: message, difference: compareTurn(turns[message], workerData.level) });
    });
} else if (process.argv[1] === thisFile) {
    main().then((code) => { process.exitCode = code; }, (error) => {
        console.error(error.message);
        process.exitCode = 2;
    });
}
