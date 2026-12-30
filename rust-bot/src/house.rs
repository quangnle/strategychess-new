//! The House AI of the website, in Rust: only a sparring partner that is much faster
//! than the JavaScript one. It must play exactly like ai-processor/search/ (AI_VERSION 1),
//! so everything that can change a move is kept as it is there: scores in f64 added in the
//! same order, stable sorts, the hash and its collisions, and the count of boards.
//! tools/test-house-rust.js compares the two.

use crate::board::{around, Tables, CELLS, TABLES};
use crate::evaluate::{blast, Eval, BASE_VALUE, UNIT_VALUE};
use crate::moves::{Generator, Scored};
use crate::search::{can_kill, Answer};
use crate::state::*;
use std::sync::LazyLock;

const MATE: f64 = 1e6;
const MAX_PLY: usize = 64;
const SPOTS: usize = 10;
const KILL_PLIES: i32 = 3;
const KILL_MOVES: usize = 4;
const TABLE_BITS: u32 = 19;
/// A unit's history has one more place than the board: staying where it is
const PLACES: usize = CELLS + 1;

#[derive(Clone, Copy)]
pub struct Level {
    pub nodes: u64,
    pub depth: i32,
    pub expert: bool,
}

pub fn level(name: &str) -> Option<Level> {
    let level = |nodes, depth, expert| Some(Level { nodes, depth, expert });
    match name {
        "easy" => level(u64::MAX, 2, false),
        "medium" => level(150_000, 32, false),
        "hard" => level(500_000, 32, false),
        "expert" => level(750_000, 32, true),
        _ => None,
    }
}

type Key = (i32, i32);

struct Keys {
    place: Vec<Key>,
    hp: Vec<Key>,
    effects: Vec<Key>,
    speed: Vec<Key>,
    ended: Vec<Key>,
    round: Vec<Key>,
    side: Vec<Key>,
    lock: Vec<Key>,
    dash: Vec<Key>,
}

static KEYS: LazyLock<Keys> = LazyLock::new(|| {
    let mut s = 0x9E37_79B9u32;
    let mut next = || {
        s ^= s << 13;
        // JavaScript's >> keeps the sign
        s ^= (s as i32 >> 17) as u32;
        s ^= s << 5;
        s as i32
    };
    let mut table = |size: usize| (0..size).map(|_| (next(), next())).collect::<Vec<Key>>();
    // In the order of zobrist.js
    Keys {
        place: table(16 * PLACES),
        hp: table(16 * 10),
        effects: table(16 * 16),
        speed: table(16 * 16),
        ended: table(16),
        round: table(24),
        side: table(4),
        lock: table(16 * 4),
        dash: table(16 * 4),
    }
});

fn hash(s: &State, exact: bool) -> Key {
    let keys = &*KEYS;
    let mut h = (0, 0);
    let mut mix = |k: Key| h = (h.0 ^ k.0, h.1 ^ k.1);
    for i in 0..UNITS {
        mix(keys.place[i * PLACES + if s.alive(i) { s.cell(i) } else { CELLS }]);
        mix(keys.hp[i * 10 + s.hp[i].clamp(0, 9) as usize]);
        mix(keys.effects[i * 16 + (s.effects[i] & 15) as usize]);
        mix(keys.speed[i * 16 + s.speed_x2[i].clamp(0, 15) as usize]);
        if exact {
            mix(keys.lock[i * 4 + s.lock_rounds[i].min(3) as usize]);
            mix(keys.dash[i * 4 + s.dash_rounds[i].min(3) as usize]);
        }
        if s.ended & 1 << i != 0 {
            mix(keys.ended[i]);
        }
    }
    mix(keys.round[s.round.min(23) as usize]);
    mix(keys.side[s.current as usize]);
    mix(keys.side[2 + s.priority as usize]);
    h
}

#[derive(Clone, Copy, PartialEq)]
enum Bound {
    Exact,
    AtLeast,
    AtMost,
}

