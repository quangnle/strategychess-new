// The House AI plays the same on every computer, and its version is raised when it
// changes. Also what sets the Expert level apart.
//
//   node tools/test-ai-levels.js

import crypto from 'crypto';
import { createMatch, mulberry32 } from './selfplay.js';
import { mirror } from './mirror.js';
import { SearchState, snapshotFromGameLogic, EF_LOCK, EF_DASH, ONGOING } from '../ai-processor/search/search-state.js';
import { Minimax } from '../ai-processor/search/minimax.js';
import { MoveGen } from '../ai-processor/search/move-gen.js';
import { Fields } from '../ai-processor/search/fields.js';
import { hashState } from '../ai-processor/search/zobrist.js';
import { AI_VERSION, LEVELS, planSteps, planTurn } from '../ai-processor/search/levels.js';
import { applyLoggedAction } from '../core-logic/replay-actions.js';

// How each AI version plays the boards below. When this test fails because the AI was
// changed on purpose, raise AI_VERSION in levels.js and add the new value here.
const KNOWN = { 1: '65a05e8c1b57f718' };

let fail = 0;
function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${ok || detail === '' ? '' : `  — ${JSON.stringify(detail)}`}`);
}

// Boards from an Easy game against itself, with every hero
function boards() {
    const rng = mulberry32(99);
    const heroes = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
    const troops = ['Ranger', 'Tanker', 'Assassin'];
    const out = [];
    for (let g = 0; g < 3; g++) {
        const side = (teamId, hero) => ({ teamId, teamName: teamId, hero, units: Array.from({ length: 5 }, () => troops[Math.floor(rng() * 3)]) });
        const game = createMatch(side('blue', heroes[g * 2]), side('red', heroes[g * 2 + 1]));
        for (let turn = 0; turn < 40 && game.isGameEnd() === 0; turn++) {
            const snapshot = snapshotFromGameLogic(game);
            if (turn % 8 === 5) out.push(snapshot);
            for (const [i, step] of planSteps(planTurn(snapshot, 'easy')).entries()) {
                if (i > 0 && !game.currentTurnUnit) break; // the move ended the turn
                applyLoggedAction(game, step);
            }
        }
    }
    return out;
}

function testSameEverywhere() {
    const snapshots = boards();
    const play = (level, snapshot) => JSON.stringify(planTurn(snapshot, level, level === 'easy' ? {} : { maxNodes: 4000 }));
    const plans = Object.keys(LEVELS).map(level => snapshots.map(snapshot => play(level, snapshot)));
    const again = Object.keys(LEVELS).map(level => [...snapshots].reverse().map(snapshot => play(level, snapshot)).reverse());
    check('earlier turns do not change a move', JSON.stringify(plans) === JSON.stringify(again));
    check('no level is limited by time', Object.values(LEVELS).every(level => level.timeMs === undefined && (level.maxNodes || level.maxDepth)));
    const digest = crypto.createHash('sha256').update(JSON.stringify([LEVELS, plans])).digest('hex').slice(0, 16);
    check(`version ${AI_VERSION} plays as it always did`, KNOWN[AI_VERSION] === digest, { boards: snapshots.length, digest });
}

function testHash() {
    for (const [name, flag, field] of [['Lock', EF_LOCK, 'lockDur'], ['Dash', EF_DASH, 'dashDur']]) {
        const state = new SearchState(createMatch());
        state.effects[1] |= flag;
        const keys = [1, 2].map((rounds) => {
            state[field][1] = rounds;
            return [false, true].map(exact => hashState(state, [0, 0], exact).join());
        });
        check(`Expert tells ${name} for 1 and 2 rounds apart`, keys[0][1] !== keys[1][1]);
        check(`the other levels keep their old key (${name})`, keys[0][0] === keys[1][0]);
    }
}

function randomPositions(count) {
    const rng = mulberry32(2026);
    const fields = new Fields(14), gen = new MoveGen(14);
    const out = [];
    while (out.length < count) {
        const state = new SearchState(createMatch());
        const plies = 10 + Math.floor(rng() * 50);
        const moves = [], scores = [];
        for (let i = 0; i < plies && state.gameResult() === ONGOING; i++) {
            fields.reset();
            fields.computeMasks(state);
            fields.computeTurnMasks(state);
            gen.generate(state, fields, moves, scores);
            // Attacks first, so that there are weak units to kill
            const best = moves.map((move, k) => k).sort((a, b) => scores[b] - scores[a]);
            state.make(moves[rng() < 0.6 ? best[0] : best[Math.floor(rng() * best.length)]]);
        }
        if (state.gameResult() === ONGOING) out.push(state);
    }
    return out;
}

function testKillSearch() {
    const at = (options, state) => new Minimax({ ttBits: 14, maxBuckets: Infinity, ...options }).search(state, { timeMs: 1e9, maxDepth: 1 }).score;
    let worst = 0, different = 0;
    for (const state of randomPositions(30)) {
        const score = at({ expert: true }, state);
        worst = Math.max(worst, Math.abs(score + at({ expert: true }, mirror(state))));
        if (Math.abs(score - at({}, state)) > 1e-6) different++;
    }
    check('the kill search favours neither side', worst < 1e-6, worst);
    check('the kill search changes the score of some boards', different > 0, different);
}

testSameEverywhere();
testHash();
testKillSearch();
console.log(fail ? `\n${fail} hỏng` : '\nTất cả đều đạt');
process.exit(fail ? 1 : 0);
