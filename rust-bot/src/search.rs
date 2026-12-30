//! Alpha-beta search on several threads.
//!
//! One side can have several turns in a row here, so the sign of a score only flips when
//! the turn really passes to the other side: see `after`. Scores are always seen from the
//! side to move.

use crate::board::{Tables, TABLES};
use crate::moves::{Generator, Scored, ALL_SQUARES};
use crate::network;
use crate::state::*;
use crate::table::{hash, Bound, Found, Table};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

const MATE: i32 = 16_000_000;
const SURE: i32 = MATE - 1000;
const INFINITE: i32 = MATE + 1;
/// Points of the evaluation per unit of search score
const SCALE: f32 = 32.;
const MAX_PLY: usize = 60;
/// After the last ply only killing blows are followed, this many in a row
const KILL_PLIES: i32 = 3;
const KILL_SQUARES: usize = 10;
const EVAL_BITS: u32 = 16;
/// From this depth on, threads tell each other which turns they are searching
const SHARE_DEPTH: i32 = 3;
const BUSY_BITS: u32 = 14;

/// The turns being searched right now. A thread leaves a turn that another one is
/// searching for later, when the answer is probably in the table already. Without this
/// all threads would do the same work.
struct Busy(Vec<AtomicU64>);

impl Busy {
    fn new() -> Busy {
        Busy((0..1 << BUSY_BITS).map(|_| AtomicU64::new(0)).collect())
    }
    fn id(key: u64, m: Move) -> u64 {
        (key ^ m.0 as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
    }
    fn slot(&self, id: u64) -> &AtomicU64 {
        &self.0[(id >> (64 - BUSY_BITS)) as usize]
    }
    fn has(&self, id: u64) -> bool {
        self.slot(id).load(Relaxed) == id
    }
    fn start(&self, id: u64) {
        self.slot(id).store(id, Relaxed);
    }
    fn finish(&self, id: u64) {
        let _ = self.slot(id).compare_exchange(id, 0, Relaxed, Relaxed);
    }
}

#[derive(Clone, Copy)]
pub struct Limits {
    pub time: Duration,
    pub nodes: u64,
    pub depth: i32,
    pub threads: usize,
    /// Squares looked at per unit: for the turn being played, and further ahead
    pub root_squares: usize,
    pub squares: usize,
}

impl Default for Limits {
    fn default() -> Self {
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
        Limits { time: Duration::from_secs(12), nodes: u64::MAX, depth: 50, threads, root_squares: ALL_SQUARES, squares: 10 }
    }
}

pub struct Answer {
    pub m: Move,
    /// From the side to move, in the points of the evaluation
    pub score: f32,
    pub depth: i32,
    pub nodes: u64,
}

pub struct Engine {
    table: Table,
    turn: u8,
    ids: Vec<String>,
}

impl Engine {
    pub fn new(table_bits: u32) -> Engine {
        Engine { table: Table::new(table_bits), turn: 0, ids: vec![] }
    }

    pub fn forget(&mut self) {
        self.table.clear();
        self.turn = 0;
    }

    /// `stop` ends the search early
    pub fn think(&mut self, army: &Army, s: &State, limits: Limits, stop: &AtomicBool) -> Answer {
        // What was learned stays useful for the whole match, but not for other armies
        if self.ids != army.ids {
            self.forget();
            self.ids = army.ids.clone();
        }
        self.turn = self.turn.wrapping_add(1);
        let nodes = AtomicU64::new(0);
        let done = AtomicBool::new(false);
        let busy = Busy::new();
        let deadline = Instant::now() + limits.time;
        let worker = || Worker {
            army,
            t: &TABLES,
            table: &self.table,
            turn: self.turn,
            limits,
            deadline,
            stop,
            done: &done,
            busy: &busy,
            total: &nodes,
            nodes: 0,
            stopped: false,
            generator: Generator::default(),
            lists: vec![vec![]; MAX_PLY + 1],
            killers: [[Move::NONE; 2]; MAX_PLY + 1],
            history: Box::new([[0; 256]; UNITS]),
            evals: vec![(0, 0); 1 << EVAL_BITS],
        };
        let mut answers: Vec<Answer> = std::thread::scope(|scope| {
            let helpers: Vec<_> = (1..limits.threads).map(|_| scope.spawn({ let worker = &worker; move || worker().deepen(s) })).collect();
            let first = worker().deepen(s);
            done.store(true, Relaxed);
            std::iter::once(first).chain(helpers.into_iter().map(|h| h.join().expect("search thread"))).collect()
        });
        // The first thread answers, unless another one got further
        let best = (0..answers.len()).rev().max_by_key(|&k| answers[k].depth).unwrap_or(0);
        let mut answer = answers.swap_remove(best);
        answer.nodes = nodes.load(Relaxed);
        answer
    }
}

struct Worker<'a> {
    army: &'a Army,
    t: &'a Tables,
    table: &'a Table,
    turn: u8,
    limits: Limits,
    deadline: Instant,
    stop: &'a AtomicBool,
    done: &'a AtomicBool,
    busy: &'a Busy,
    total: &'a AtomicU64,
    nodes: u64,
    stopped: bool,
    generator: Generator,
    lists: Vec<Vec<Scored>>,
    killers: [[Move; 2]; MAX_PLY + 1],
    history: Box<[[i32; 256]; UNITS]>,
    evals: Vec<(u64, i32)>,
}

