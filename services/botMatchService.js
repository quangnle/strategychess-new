import crypto from 'crypto';
import matchService from './matchService.js';
import gameManager from './gameRuntime.js';
import { findBotByToken } from './botStore.js';
import { DEFAULT_ROSTERS, randomRoster, sanitizeRoster } from './roster.js';
import { applyLoggedAction, toReplayEntry } from '../core-logic/replay-actions.js';
import { checkBotAction } from './botActionCheck.js';
import { broadcastGameEvent, emitBotRoom, isBotSeatConnected, viewerCount } from './gameBroadcast.js';
import { AI_VERSION, LEVELS } from '../ai-processor/search/levels.js';
import { closeMatchChat } from './matchChat.js';

const HOUSE_AI_ID = 'house_ai';
// Turns in a row a connected bot may let run out before it loses. With 15 seconds
// each this is as long as the time a disconnected bot gets to come back.
const MAX_TIMEOUTS = Number(process.env.BOT_MAX_TIMEOUTS) || 4;

function teamPayload(teamId, roster) {
    return {
        teamId,
        hero: { type: roster.hero },
        units: roster.units.map(type => ({ type }))
    };
}

export function readBotToken(req) {
    const header = req.get('authorization') || '';
    if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
    return (req.get('x-bot-token') || req.body?.token || '').trim();
}

// Creates a running match for two seated sides: { id, name, type, roster }
function seatMatch(sides, houseLevel = null) {
    const matchId = matchService.generateMatchId();
    const { store } = matchService;
    const { blue, red } = sides;
    const match = store.createMatch(matchId, { name: `${blue.name} vs ${red.name}`, kind: 'bot' });
    for (const [team, side] of Object.entries(sides)) {
        store.addPlayerToMatch(matchId, side.id, { username: side.name });
        store.updatePlayerInMatch(matchId, side.id, { team: teamPayload(team, side.roster), isReady: true });
    }
    store.updateMatch(matchId, { status: 'in_game' });

    const game = gameManager.createGame(matchId, match.name, { blue: blue.roster, red: red.roster }, {
        kind: 'bot',
        houseLevel,
        controllers: {
            blue: { type: blue.type, playerId: blue.id },
            red: { type: red.type, playerId: red.id }
        }
    });
    if (!game) throw new Error('Failed to create game instance');
    gameManager.addPlayerToGame(matchId, blue.id);
    gameManager.addPlayerToGame(matchId, red.id);
    return { matchId, game };
}

export function createBotMatch(bot, body = {}) {
    const level = Object.hasOwn(LEVELS, body.level) ? body.level : 'easy';
    const botTeam = body.botTeam === 'red' ? 'red' : 'blue';
    const aiTeam = botTeam === 'blue' ? 'red' : 'blue';
    const defaults = { [botTeam]: bot.roster || DEFAULT_ROSTERS[botTeam], [aiTeam]: randomRoster() };
    const rosters = {
        blue: sanitizeRoster(body.blue, defaults.blue),
        red: sanitizeRoster(body.red, defaults.red)
    };
    const own = { id: bot.id, name: bot.name, type: 'user_bot', roster: rosters[botTeam] };
    const house = { id: HOUSE_AI_ID, name: 'House AI', type: 'house_ai', roster: rosters[aiTeam] };
    const { matchId, game } = seatMatch(botTeam === 'blue' ? { blue: own, red: house } : { blue: house, red: own }, level);
    // Whoever holds the key runs the AI, see aiSeat.js
    game.aiKey = crypto.randomBytes(16).toString('hex');
    game.replay.ai = { version: AI_VERSION, level, team: aiTeam };

    return {
        matchId,
        botId: bot.id,
        botTeam,
        houseTeam: aiTeam,
        level,
        publicState: game.getPublicState(botTeam)
    };
}

// Only for the person who started the match: the key lets their page run the AI
export function isPractice(game) {
    return Object.values(game?.controllers || {}).some(controller => controller.type === 'human');
}