#[derive(Clone, Copy)]
struct Entry {
    score: f64,
    key: i32,
    m: Option<Move>,
    depth: i8,
    bound: Bound,
}

const NOTHING: Entry = Entry { score: 0., key: 0, m: None, depth: 0, bound: Bound::Exact };

pub struct House {
    table: Vec<Entry>,
    generator: Generator,
    lists: Vec<Vec<Scored>>,
    killers: [[Option<Move>; 2]; MAX_PLY],
    history: Vec<i32>,
    level: Level,
    nodes: u64,
    stopped: bool,
}

fn place_of(m: Move) -> usize {
    m.unit() * PLACES + if m.dest() == STAY { CELLS } else { m.dest() as usize }
}

fn quiet(m: Move) -> bool {
    m.act() == Act::None
}

impl House {
    pub fn new() -> House {
        House {
            table: vec![NOTHING; 1 << TABLE_BITS],
            generator: Generator::default(),
            lists: vec![vec![]; MAX_PLY],
            killers: [[None; 2]; MAX_PLY],
            history: vec![0; UNITS * PLACES],
            level: Level { nodes: 0, depth: 0, expert: false },
            nodes: 0,
            stopped: false,
        }
    }

    /// Nothing is remembered from earlier turns. The score is from the side to move.
    pub fn think(&mut self, army: &Army, s: &State, level: Level) -> Answer {
        self.table.fill(NOTHING);
        self.history.fill(0);
        self.killers = [[None; 2]; MAX_PLY];
        self.level = level;
        self.nodes = 0;
        self.stopped = false;

        let mut turns = vec![];
        self.list(army, s, &mut turns);
        let mut best = Answer { m: turns.first().map_or(Move::NONE, |x| x.m), score: 0., depth: 0, nodes: 0 };
        if turns.len() < 2 {
            return best;
        }
        let blue = s.current == 0;
        let sign = if blue { 1. } else { -1. };
        let mut scores: Vec<f64> = turns.iter().map(|x| x.score as f64 * sign).collect();
        for depth in 1..=level.depth {
            let mut order: Vec<usize> = (0..turns.len()).collect();
            order.sort_by(|&a, &b| (scores[b] * sign).total_cmp(&(scores[a] * sign)));
            if depth == 1 {
                scores.fill(0.);
            }
            let (mut alpha, mut beta) = (f64::NEG_INFINITY, f64::INFINITY);
            let mut top: Option<(f64, Move)> = None;
            for k in order {
                let mut next = *s;
                next.play(army, turns[k].m);
                let score = self.search(army, &next, depth - 1, alpha, beta, 1);
                if self.stopped {
                    break;
                }
                scores[k] = score;
                if top.is_none_or(|(t, _)| if blue { score > t } else { score < t }) {
                    top = Some((score, turns[k].m));
                }
                if blue {
                    alpha = alpha.max(score);
                } else {
                    beta = beta.min(score);
                }
            }
            if let Some((score, m)) = top {
                best.m = m;
                best.score = (score * sign) as f32;
                if !self.stopped {
                    best.depth = depth;
                }
            }
            if self.stopped || best.score.abs() > (MATE / 2.) as f32 {
                break;
            }
        }
        best.nodes = self.nodes;
        best
    }

    /// The JavaScript engine does not know that Wizzi can heal itself
    fn list(&mut self, army: &Army, s: &State, turns: &mut Vec<Scored>) {
        self.generator.list(&TABLES, army, s, SPOTS, turns);
        turns.retain(|x| x.m.act() != Act::Heal || x.m.target() != x.m.unit());
    }

