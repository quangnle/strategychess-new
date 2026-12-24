import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import path from 'path';
import gameManager from './gameRuntime.js';
import { snapshotFromGameLogic } from '../ai-processor/search/search-state.js';
import { applyHouseAction, controllerForTeam, HOUSE_AI_ID } from './botMatchService.js';

let publishMatchUpdate = () => {};

export function setHouseAiPublisher(fn) {
    publishMatchUpdate = fn;
}

const LEVELS = {
    easy: { timeMs: 1000, maxDepth: 2 },
    medium: { timeMs: 3000 },
    hard: { timeMs: 10000 }
};

const workerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../ai-processor/house-ai-worker.js');

let worker = null;
let nextRequestId = 1;
const pending = new Map();
const thinking = new Set();

function getWorker() {
    if (worker) return worker;
    worker = new Worker(workerPath);
    worker.on('message', (msg) => {
        const waiter = pending.get(msg.requestId);
        if (!waiter) return;
        pending.delete(msg.requestId);
        if (msg.type === 'error') waiter.reject(new Error(msg.message || 'House AI error'));
        else waiter.resolve(msg.plan || null);
    });
    worker.on('error', (error) => {
        for (const waiter of pending.values()) waiter.reject(error);
        pending.clear();
        worker = null;
    });
    return worker;
}

function searchPlan(snapshot, level) {
    const config = LEVELS[level] || LEVELS.easy;
    const timeMs = Number(process.env.HOUSE_AI_TIME_MS) || config.timeMs;
    const requestId = nextRequestId++;
    return new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        getWorker().postMessage({
            type: 'search',
            requestId,
            snapshot,
            timeMs,
            maxDepth: config.maxDepth
        });
    });
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function applyPlan(matchId, plan) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active') return;

    const send = (action, actionData) => {
        const result = applyHouseAction(matchId, action, actionData);
        if (result.success) publishMatchUpdate(matchId, HOUSE_AI_ID, action, actionData, result);
        return result;
    };

    if (!plan) {
        send('end_turn', {});
        return;
    }

    const unit = game.findUnitById(plan.unitId);
    if (!unit) {
        send('end_turn', {});
        return;
    }

    if (!plan.dest && !plan.action) {
        send('end_turn', { unit: { id: unit.id } });
        return;
    }

    if (plan.dest) {
        const moved = send('move_unit', {
            unit: { id: unit.id },
            row: plan.dest.row,
            col: plan.dest.col
        });
        if (!moved.success) {
            send('end_turn', { unit: { id: unit.id } });
            return;
        }
        await sleep(80);
    }

    const live = gameManager.getGame(matchId);
    if (!live || live.status !== 'active') return;

    if (plan.action) {
        const payload = { unit: { id: unit.id } };
        if (plan.action.targetId) payload.target = { id: plan.action.targetId };
        const acted = send(plan.action.type, payload);
        if (!acted.success && live.gameLogic.currentTurnUnit) {
            send('end_turn', { unit: { id: unit.id } });
        }
        return;
    }

    if (live.gameLogic.currentTurnUnit && live.gameLogic.currentTurnUnit.id === unit.id) {
        send('end_turn', { unit: { id: unit.id } });
    }
}

export async function maybeRunHouseAi(matchId) {
    const game = gameManager.getGame(matchId);
    if (!game || game.status !== 'active' || game.kind !== 'bot') return;
    if (!game.botJoined) return;
    if (thinking.has(matchId)) return;

    const teamId = game.gameLogic.currentTurnTeamId;
    const controller = controllerForTeam(game, teamId);
    if (!controller || controller.type !== 'house_ai') return;

    thinking.add(matchId);
    try {
        const snapshot = snapshotFromGameLogic(game.gameLogic);
        const plan = await searchPlan(snapshot, game.houseLevel || 'easy');
        const latest = gameManager.getGame(matchId);
        if (!latest || latest.status !== 'active') return;
        if (latest.gameLogic.currentTurnTeamId !== teamId) return;
        const seqBefore = latest.seq;
        await applyPlan(matchId, plan);
        const after = gameManager.getGame(matchId);
        if (after && after.status === 'active' && after.seq === seqBefore) {
            const result = applyHouseAction(matchId, 'end_turn', {});
            if (result.success) publishMatchUpdate(matchId, HOUSE_AI_ID, 'end_turn', {}, result);
        }
    } catch (error) {
        console.error(`House AI failed for ${matchId}:`, error.message);
        const latest = gameManager.getGame(matchId);
        if (latest && latest.status === 'active') {
            const result = applyHouseAction(matchId, 'end_turn', {});
            if (result.success) publishMatchUpdate(matchId, HOUSE_AI_ID, 'end_turn', {}, result);
        }
    } finally {
        thinking.delete(matchId);
        const latest = gameManager.getGame(matchId);
        if (latest && latest.status === 'active') {
            const next = controllerForTeam(latest, latest.gameLogic.currentTurnTeamId);
            if (next?.type === 'house_ai') {
                setImmediate(() => maybeRunHouseAi(matchId));
            }
        }
    }
}

export function isHouseAiThinking(matchId) {
    return thinking.has(matchId);
}

export function shutdownHouseAi() {
    thinking.clear();
    for (const waiter of pending.values()) waiter.reject(new Error('House AI stopped'));
    pending.clear();
    if (worker) {
        worker.terminate();
        worker = null;
    }
}
