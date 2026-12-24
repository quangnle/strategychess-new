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

export function createBotMatch(bot, body = {}) {
    const level = LEVELS.has(body.level) ? body.level : 'easy';
    const botTeam = body.botTeam === 'red' ? 'red' : 'blue';
    const houseTeam = botTeam === 'blue' ? 'red' : 'blue';
    const defaults = { ...DEFAULT_ROSTERS, ...(bot.roster ? { [botTeam]: bot.roster } : {}) };
    const blue = sanitizeRoster(body.blue, defaults.blue);
    const red = sanitizeRoster(body.red, defaults.red);

    const matchId = matchService.generateMatchId();
    const match = matchService.store.createMatch(matchId, {
        name: `${bot.name} vs House AI`,
        creatorId: bot.id,
        creatorUsername: bot.name,
        kind: 'bot',
        houseLevel: level,
        botTeam,
        houseTeam
    });

    matchService.store.addPlayerToMatch(matchId, bot.id, {
        username: bot.name,
        isCreator: true,
        controller: 'user_bot'
    });
    matchService.store.addPlayerToMatch(matchId, HOUSE_AI_ID, {
        username: 'House AI',
        isCreator: false,
        controller: 'house_ai'
    });
    matchService.store.updatePlayerInMatch(matchId, bot.id, {
        team: teamPayload(botTeam, botTeam === 'blue' ? blue : red),
        isReady: true
    });
    matchService.store.updatePlayerInMatch(matchId, HOUSE_AI_ID, {
        team: teamPayload(houseTeam, houseTeam === 'blue' ? blue : red),
        isReady: true
    });
    matchService.store.updateMatch(matchId, { status: 'in_game' });

    const game = gameManager.createGame(matchId, match.name, { blue, red }, {
        kind: 'bot',
        source: 'bot',
        houseLevel: level,
        controllers: {
            [botTeam]: { type: 'user_bot', playerId: bot.id },
            [houseTeam]: { type: 'house_ai', playerId: HOUSE_AI_ID }
        }
    });
    if (!game) throw new Error('Failed to create game instance');

    gameManager.addPlayerToGame(matchId, bot.id);
    gameManager.addPlayerToGame(matchId, HOUSE_AI_ID);

    return {
        matchId,
        botId: bot.id,
        botTeam,
        houseTeam,
        level,
        publicState: game.getPublicState(botTeam)
    };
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

    const botTeam = match.botTeam;
    const controller = controllerForTeam(game, botTeam);
    if (!controller || controller.playerId !== bot.id) {
        return { success: false, error: 'This bot is not seated in the match' };
    }
    if (!Number.isInteger(seq) || seq !== game.seq) {
        return { success: false, error: 'Stale seq' };
    }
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