    fn search(&mut self, army: &Army, s: &State, depth: i32, mut alpha: f64, mut beta: f64, ply: usize) -> f64 {
        if self.stopped {
            return 0.;
        }
        if self.nodes >= self.level.nodes {
            self.stopped = true;
            return 0.;
        }
        self.nodes += 1;
        if let Some(score) = finished(army, s, ply) {
            return score;
        }
        if depth <= 0 || ply >= MAX_PLY - 1 {
            return if self.level.expert { self.kills(army, s, alpha, beta, ply, KILL_PLIES) } else { evaluate(&TABLES, army, s) };
        }
        let blue = s.current == 0;
        let (first_alpha, first_beta) = (alpha, beta);

        let (low, key) = hash(s, self.level.expert);
        let slot = low as usize & ((1 << TABLE_BITS) - 1);
        let mut remembered = None;
        let found = self.table[slot];
        if found.key == key && key != 0 {
            remembered = found.m;
            if found.depth as i32 >= depth {
                match found.bound {
                    Bound::Exact => return found.score,
                    Bound::AtLeast => alpha = alpha.max(found.score),
                    Bound::AtMost => beta = beta.min(found.score),
                }
                if alpha >= beta {
                    return found.score;
                }
            }
        }

        let mut turns = std::mem::take(&mut self.lists[ply]);
        self.list(army, s, &mut turns);
        let [first, second] = self.killers[ply];
        // Sums stay below 2^31 only without the history, so they are made in 64 bits
        let mut order: Vec<(i64, Move)> = turns
            .iter()
            .map(|x| {
                let bonus = match Some(x.m) {
                    m if m == remembered => 1_000_000_000,
                    m if m == first => 5_000_000,
                    m if m == second => 4_000_000,
                    _ => 0,
                };
                (x.score as i64 + bonus + self.history[place_of(x.m)] as i64, x.m)
            })
            .collect();
        self.lists[ply] = turns;
        order.sort_by_key(|x| std::cmp::Reverse(x.0));

        let mut best = if blue { f64::NEG_INFINITY } else { f64::INFINITY };
        let mut best_move = None;
        for (k, &(_, m)) in order.iter().enumerate() {
            let mut next = *s;
            next.play(army, m);
            let less = if depth >= 3 && k >= 4 && quiet(m) { if k >= 10 { 2 } else { 1 } } else { 0 };
            let mut score = self.search(army, &next, depth - 1 - less, alpha, beta, ply + 1);
            if less > 0 && !self.stopped && if blue { score > alpha } else { score < beta } {
                score = self.search(army, &next, depth - 1, alpha, beta, ply + 1);
            }
            if self.stopped {
                return best;
            }
            if if blue { score > best } else { score < best } {
                best = score;
                best_move = Some(m);
            }
            if blue {
                alpha = alpha.max(best);
            } else {
                beta = beta.min(best);
            }
            if alpha >= beta {
                if quiet(m) {
                    if self.killers[ply][0] != Some(m) {
                        self.killers[ply][1] = self.killers[ply][0];
                        self.killers[ply][0] = Some(m);
                    }
                    let worth = &mut self.history[place_of(m)];
                    *worth = worth.wrapping_add(depth * depth);
                }
                break;
            }
        }

        let old = &mut self.table[slot];
        // Everything in the table is from this turn, so only the depth decides
        if old.key == 0 || old.depth as i32 <= depth {
            let bound = if best <= first_alpha { Bound::AtMost } else if best >= first_beta { Bound::AtLeast } else { Bound::Exact };
            *old = Entry { score: best, key, m: best_move, depth: depth as i8, bound };
        }
        best
    }

    fn kills(&mut self, army: &Army, s: &State, mut alpha: f64, mut beta: f64, ply: usize, left: i32) -> f64 {
        if let Some(score) = finished(army, s, ply) {
            return score;
        }
        let mut best = evaluate(&TABLES, army, s);
        if left == 0 || ply >= MAX_PLY - 1 || !can_kill(&TABLES, army, s) {
            return best;
        }
        let blue = s.current == 0;
        if blue {
            alpha = alpha.max(best);
        } else {
            beta = beta.min(best);
        }
        if alpha >= beta {
            return best;
        }
        let mut turns = std::mem::take(&mut self.lists[ply]);
        self.list(army, s, &mut turns);
        turns.retain(|x| x.m.act() == Act::Attack && s.hp[x.m.target()] == 1);
        turns.sort_by_key(|x| -x.score);
        turns.truncate(KILL_MOVES);
        for x in &turns {
            self.nodes += 1;
            let mut next = *s;
            next.play(army, x.m);
            let score = self.kills(army, &next, alpha, beta, ply + 1, left - 1);
            if blue {
                best = best.max(score);
                alpha = alpha.max(best);
            } else {
                best = best.min(score);
                beta = beta.min(best);
            }
            if alpha >= beta {
                break;
            }
        }
        self.lists[ply] = turns;
        best
    }
}

