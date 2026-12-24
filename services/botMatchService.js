import matchService from './matchService.js';
import gameManager from './gameRuntime.js';
import { findBotByToken } from './botStore.js';
import { UNIT_TYPES } from '../core-logic/definitions.js';
import { applyLoggedAction, toReplayEntry } from '../core-logic/replay-actions.js';

const HEROES = new Set(['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi']);
const REGULARS = new Set(['Tanker', 'Ranger', 'Assassin']);
const LEVELS = new Set(['easy', 'medium', 'hard']);
const HOUSE_AI_ID = 'house_ai';

export const DEFAULT_ROSTERS = {
    blue: { hero: 'Trezdin', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] },
    red: { hero: 'Taki', units: ['Ranger', 'Ranger', 'Tanker', 'Tanker', 'Assassin'] }
};

function capitalize(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

function sanitizeRoster(input, fallback) {
    const source = input && typeof input === 'object' ? input : fallback;
    const hero = capitalize(source.hero || fallback.hero);
    const units = Array.isArray(source.units) ? source.units.map(capitalize) : [...fallback.units];
    if (!HEROES.has(hero) || !UNIT_TYPES[hero]) {
        throw new Error('Invalid hero');
    }
    if (units.length !== 5 || units.some(unit => !REGULARS.has(unit))) {
        throw new Error('Each team needs exactly 5 Tanker/Ranger/Assassin units');
    }
    return { hero, units };
}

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

export function createBotMatch(token, body = {}) {
    const bot = findBotByToken(token);
    if (!bot) throw new Error('Invalid bot token');

    const level = LEVELS.has(body.level) ? body.level : 'easy';
    const botTeam = body.botTeam === 'red' ? 'red' : 'blue';
    const houseTeam = botTeam === 'blue' ? 'red' : 'blue';
    const blue = sanitizeRoster(body.blue, DEFAULT_ROSTERS.blue);
    const red = sanitizeRoster(body.red, DEFAULT_ROSTERS.red);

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