export function humanTeam(game) {
    return Object.keys(game?.controllers || {}).find(team => game.controllers[team].type === 'human') || null;
}

export function practiceOwner(game) {
    const team = humanTeam(game);
    return team ? game.controllers[team].playerId : null;
}

export function watchUrl(matchId) {
    const game = gameManager.getGame(matchId);
    if (isPractice(game)) return `/play.html?matchId=${encodeURIComponent(matchId)}`;
    const key = game?.aiKey;
    return `/watch.html?matchId=${encodeURIComponent(matchId)}${key ? `#ai=${key}` : ''}`;
}

// The team the House AI plays, or null
export function houseTeam(game) {
    return Object.keys(game.controllers).find(team => game.controllers[team].type === 'house_ai') || null;
}

// Ends a match with no result. The moves so far stay in its replay.
export function cancelMatch(matchId, reason) {
    const game = gameManager.getGame(matchId);
    if (game?.status !== 'active') return;
    game.abandon(reason);
    matchService.store.updateMatch(matchId, { status: 'finished', gameOver: true });
    gameManager.removeGame(matchId);
    closeMatchChat(matchId);
    emitBotRoom(matchId, 'bot:cancelled', { matchId, reason });
    broadcastGameEvent(matchId, 'game:cancelled', { matchId, reason });
}

export function createVersusMatch(blue, red) {
    const side = bot => ({ id: bot.id, name: bot.name, type: 'user_bot', roster: bot.roster || DEFAULT_ROSTERS.blue });
    return seatMatch({ blue: side(blue), red: side(red) }).matchId;
}

// The owner sits at the board; their bot plays the other side
export function createPracticeMatch(owner, bot, body = {}) {
    const botTeam = body.botTeam === 'red' ? 'red' : 'blue';
    const humanTeamId = botTeam === 'blue' ? 'red' : 'blue';
    const humanRoster = sanitizeRoster(body.roster, DEFAULT_ROSTERS[humanTeamId]);
    const botRoster = bot.roster || DEFAULT_ROSTERS[botTeam];
    const human = { id: owner.id, name: owner.name, type: 'human', roster: humanRoster };
    const own = { id: bot.id, name: bot.name, type: 'user_bot', roster: botRoster };
    const { matchId, game } = seatMatch(botTeam === 'blue' ? { blue: own, red: human } : { blue: human, red: own });
    game.practice = true;
    return {
        matchId,
        botId: bot.id,
        botTeam,
        humanTeam: humanTeamId,
        playUrl: watchUrl(matchId),
        publicState: game.getPublicState(humanTeamId)
    };
}

// Bot matches being played now, newest first, for the lobby
export function listLiveMatches() {
    return gameManager.listGames()
        .filter(game => game.kind === 'bot' && !isPractice(game) && game.status === 'active' && (game.botJoined || game.starting))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(game => {
            const players = matchService.store.getMatchPlayers(game.matchId);
            const side = team => {
                const player = players.find(({ team: seat }) => seat?.teamId === team);
                return { name: player?.username || team, hero: player?.team?.hero?.type || null };
            };
            return {
                id: game.matchId,
                blue: side('blue'),
                red: side('red'),
                level: game.houseLevel,
                round: game.gameLogic.roundNo,
                viewers: viewerCount(game.matchId)
            };
        });
}

// Seats played by users' bots, as [{ team, playerId }]
export function botSeats(game) {
    return Object.entries(game?.controllers || {})
        .filter(([, controller]) => controller.type === 'user_bot')
        .map(([team, { playerId }]) => ({ team, playerId }));
}

export function seatOf(game, botId) {
    return botSeats(game).find(seat => seat.playerId === botId)?.team || null;
}

export function controllerForTeam(game, teamId) {
    return game?.controllers?.[teamId] || null;
}

// `retry` marks mistakes in the action itself: it is still this bot's turn
function reject(code, error, retry = false) {
    return { success: false, code, error, retry };
}