/// Scores are always blue's here
fn finished(army: &Army, s: &State, ply: usize) -> Option<f64> {
    match s.outcome(army) {
        Outcome::Ongoing => None,
        Outcome::Draw => Some(0.),
        Outcome::Win(0) => Some(MATE - ply as f64),
        Outcome::Win(_) => Some(ply as f64 - MATE),
    }
}

/// evaluate.rs in f64, with every sum in the order of evaluate.js. A last digit that
/// differs can already change a move.
fn evaluate(t: &Tables, army: &Army, s: &State) -> f64 {
    let e = Eval::new(t, army, s);
    side(&e, 0) - side(&e, 1)
}

fn duel(e: &Eval, a: usize, d: usize) -> f64 {
    let (s, army) = (e.s, e.army);
    let (range_a, range_d) = (army.range[a], army.range[d]);
    let mut speed_a = s.speed(a);
    let mut speed_d = s.speed(d);
    if s.abilities[a] & AB_LOCK != 0 {
        speed_d = 0;
    }
    if s.abilities[d] & AB_LOCK != 0 {
        speed_a = (speed_a - 2).max(0);
    }
    let escape = e.escape[a] as f64;
    if range_a == range_d {
        let edge = (s.hp[a] - s.hp[d]) as f64 / army.max_hp[a].max(army.max_hp[d]) as f64;
        return 30. * edge * 2.;
    }
    match (range_a > range_d, speed_a > speed_d) {
        (true, true) => 130. * (0.35 + 0.65 * escape),
        (true, false) => -95. * (0.6 - 0.5 * escape),
        (false, true) => {
            let mut gain = 1.;
            if s.abilities[d] & AB_ADJACENT_PENALTY != 0 {
                gain += 0.8;
            } else if range_d > 1 {
                gain -= 0.45;
            }
            if s.abilities[a] & AB_WIND_WALK != 0 {
                gain += 0.25;
            }
            120. * gain
        }
        (false, false) => -110. * (0.5 + 0.5 * (1. - escape)),
    }
}

