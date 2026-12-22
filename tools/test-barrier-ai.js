// AI có hiểu luật rào chắn không: đường đi, bộ sinh nước đi,
// và một thế cờ chỉ giữ được quân bằng cách dựng rào.
//
//   node tools/test-barrier-ai.js

import MatchInfo from '../core-logic/match-info.js';
import GameLogic from '../core-logic/game-logic.js';
import { BOARD_COLS } from '../core-logic/definitions.js';
import { SearchState, Minimax } from '../ai-processor/search/index.js';
import { moveUnit, moveDest } from '../ai-processor/search/search-state.js';
import { Fields } from '../ai-processor/search/fields.js';
import { MoveGen } from '../ai-processor/search/move-gen.js';

let fail = 0;
function check(label, ok, detail = '') {
    if (!ok) fail++;
    console.log(`  ${ok ? 'ĐẠT ' : 'HỎNG'}  ${label}${detail ? `  (${detail})` : ''}`);
}
const at = (r, c) => r * BOARD_COLS + c;

// blue / red: danh sách [tên, hàng, cột, máu]. Quân không nhắc tới coi như đã chết.
function position(blue, red, toMove = 0) {
    const roster = { hero: 'Nizza', units: ['Tanker', 'Tanker', 'Tanker', 'Ranger', 'Assassin'] };
    const gl = new GameLogic(MatchInfo.createNewMatch(1, 'barrier',
        { teamId: 'blue', teamName: 'BLUE', ...roster }, { teamId: 'red', teamName: 'RED', ...roster }));
    gl.startMatch();
    const place = (units, spec) => {
        const left = [...spec];
        for (const u of units) {
            if (u.name === 'Base') continue;
            const k = left.findIndex(s => s[0] === u.name);
            if (k < 0) { u.hp = 0; u.row = u.col = -1; continue; }
            const [, r, c, hp] = left.splice(k, 1)[0];
            u.row = r; u.col = c; if (hp) u.hp = hp;
        }
    };
    place(gl.matchInfo.team1.units, blue);
    place(gl.matchInfo.team2.units, red);
    const state = new SearchState(gl);
    state.currentTeam = toMove;
    return state;
}
const unit = (s, team, name) => s.name.findIndex((n, i) => n === name && s.team[i] === team && s.hp[i] > 0);
function fieldsOf(s) {
    const f = new Fields(s.n);
    f.reset(); f.computeMasks(s); f.computeTurnMasks(s);
    return f;
}

console.log('\nĐường đi\n');
{
    // Assassin đỏ ở (4,5), rào xanh ở (5,5).
    const s = position([['Tanker', 5, 4], ['Tanker', 5, 6]], [['Assassin', 4, 5]]);
    const cells = s.reachableCells(unit(s, 1, 'Assassin'));
    check('AI biết địch không vào được ô rào, nhưng vẫn đi vòng được', !cells.includes(at(5, 5)) && cells.includes(at(5, 7)));

    const nizza = position([['Tanker', 5, 4], ['Tanker', 5, 6]], [['Nizza', 4, 5]]);
    const fly = nizza.reachableCells(unit(nizza, 1, 'Nizza'));
    check('AI biết Nizza bay qua rào nhưng không đáp xuống', fly.includes(at(6, 5)) && !fly.includes(at(5, 5)));

    const hero = position([['Tanker', 10, 0]], [['Assassin', 1, 5]]);
    const h = unit(hero, 0, 'Tanker');
    hero.speedX2[h] = 5;
    check('quân đi bộ tốc độ 2.5 đi được 3 ô', hero.steps(h) === 3);
}

console.log('\nBộ sinh nước đi\n');
{
    const s = position([['Tanker', 5, 4], ['Tanker', 6, 7]], [['Assassin', 1, 5]]);
    const moves = [], scores = [];
    new MoveGen(s.n).generate(s, fieldsOf(s), moves, scores);
    const makesBarrier = moves.some(m => {
        s.make(m);
        const ok = s.barrierCells(0).length > 0;
        s.unmake();
        return ok;
    });
    check('luôn xét tới ô dựng được rào', makesBarrier);
}

console.log('\nThế cờ phải dựng rào\n');
{
    // Ranger 1 máu trong góc, Assassin đỏ sắp tới lượt. Chỉ còn Tanker ở (11,4) được đi.
    const s = position(
        [['Ranger', 11, 0, 1], ['Tanker', 9, 0], ['Tanker', 9, 2], ['Tanker', 11, 4]],
        [['Assassin', 8, 3]]);
    const third = s.name.findIndex((n, i) => n === 'Tanker' && s.row[i] === 11 && s.col[i] === 4);
    for (let i = 0; i < s.n; i++) if (s.team[i] === 0 && i !== third) s.endedMask |= 1 << i;
    const result = new Minimax({ ttBits: 16 }).search(s, { timeMs: 1e9, maxDepth: 4 });
    const ranger = unit(s, 0, 'Ranger'), assassin = unit(s, 1, 'Assassin');
    const canReach = () => [s.idx(assassin), ...s.reachableCells(assassin)].some(cell =>
        Math.abs(((cell / BOARD_COLS) | 0) - s.row[ranger]) + Math.abs(cell % BOARD_COLS - s.col[ranger]) === 1);
    check('trước khi đi, Assassin với tới Ranger', canReach());
    s.make(result.move);
    const saved = !canReach();
    s.barrierCells = () => [];
    check('AI cứu được Ranger, và chính rào chắn làm việc đó', saved && canReach(),
        `${s.unitIds[moveUnit(result.move)]} tới ô ${moveDest(result.move)}`);
}

console.log(`\n${fail === 0 ? 'TẤT CẢ ĐỀU ĐẠT' : `${fail} MỤC KHÔNG ĐẠT`}\n`);
process.exit(fail === 0 ? 0 : 1);