impl Worker<'_> {
    /// Searches 1 turn ahead, then 2, then 3... until time is up
    fn deepen(mut self, s: &State) -> Answer {
        let mut turns = vec![];
        self.generator.list(self.t, self.army, s, self.limits.root_squares, &mut turns);
        turns.sort_by_key(|x| -x.score);
        let mut best = Answer { m: turns.first().map_or(Move::NONE, |x| x.m), score: 0., depth: 0, nodes: 0 };
        if turns.len() < 2 {
            return best;
        }
        let key = hash(s);
        for depth in 1..=self.limits.depth {
            let mut alpha = -INFINITE;
            let mut top = None;
            let mut later = vec![];
            let mut n = 0;
            while n < turns.len() + later.len() {
                let first_time = n < turns.len();
                let k = if first_time { n } else { later[n - turns.len()] };
                n += 1;
                let id = Busy::id(key, turns[k].m);
                let share = depth >= SHARE_DEPTH && k > 0;
                if share && first_time && self.busy.has(id) {
                    later.push(k);
                    continue;
                }
                if share {
                    self.busy.start(id);
                }
                let mut next = *s;
                next.play(self.army, turns[k].m);
                let score = self.try_move(s, &next, turns[k].m, depth, alpha, INFINITE, 0, k);
                if share {
                    self.busy.finish(id);
                }
                if self.stopped {
                    break;
                }
                if score > alpha {
                    alpha = score;
                    top = Some(k);
                }
            }
            // The best turn so far goes first next time, so a broken-off depth still helps
            if let Some(k) = top {
                turns[..=k].rotate_right(1);
                best.m = turns[0].m;
                best.score = alpha as f32 / SCALE;
            }
            if self.stopped {
                break;
            }
            best.depth = depth;
            if alpha.abs() > SURE {
                break;
            }
        }
        self.total.fetch_add(self.nodes, Relaxed);
        best
    }

    fn out_of_time(&mut self) -> bool {
        if !self.stopped && self.nodes % 512 == 0 {
            self.stopped = self.stop.load(Relaxed) || self.done.load(Relaxed) || Instant::now() >= self.deadline;
        }
        self.stopped = self.stopped || self.nodes >= self.limits.nodes;
        self.stopped
    }

    /// The score of `next`, seen from the side to move in `s`
    fn after(&mut self, s: &State, next: &State, depth: i32, alpha: i32, beta: i32, ply: usize) -> i32 {
        if next.current == s.current {
            self.search(next, depth, alpha, beta, ply)
        } else {
            -self.search(next, depth, -beta, -alpha, ply)
        }
    }

    /// The first turn is searched fully. The others are first asked a cheaper question,
    /// "are you better than the best so far?", and searched again only if they are.
    fn try_move(&mut self, s: &State, next: &State, m: Move, depth: i32, alpha: i32, beta: i32, ply: usize, k: usize) -> i32 {
        if k == 0 {
            return self.after(s, next, depth - 1, alpha, beta, ply + 1);
        }
        let quiet = m.act() == Act::None;
        let less = match k {
            _ if !quiet || depth < 3 => 0,
            0..4 => 0,
            4..10 => 1,
            10..30 => 2,
            _ => 3,
        };
        let less = less.min(depth - 2).max(0);
        let mut score = self.after(s, next, depth - 1 - less, alpha, alpha + 1, ply + 1);
        if less > 0 && score > alpha && !self.stopped {
            score = self.after(s, next, depth - 1, alpha, alpha + 1, ply + 1);
        }
        if score > alpha && score < beta && !self.stopped {
            score = self.after(s, next, depth - 1, alpha, beta, ply + 1);
        }
        score
    }

    fn search(&mut self, s: &State, depth: i32, mut alpha: i32, beta: i32, ply: usize) -> i32 {
        self.nodes += 1;
        if self.out_of_time() {
            return 0;
        }
        if let Some(score) = self.finished(s, ply) {
            return score;
        }
        if depth <= 0 || ply >= MAX_PLY {
            return self.kills(s, alpha, beta, ply, KILL_PLIES);
        }

        let key = hash(s);
        let mut remembered = Move::NONE;
        if let Some(found) = self.table.get(key) {
            remembered = found.m;
            if found.depth >= depth {
                // Wins are stored as "so many turns from here"
                let score = if found.score > SURE { found.score - ply as i32 } else if found.score < -SURE { found.score + ply as i32 } else { found.score };
                match found.bound {
                    Bound::Exact => return score,
                    Bound::AtLeast if score >= beta => return score,
                    Bound::AtMost if score <= alpha => return score,
                    _ => {}
                }
            }
        }

        let mut turns = std::mem::take(&mut self.lists[ply]);
        self.generator.list(self.t, self.army, s, self.limits.squares, &mut turns);
        for x in turns.iter_mut() {
            x.score += self.history[x.m.unit()][x.m.dest() as usize];
            if x.m == remembered {
                x.score += 1_000_000_000;
            } else if x.m == self.killers[ply][0] {
                x.score += 5_000_000;
            } else if x.m == self.killers[ply][1] {
                x.score += 4_000_000;
            }
        }

        let first_alpha = alpha;
        let mut best = -INFINITE;
        let mut best_move = Move::NONE;
        let mut later = vec![];
        let mut n = 0;
        while n < turns.len() + later.len() {
            let first_time = n < turns.len();
            let k = if first_time { n } else { later[n - turns.len()] };
            n += 1;
            if first_time {
                // Most lists are cut short, so the next best is picked instead of sorting all
                let top = (k..turns.len()).max_by_key(|&j| (turns[j].score, std::cmp::Reverse(j))).unwrap_or(k);
                turns.swap(k, top);
            }
            let m = turns[k].m;
            let id = Busy::id(key, m);
            let share = depth >= SHARE_DEPTH && k > 0;
            if share && first_time && self.busy.has(id) {
                later.push(k);
                continue;
            }
            if share {
                self.busy.start(id);
            }
            let mut next = *s;
            next.play(self.army, m);
            let score = self.try_move(s, &next, m, depth, alpha, beta, ply, k);
            if share {
                self.busy.finish(id);
            }
            if self.stopped {
                break;
            }
            if score > best {
                best = score;
                best_move = m;
            }
            alpha = alpha.max(score);
            if alpha >= beta {
                if m.act() == Act::None {
                    if self.killers[ply][0] != m {
                        self.killers[ply][1] = self.killers[ply][0];
                        self.killers[ply][0] = m;
                    }
                    let worth = &mut self.history[m.unit()][m.dest() as usize];
                    *worth = (*worth + depth * depth).min(1_000_000);
                }
                break;
            }
        }
        self.lists[ply] = turns;
        if self.stopped {
            return 0;
        }
        let bound = if best <= first_alpha { Bound::AtMost } else if best >= beta { Bound::AtLeast } else { Bound::Exact };
        let score = if best > SURE { best + ply as i32 } else if best < -SURE { best - ply as i32 } else { best };
        self.table.put(key, self.turn, Found { m: best_move, score, depth, bound });
        best
    }

    /// A win sooner is better than a win later
    fn finished(&self, s: &State, ply: usize) -> Option<i32> {
        match s.outcome(self.army) {
            Outcome::Ongoing => None,
            Outcome::Draw => Some(0),
            Outcome::Win(team) if team == s.current as usize => Some(MATE - ply as i32),
            Outcome::Win(_) => Some(ply as i32 - MATE),
        }
    }

    /// Scoring a board where a unit is about to die would be wrong, so killing blows are
    /// played out first. The side to move may also decline them.
    fn kills(&mut self, s: &State, mut alpha: i32, beta: i32, ply: usize, left: i32) -> i32 {
        let mut best = self.score(s);
        if best >= beta || left == 0 || ply >= MAX_PLY || !can_kill(self.t, self.army, s) {
            return best;
        }
        alpha = alpha.max(best);
        let mut turns = std::mem::take(&mut self.lists[ply]);
        self.generator.list(self.t, self.army, s, KILL_SQUARES, &mut turns);
        turns.retain(|x| x.m.act() == Act::Attack && s.hp[x.m.target()] == 1);
        turns.sort_unstable_by_key(|x| -x.score);
        turns.truncate(6);
        for x in &turns {
            self.nodes += 1;
            let mut next = *s;
            next.play(self.army, x.m);
            let score = match self.finished(&next, ply + 1) {
                Some(score) if next.current == s.current => score,
                Some(score) => -score,
                None if next.current == s.current => self.kills(&next, alpha, beta, ply + 1, left - 1),
                None => -self.kills(&next, -beta, -alpha, ply + 1, left - 1),
            };
            best = best.max(score);
            alpha = alpha.max(score);
            if alpha >= beta {
                break;
            }
        }
        self.lists[ply] = turns;
        best
    }

    fn score(&mut self, s: &State) -> i32 {
        let key = hash(s);
        let slot = key as usize & ((1 << EVAL_BITS) - 1);
        if self.evals[slot].0 != key {
            self.evals[slot] = (key, (network::score(self.t, self.army, s) * SCALE) as i32);
        }
        self.evals[slot].1
    }
}

/// Could the side to move finish off somebody? Ignores what stands in the way.
pub fn can_kill(t: &Tables, army: &Army, s: &State) -> bool {
    let team = s.current as usize;
    (0..UNITS).any(|v| {
        s.hp[v] == 1
            && army.team[v] != team
            && (0..UNITS).any(|i| {
                army.team[i] == team
                    && s.alive(i)
                    && !army.is_base[i]
                    && s.ended & 1 << i == 0
                    && s.dist(t, i, v) <= s.steps(i) + army.range[i] as usize
            })
    })
}
