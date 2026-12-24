// Public match snapshot for bots, spectators, and HTTP readers.
// Plain JSON only: no GameLogic methods or class instances.

import {
    RULES_VERSION,
    ADJACENT_PENALTY,
    HEAL,
    SUICIDE,
    SACRIFICE,
    LOCK
} from './definitions.js';

const HERO_NAMES = new Set(['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi']);

function serializeUnit(gameLogic, unit) {
    return {
        id: unit.id,
        name: unit.name,
        armyType: unit.armyType,
        teamId: unit.teamId,
        row: unit.row,
        col: unit.col,
        hp: unit.hp,
        speed: unit.speed,
        range: unit.range,
        magicRange: unit.magicRange,
        abilities: [...(unit.abilities || [])],
        effects: (unit.effects || []).map(effect => ({ ...effect })),
        ended: gameLogic.hasEndedTurn(unit)
    };
}

function heroOf(team) {
    const hero = (team?.units || []).find(unit => HERO_NAMES.has(unit.name));
    return hero?.name || null;
}

function playableUnits(gameLogic) {
    const teamId = gameLogic.currentTurnTeamId;
    if (!teamId) return [];
    const team = gameLogic.matchInfo.team1.teamId === teamId
        ? gameLogic.matchInfo.team1
        : gameLogic.matchInfo.team2;
    return (team?.units || []).filter(unit =>
        unit.hp > 0 && unit.name !== 'Base' && !gameLogic.hasEndedTurn(unit)
    );
}

function canActWith(gameLogic, unit) {
    if (!unit || unit.hp <= 0 || gameLogic.hasEndedTurn(unit)) return false;
    if (unit.teamId !== gameLogic.currentTurnTeamId) return false;
    if (gameLogic.currentTurnUnit && gameLogic.currentTurnUnit.id !== unit.id) return false;
    return true;
}

export function listLegalActions(gameLogic) {
    const actions = [];
    if (!gameLogic || gameLogic.isGameEnd() !== 0 || !gameLogic.currentTurnTeamId) {
        return actions;
    }

    const units = gameLogic.currentTurnUnit
        ? [gameLogic.currentTurnUnit].filter(unit => canActWith(gameLogic, unit))
        : playableUnits(gameLogic);

    for (const unit of units) {
        const locked = gameLogic._hasTimedEffect(unit, LOCK);
        const moved = !!gameLogic.currentTurnActions?.hasMoved;
        if (!locked && !moved) {
            for (const cell of gameLogic.getReachableCells(unit)) {
                actions.push({
                    action: 'move',
                    unitId: unit.id,
                    row: cell.row,
                    col: cell.col
                });
            }
        }

        const penalized = !!unit.effects.find(effect => effect.name === ADJACENT_PENALTY);
        if (!penalized && !gameLogic.currentTurnActions?.hasAttacked) {
            for (const target of gameLogic._getEnemiesWithinRange(unit, unit.range)) {
                actions.push({ action: 'attack', unitId: unit.id, targetId: target.id });
            }
        }

        if (unit.abilities.includes(HEAL) && !gameLogic.currentTurnActions?.hasHealed) {
            const targets = gameLogic._getAlliesWithinRange(unit, unit.magicRange)
                .filter(target => target.hp < gameLogic._getMaxHp(target));
            for (const target of targets) {
                actions.push({ action: 'heal', unitId: unit.id, targetId: target.id });
            }
        }

        if (unit.abilities.includes(SACRIFICE) && unit.hp > 1 && !gameLogic.currentTurnActions?.hasSacrificed) {
            const targets = gameLogic._get4AdjacentCells(unit.row, unit.col)
                .map(cell => gameLogic._getUnitByPosition(cell.row, cell.col))
                .filter(target =>
                    target &&
                    target.teamId === unit.teamId &&
                    target.id !== unit.id &&
                    target.hp > 0 &&
                    target.hp < gameLogic._getMaxHp(target)
                );
            for (const target of targets) {
                actions.push({ action: 'sacrifice', unitId: unit.id, targetId: target.id });
            }
        }

        if (unit.abilities.includes(SUICIDE) && unit.hp === 1 && !gameLogic.currentTurnActions?.hasSuicided) {
            actions.push({ action: 'suicide', unitId: unit.id });
        }

        actions.push({ action: 'end_turn', unitId: unit.id });
    }

    return actions;
}

// GameLogic uses 1/2/3 and forfeits store an object; bots get one plain value.
export function publicWinner(winner) {
    if (winner === 1) return 'blue';
    if (winner === 2) return 'red';
    if (winner === 3) return 'draw';
    return winner?.teamId || null;
}

export function buildPublicState(gameInstance, options = {}) {
    const gameLogic = gameInstance?.gameLogic;
    if (!gameLogic) return null;

    const team1 = gameLogic.matchInfo.team1;
    const team2 = gameLogic.matchInfo.team2;
    const viewerTeam = options.viewerTeam || null;
    const yourTurn = !!(viewerTeam && viewerTeam === gameLogic.currentTurnTeamId && gameInstance.status === 'active');

    return {
        matchId: String(gameInstance.matchId),
        seq: gameInstance.seq || 0,
        status: gameInstance.status,
        kind: gameInstance.kind || 'pvp',
        rulesVersion: RULES_VERSION,
        round: gameLogic.roundNo,
        currentTurnTeamId: gameLogic.currentTurnTeamId,
        currentTurnUnitId: gameLogic.currentTurnUnit?.id || null,
        endedUnitIds: (gameLogic.alreadyEndedTurnUnits || []).map(unit => unit.id).filter(Boolean),
        currentTurnActions: { ...(gameLogic.currentTurnActions || {}) },
        teams: {
            blue: {
                hero: heroOf(team1.teamId === 'blue' ? team1 : team2),
                units: (team1.teamId === 'blue' ? team1 : team2).units.map(unit => serializeUnit(gameLogic, unit))
            },
            red: {
                hero: heroOf(team1.teamId === 'red' ? team1 : team2),
                units: (team1.teamId === 'red' ? team1 : team2).units.map(unit => serializeUnit(gameLogic, unit))
            }
        },
        winner: publicWinner(gameInstance.winner),
        endReason: gameInstance.endReason || null,
        yourTurn,
        legalActions: gameInstance.status === 'active' ? listLegalActions(gameLogic) : []
    };
}
