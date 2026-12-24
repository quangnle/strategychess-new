import matchService from './matchService.js';
import gameManager from './gameRuntime.js';
import { findBotByToken } from './botStore.js';
import { DEFAULT_ROSTERS, sanitizeRoster } from './roster.js';
import { applyLoggedAction, toReplayEntry } from '../core-logic/replay-actions.js';

const LEVELS = new Set(['easy', 'medium', 'hard']);
const HOUSE_AI_ID = 'house_ai';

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
    const level = LEVELS.has(body.level) ? body.level : 'easy';
    const botTeam = body.botTeam === 'red' ? 'red' : 'blue';
    const houseTeam = botTeam === 'blue' ? 'red' : 'blue';
    const defaults = { ...DEFAULT_ROSTERS, ...(bot.roster ? { [botTeam]: bot.roster } : {}) };
    const rosters = {
        blue: sanitizeRoster(body.blue, defaults.blue),
        red: sanitizeRoster(body.red, defaults.red)
    };
    const own = { id: bot.id, name: bot.name, type: 'user_bot', roster: rosters[botTeam] };
    const house = { id: HOUSE_AI_ID, name: 'House AI', type: 'house_ai', roster: rosters[houseTeam] };
    const { matchId, game } = seatMatch(botTeam === 'blue' ? { blue: own, red: house } : { blue: house, red: own }, level);

    return {
        matchId,
        botId: bot.id,
        botTeam,
        houseTeam,
        level,
        publicState: game.getPublicState(botTeam)
    };
}

export function createVersusMatch(blue, red) {
    const side = bot => ({ id: bot.id, name: bot.name, type: 'user_bot', roster: bot.roster || DEFAULT_ROSTERS.blue });
    return seatMatch({ blue: side(blue), red: side(red) }).matchId;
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

export function applyBotAction({ token, matchId, seq, action, unitId, targetId, row, col }) {
    const bot = findBotByToken(token);
    if (!bot) return { success: false, error: 'Invalid bot token' };

    const match = matchService.getMatch(matchId);
    if (!match || match.kind !== 'bot') return { success: false, error: 'Match not found' };

    const game = gameManager.getGame(matchId);
    if (!game) return { success: false, error: 'Game not found' };
    if (game.status !== 'active') return { success: false, error: 'Game is not active' };

    const botTeam = seatOf(game, bot.id);
    if (!botTeam) return { success: false, error: 'This bot is not seated in the match' };
    if (!Number.isInteger(seq) || seq !== game.seq) {
        return { success: false, error: 'Stale seq' };
    }
    if (!game.botJoined) return { success: false, error: 'The match has not started' };
    if (game.gameLogic.currentTurnTeamId !== botTeam) {
        return { success: false, error: 'Not your turn' };
    }

    const replayEntry = toReplayEntry(action, { unitId, targetId, row, col });
    if (!replayEntry.action) return { success: false, error: 'Unknown action' };

    const actionData = {};
    if (unitId) actionData.unit = { id: unitId };
    if (targetId) actionData.target = { id: targetId };
    if (row !== undefined) actionData.row = row;
    if (col !== undefined) actionData.col = col;

    const result = gameManager.processAction(matchId, bot.id, replayEntry.action === 'move' ? 'move_unit' : replayEntry.action, actionData);
    if (!result.success) return result;

    return {
        ...result,
        publicState: game.getPublicState(botTeam),
        botTeam
    };
}

export function applyHouseAction(matchId, action, actionData) {
    const game = gameManager.getGame(matchId);
    if (!game) return { success: false, error: 'Game not found' };
    return gameManager.processAction(matchId, HOUSE_AI_ID, action, actionData);
}

export function applyTimeoutEndTurn(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active') return { success: false, error: 'Game is not active' };

    const teamId = game.gameLogic.currentTurnTeamId;
    const controller = controllerForTeam(game, teamId);
    if (!controller) return { success: false, error: 'No controller for current team' };

    const unit = game.gameLogic.currentTurnUnit;
    const actionData = unit ? { unit: { id: unit.id } } : {};
    return gameManager.processAction(matchId, controller.playerId, 'end_turn', actionData);
}

export { HOUSE_AI_ID, applyLoggedAction };
