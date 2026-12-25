// Bot token, public snapshot, seat/seq checks, and a few activations vs House AI.
//
//   node tools/test-bot.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { createBot, findBotByToken, hashToken } from '../services/botStore.js';
import { createBotMatch, applyBotAction } from '../services/botMatchService.js';
import { markBotJoined, publishMatchUpdate } from '../services/botMatchLoop.js';
import { leaveAi, offerAi, playAiMove } from '../services/aiSeat.js';
import { planTurn } from '../ai-processor/search/levels.js';
import { clearAllTurnClocks } from '../services/turnClock.js';
import gameManager from '../services/gameRuntime.js';
import { closeDb } from '../services/db.js';
import { loginWithIdentity } from '../services/users.js';
import GameHandlers from '../realtime/handlers/gameHandlers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-bot-'));
process.env.GAME_DB_PATH = path.join(dir, 'game.db');
process.env.REPLAY_DIR = path.join(dir, 'replays');
process.env.BOT_TURN_MS = '20000';

let pass = 0;
let fail = 0;
function check(label, ok, detail = '') {
    if (ok) {
        pass++;
        console.log(`  ĐẠT   ${label}`);
    } else {
        fail++;
        console.log(`  HỎNG  ${label}${detail ? '  — ' + detail : ''}`);
    }
}

function snapshotHasNoMethods(value) {
    return JSON.parse(JSON.stringify(value));
}

try {
    const owner = loginWithIdentity('google', 'tester');
    const created = createBot(owner, 'Tester');
    check('create bot returns token', typeof created.token === 'string' && created.token.startsWith('scb_'));
    check('token hash is not plaintext', hashToken(created.token) !== created.token);
    check('find bot by token', findBotByToken(created.token)?.id === created.bot.id);
    check('wrong token rejected', findBotByToken('scb_nope') === null);

    const match = createBotMatch(findBotByToken(created.token), { level: 'easy', botTeam: 'blue' });
    check('bot match created', !!match.matchId);
    const rosterOf = ({ publicState }, team) => publicState.teams[team].units.filter(unit => unit.name !== 'Base').map(unit => unit.name).join();
    const tries = Array.from({ length: 12 }, () => createBotMatch(findBotByToken(created.token), { botTeam: 'blue' }));
    check('House AI army changes between matches', new Set(tries.map(item => rosterOf(item, 'red'))).size > 1);
    check('House AI army has 6 units', tries.every(item => rosterOf(item, 'red').split(',').length === 6));
    check('the bot keeps its own army', new Set(tries.map(item => rosterOf(item, 'blue'))).size === 1);
    const fixed = { hero: 'Wizzi', units: ['Ranger', 'Ranger', 'Ranger', 'Tanker', 'Assassin'] };
    const chosen = createBotMatch(findBotByToken(created.token), { botTeam: 'blue', red: fixed });
    check('House AI army can be set', chosen.publicState.teams.red.hero === 'Wizzi');
    for (const { matchId } of [...tries, chosen]) gameManager.removeGame(matchId);

    const game = gameManager.getGame(match.matchId);
    check('game instance exists', !!game);
    check('kind is bot', game.kind === 'bot');

    const pub = game.getPublicState('blue');
    const plain = snapshotHasNoMethods(pub);
    check('snapshot is plain json', !!plain && plain.matchId === match.matchId);
    check('snapshot has seq', Number.isInteger(plain.seq));
    check('snapshot has legalActions', Array.isArray(plain.legalActions) && plain.legalActions.length > 0);
    check('snapshot has no gameLogic methods', typeof pub.makeMove !== 'function' && !plain.gameBoard);
    check('units are plain data', plain.teams.blue.units.every(unit => unit.id && typeof unit.hp === 'number'));

    const stale = applyBotAction({
        token: created.token,
        matchId: match.matchId,
        seq: 999,
        action: 'end_turn',
        unitId: plain.legalActions[0]?.unitId
    });
    check('stale seq rejected', stale.success === false && stale.error === 'Stale seq', stale.error);

    const other = createBot(owner, 'Other');
    const wrongSeat = applyBotAction({
        token: other.token,
        matchId: match.matchId,
        seq: game.seq,
        action: 'end_turn',
        unitId: plain.legalActions[0].unitId
    });
    check('wrong bot rejected', wrongSeat.success === false);

    const handlers = new GameHandlers();
    const fakeSocket = {
        userId: 'spectator',
        spectatingMatchId: match.matchId,
        currentGameId: null,
        emit(event, payload) { this.last = { event, payload }; }
    };
    handlers.handleGameAction(fakeSocket, { to() { return { emit() {} }; } }, {
        matchId: match.matchId,
        action: 'end_turn',
        actionData: {}
    });
    check('spectator cannot send actions', fakeSocket.last?.payload?.error === 'Spectators cannot send actions');

    // The page of whoever started the match
    const page = {
        turns: 0,
        emit(event, { matchId, seq, level, snapshot }) {
            if (event !== 'ai:your_turn') return;
            this.turns++;
            setImmediate(() => playAiMove(this, { matchId, seq, plan: planTurn(snapshot, level) }));
        }
    };
    offerAi(page, { matchId: match.matchId, key: 'wrong' });
    check('a wrong key does not get the AI seat', !page.aiMatchId);
    offerAi(page, { matchId: match.matchId, key: game.aiKey });
    check('the right key does', page.aiMatchId === match.matchId);

    markBotJoined(match.matchId);

    let acted = 0;
    for (let i = 0; i < 40 && acted < 4; i++) {
        const live = gameManager.getGame(match.matchId);
        if (!live || live.status !== 'active') break;
        if (live.gameLogic.currentTurnTeamId !== 'blue') {
            await new Promise(resolve => setTimeout(resolve, 50));
            continue;
        }
        const state = live.getPublicState('blue');
        const choice = state.legalActions.find(action => action.action !== 'end_turn') || state.legalActions[0];
        if (!choice) break;
        const result = applyBotAction({
            token: created.token,
            matchId: match.matchId,
            seq: live.seq,
            action: choice.action,
            unitId: choice.unitId,
            targetId: choice.targetId,
            row: choice.row,
            col: choice.col
        });
        check(`bot action ${choice.action} accepted`, result.success, result.error);
        if (result.success) {
            acted++;
            publishMatchUpdate(match.matchId, created.bot.id, choice.action, {}, result);
        }
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    check('bot played several activations', acted >= 3, `acted=${acted}`);

    const after = gameManager.getGame(match.matchId);
    check('seq advanced', after.seq > 0);
    check('the page played the AI turns', page.turns > 0);
    leaveAi(page);
    check('replay source bot', after.replay?.source === 'bot');
} catch (error) {
    check('test crashed', false, error.stack || error.message);
} finally {
    clearAllTurnClocks();
    gameManager.shutdown();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${pass} đạt, ${fail} hỏng`);
if (fail > 0) process.exit(1);
