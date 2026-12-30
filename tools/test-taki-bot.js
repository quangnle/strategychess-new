// The Rust bot (rust-bot/) follows the same rules as the game: random games are played
// here and in Rust, and every board, score and list of turns is compared.
//
//   cargo build --release --manifest-path rust-bot/Cargo.toml
//   node tools/test-taki-bot.js [games]

import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { createMatch, mulberry32 } from './selfplay.js';
import { SearchState, snapshotFromGameLogic, describeMove, ONGOING } from '../ai-processor/search/search-state.js';
import { Fields } from '../ai-processor/search/fields.js';
import { MoveGen } from '../ai-processor/search/move-gen.js';
import { Evaluator } from '../ai-processor/search/evaluate.js';

const program = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../rust-bot/target/release/taki-bot');
const games = Number(process.argv[2]) || 300;
const HEROES = ['Trezdin', 'Trarex', 'Taki', 'Ara', 'Nizza', 'Wizzi'];
const TROOPS = ['Ranger', 'Tanker', 'Assassin'];
const EFFECTS = ['adjacent penalty', 'lock', 'dash', 'suicide'];

const cellOf = (state, i) => (state.hp[i] > 0 ? state.idx(i) : -1);

// The state as the snapshot the server would send
function toSnapshot(state, start) {
    return {
        ...start,
        roundNo: state.roundNo,
        currentTurnTeamId: state.teamIds[state.currentTeam],
        units: start.units.map((unit, i) => ({
            ...unit,
            hp: state.hp[i],
            row: state.hp[i] > 0 ? state.row[i] : null,
            col: state.hp[i] > 0 ? state.col[i] : null,
            speed: state.speedX2[i] / 2,
            abilities: unit.abilities.filter(name => name !== 'berserk' || state.abilities[i] & 8),
            effects: EFFECTS.filter((_, bit) => state.effects[i] & (1 << bit)).map(name => ({
                name,
                ...(name === 'lock' && { duration: state.lockDur[i] }),
                ...(name === 'dash' && { duration: state.dashDur[i], value: state.dashValX2[i] / 2 })
            })),
            ended: !!(state.endedMask & (1 << i))
        }))
    };
}

const boards = [];
const fields = new Fields(14), all = new MoveGen(14, Infinity), grouped = new MoveGen(14), evaluator = new Evaluator(14);

function list(generator, state) {
    const moves = [], scores = [];
    fields.reset();
    fields.computeMasks(state);
    fields.computeTurnMasks(state);
    generator.generate(state, fields, moves, scores);
    return moves.map((move, k) => [move, scores[k]]);
}

for (let g = 0; g < games; g++) {
    const rng = mulberry32(g * 7919 + 1);
    const pick = names => names[Math.floor(rng() * names.length)];
    const side = teamId => ({ teamId, teamName: teamId, hero: pick(HEROES), units: Array.from({ length: 5 }, () => pick(TROOPS)) });
    const match = createMatch(side('blue'), side('red'));
    const start = snapshotFromGameLogic(match);
    const state = new SearchState(match);
    for (let turn = 0; turn < 300 && state.gameResult() === ONGOING; turn++) {
        const moves = list(grouped, state);
        fields.reset();
        fields.computeMasks(state);
        const score = evaluator.evaluate(state, fields);
        // Mostly promising moves, so that units meet and die
        const choices = rng() < 0.5 ? moves.sort((a, b) => b[1] - a[1]).slice(0, 3) : list(all, state);
        const [move] = pick(choices);
        const input = { state: toSnapshot(state, start), move };
        const text = describeMove(state, move);
        if (state.priorityTeam !== state.roundNo % 2) throw new Error('Blue should have priority in even rounds');
        state.make(move);
        boards.push({
            input, text, score, moves,
            next: {
                cells: Array.from({ length: 14 }, (_, i) => cellOf(state, i)),
                hp: [...state.hp], speed: [...state.speedX2], abilities: [...state.abilities], effects: [...state.effects],
                lock: [...state.lockDur], dash: [...state.dashDur], occ: [...state.occ], ended: state.endedMask,
                round: state.roundNo, priority: state.priorityTeam, current: state.currentTeam, outcome: state.gameResult()
            }
        });
    }
}

const { stdout, stderr, status, error } = spawnSync(program, ['check'], {
    input: boards.map(({ input }) => JSON.stringify(input)).join('\n'), encoding: 'utf8', maxBuffer: 2 ** 31
});
if (status !== 0) {
    console.error(error?.message || stderr);
    process.exit(1);
}

const answers = stdout.trim().split('\n').map(line => JSON.parse(line));
const wrong = { board: 0, score: 0, turns: 0 };
const sorted = moves => JSON.stringify([...moves].sort((a, b) => a[0] - b[0]));
function report(kind, i, expected, got) {
    if (wrong[kind]++ < 2) console.log(`  ${kind} ${i}, ${boards[i].text}\n    game ${JSON.stringify(expected)}\n    rust ${JSON.stringify(got)}`);
}
boards.forEach((board, i) => {
    const got = answers[i];
    for (const key of Object.keys(board.next)) {
        if (JSON.stringify(board.next[key]) !== JSON.stringify(got.next[key])) report('board', i, { [key]: board.next[key] }, { [key]: got.next[key] });
    }
    if (Math.abs(board.score - got.score) > 0.02) report('score', i, board.score, got.score);
    if (sorted(board.moves) !== sorted(got.moves)) report('turns', i, sorted(board.moves), sorted(got.moves));
});
console.log(`${boards.length} boards from ${games} games. Different: ${wrong.board} boards, ${wrong.score} scores, ${wrong.turns} lists of turns.`);
process.exit(wrong.board || wrong.score || wrong.turns ? 1 : 0);