fn side(e: &Eval, team: usize) -> f64 {
    let (t, s, army) = (e.t, e.s, e.army);
    let (my_base, enemy_base) = (army.base[team], army.base[team ^ 1]);
    let worth = |i: usize| UNIT_VALUE[army.kind[i]] as f64;
    // JavaScript keeps these in a Float32Array
    let value = |i: usize| (worth(i) * (0.4 + (1. - 0.4) * s.hp[i] as f64 / army.max_hp[i] as f64)) as f32 as f64;
    let mine = || (0..UNITS).filter(move |&i| army.team[i] == team && s.alive(i));
    let foes = || (0..UNITS).filter(move |&i| army.team[i] != team && s.alive(i));
    let soldier = |i: &usize| !army.is_base[*i];
    let can_heal = |i: usize| s.abilities[i] & AB_HEAL != 0;
    let can_give = |i: usize| s.abilities[i] & AB_SACRIFICE != 0 && s.hp[i] > 1;
    let hurt = |i: usize| s.hp[i] < army.max_hp[i];

    let repair = if mine().any(can_heal) { 1. } else if mine().any(can_give) { 0.6 } else { 0. };
    let keep = 1. - repair * 0.45;
    let base_hp = s.hp[my_base].clamp(0, 7) as usize;

    let mut material = 0.;
    for i in mine().filter(soldier) {
        material += worth(i) - (worth(i) - value(i)) * keep;
    }
    let base_full = BASE_VALUE[7] as f64;
    material += base_full - (base_full - BASE_VALUE[base_hp] as f64) * keep;

    let mut duels = 0.;
    for a in mine().filter(soldier) {
        let (mut sum, mut weights) = (0., 0.);
        let reach = s.speed(a) as f64 / 2. + army.range[a] as f64;
        for d in foes().filter(soldier) {
            let w = 1. / (1. + (e.path[a][d] as f64 - reach).max(0.) / 9.);
            sum += w * duel(e, a, d);
            weights += w;
        }
        if weights > 0. {
            duels += sum / weights;
        }
    }

    let covers = |i: usize, cell: usize| t.dist[s.cell(i)][cell] <= army.range[i];
    let mut protection = 0.;
    for v in mine() {
        let cell = s.cell(v);
        let threats = foes()
            .filter(soldier)
            .filter(|&x| s.ended & 1 << x == 0 && t.dist[s.cell(x)][cell] as usize <= s.steps(x) + army.range[x] as usize)
            .count() as f64;
        if threats == 0. {
            continue;
        }
        if army.is_base[v] {
            protection -= threats * 45.;
            continue;
        }
        let importance = value(v) / 100.;
        protection -= threats * 26. * importance;
        if s.hp[v] == 1 {
            protection -= 55.;
        }
        let (mut total, mut denied) = (0., 0.);
        for near in around(cell) {
            total += 1.;
            let who = s.occ[near];
            if (who >= 0 && army.team[who as usize] == team) || mine().any(|a| a != v && covers(a, near)) {
                denied += 1.;
            }
        }
        protection += denied / total * 60. * importance;
    }
    for x in foes().filter(soldier) {
        if s.hp[x] == 1 && mine().any(|a| covers(a, s.cell(x))) {
            protection += 70.;
        }
    }

    let mut abilities = 0.;
    for x in foes() {
        if s.effects[x] & EF_ADJACENT_PENALTY != 0 {
            abilities += worth(x) * 0.5;
        }
        if s.effects[x] & EF_LOCK != 0 {
            let needs_moving = if army.range[x] >= 3 { 1. } else { 0.5 } + s.speed(x) as f64 / 22.;
            abilities += 34. * needs_moving * (1 + s.lock_rounds[x]) as f64;
        }
    }
    for i in mine() {
        if can_heal(i) && mine().any(|j| hurt(j) && s.dist(t, i, j) <= army.magic_range[i] as usize) {
            abilities += 30.;
        }
        if can_give(i) && mine().any(|j| j != i && hurt(j) && s.dist(t, i, j) == 1) {
            abilities += 12.;
        }
        if s.abilities[i] & AB_SUICIDE != 0 && s.hp[i] == 1 {
            let net: i32 = blast(s, i).map(|j| if army.team[j] == team { -1 } else { 1 }).sum();
            if net > 0 {
                abilities += net as f64 * 26.;
            }
        }
        if s.abilities[i] & AB_BERSERK != 0 && mine().filter(soldier).count() == 2 {
            abilities += 25.;
        }
    }
    if base_hp < 7 && repair > 0. {
        for i in mine().filter(soldier) {
            let range = if can_heal(i) { army.magic_range[i] as usize } else if can_give(i) { 1 } else { continue };
            if s.dist(t, i, my_base) <= range {
                abilities += 55.;
            }
        }
    }

    let mut position = 0.;
    for i in mine().filter(soldier) {
        position -= 3.5 * e.path[i][enemy_base].min(40) as f64 / 10.;
        if let (3.., Some(near)) = (army.range[i], e.nearest[i]) {
            position -= 6. * s.dist(t, i, near).abs_diff(army.range[i] as usize) as f64 / 4.;
        }
    }
    position += s.move_points(army, team) as f64 / 2. * 1.6;

    let damage = (7 - s.hp[enemy_base].max(0)) as f64;
    let progress = damage * (12. + 3.2 * s.round as f64);

    material + duels * 0.075 + protection * 0.18 + abilities * 0.45 + position * 0.35 + progress
}