export function applyBotAction({ token, matchId, seq, action, unitId, targetId, row, col }) {
    const bot = findBotByToken(token);
    if (!bot) return reject('bad_token', 'Invalid bot token');

    const match = matchService.getMatch(matchId);
    if (!match || match.kind !== 'bot') return reject('match_not_found', 'Match not found');

    const game = gameManager.getGame(matchId);
    if (!game) return reject('match_not_found', 'Game not found');
    if (game.status !== 'active') return reject('match_over', 'Game is not active');

    const botTeam = seatOf(game, bot.id);
    if (!botTeam) return reject('not_seated', 'This bot is not seated in the match');
    const itsTurn = game.botJoined && game.gameLogic.currentTurnTeamId === botTeam;
    if (!Number.isInteger(seq)) return reject('missing_field', 'Send seq from the latest snapshot, as a whole number', itsTurn);
    if (seq !== game.seq) return reject('stale_seq', 'Stale seq');
    if (!game.botJoined) return reject('not_started', 'The match has not started');
    if (!itsTurn) return reject('not_your_turn', 'Not your turn');

    const mistake = checkBotAction(game, botTeam, { action, unitId, targetId, row, col });
    if (mistake) return reject(mistake.code, mistake.error, true);

    const replayEntry = toReplayEntry(action, { unitId, targetId, row, col });

    const actionData = {};
    if (unitId) actionData.unit = { id: unitId };
    if (targetId) actionData.target = { id: targetId };
    if (row !== undefined) actionData.row = row;
    if (col !== undefined) actionData.col = col;

    const result = gameManager.processAction(matchId, bot.id, replayEntry.action === 'move' ? 'move_unit' : replayEntry.action, actionData);
    if (!result.success) return reject('action_failed', result.error, true);
    game.timeouts[botTeam] = 0;

    return {
        ...result,
        publicState: game.getPublicState(botTeam),
        botTeam
    };
}

// The other side wins. The result has the shape publishMatchUpdate expects.
export function forfeitBot(game, botId, reason) {
    const opponent = Object.values(game.controllers).find(({ playerId }) => playerId !== botId);
    game.forfeitGame(opponent.playerId, reason);
    return {
        success: true,
        result: true,
        action: 'forfeit',
        gameState: game.getGameState(),
        gameEnded: true,
        actionDetails: null
    };
}

// Skips one unit, or ends the match when a connected bot keeps not answering.
// A bot that lost its connection has its own, separate time limit.
export function applyTimeoutEndTurn(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active') return { success: false, error: 'Game is not active' };

    const teamId = game.gameLogic.currentTurnTeamId;
    const controller = controllerForTeam(game, teamId);
    if (!controller) return { success: false, error: 'No controller for current team' };

    const unit = unitSkippedByTimeout(game);
    const connected = controller.type === 'user_bot' && isBotSeatConnected(matchId, teamId);
    const skip = { team: teamId, botId: controller.playerId, unitId: unit?.id || null, connected };

    let timeout = null;
    if (connected) {
        game.timeouts[teamId] += 1;
        timeout = { team: teamId, count: game.timeouts[teamId], limit: MAX_TIMEOUTS };
        if (timeout.count >= MAX_TIMEOUTS) {
            return { ...forfeitBot(game, controller.playerId, 'bot_timeout'), timeout, skip };
        }
    }

    const actionData = unit ? { unit: { id: unit.id }, cause: 'timeout' } : { cause: 'timeout' };
    return { ...gameManager.processAction(matchId, controller.playerId, 'end_turn', actionData), timeout, skip };
}

// Same unit end_turn would skip when the bot never chose one
function unitSkippedByTimeout(game) {
    const logic = game.gameLogic;
    if (logic.currentTurnUnit) return logic.currentTurnUnit;
    const team = logic.matchInfo?.team1?.teamId === logic.currentTurnTeamId
        ? logic.matchInfo.team1
        : logic.matchInfo?.team2;
    return team?.units?.find(unit =>
        unit.hp > 0 && unit.name !== 'Base' && !logic.hasEndedTurn(unit)
    ) || null;
}

export { HOUSE_AI_ID, applyLoggedAction };
