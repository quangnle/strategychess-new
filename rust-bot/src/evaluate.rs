//! Scores a board. A port of ai-processor/search/evaluate.js and matchup.js with the
//! weights of weights.js; tools/test-taki-bot.js compares the scores.

use crate::board::{around, Cells, Tables};
use crate::state::*;

const KAPPA: f32 = 0.4;
//                            Base  Ranger Tanker Assassin Trezdin Trarex Taki  Ara    Nizza  Wizzi
pub const UNIT_VALUE: [f32; 10] = [100., 100., 85., 95., 150., 165., 150., 165., 135., 155.];
pub const BASE_VALUE: [f32; 8] = [0., 260., 460., 615., 735., 830., 905., 965.];
const BASE_REPAIR_DISCOUNT: f32 = 0.45;
const BASE_GUARD: f32 = 55.;

const DUEL_SCALE: f32 = 0.075;
const PROTECTION_SCALE: f32 = 0.18;
const ABILITY_SCALE: f32 = 0.45;
const POSITION_SCALE: f32 = 0.35;

const KITE: f32 = 130.;
const POKE: f32 = 95.;
const SLUG: f32 = 30.;
const DIVE: f32 = 120.;
const HELPLESS: f32 = 110.;
const DIVE_PENALTY_BONUS: f32 = 0.8;
const DIVE_STABLE_RANGED: f32 = 0.45;
const ENGAGEMENT_FALLOFF: f32 = 9.;

const APPROACH_CONTROL: f32 = 60.;
const THREAT: f32 = 26.;
const THREAT_LOW_HP: f32 = 55.;
const BASE_THREAT: f32 = 45.;
const KILLABLE: f32 = 70.;

const ADJACENCY_LOCK: f32 = 0.5;
const LOCK_VALUE: f32 = 34.;
const HEAL_POTENTIAL: f32 = 30.;
const SACRIFICE_POTENTIAL: f32 = 12.;
const SUICIDE_THREAT: f32 = 26.;
const BERSERK_PENDING: f32 = 25.;

const ADVANCE: f32 = 3.5;
const STANDOFF: f32 = 6.;
const TEMPO: f32 = 1.6;
const BASE_PROGRESS: f32 = 12.;
const BASE_PROGRESS_ROUND: f32 = 3.2;

/// Team 0's score minus team 1's
pub fn evaluate(t: &Tables, army: &Army, s: &State) -> f32 {
    let e = Eval::new(t, army, s);
    e.side(0) - e.side(1)
}

pub struct Eval<'a> {
    pub t: &'a Tables,
    pub army: &'a Army,
    pub s: &'a State,
    /// Living units of each team without the Base
    units: [List; 2],
    value: [f32; UNITS],
    pub escape: [f32; UNITS],
    pub nearest: [Option<usize>; UNITS],
    /// Path length from a unit to each enemy
    pub path: [[u8; UNITS]; UNITS],
}

#[derive(Default)]
struct List {
    items: [u8; UNITS],
    len: usize,
}

impl List {
    fn push(&mut self, i: usize) {
        self.items[self.len] = i as u8;
        self.len += 1;
    }
    fn iter(&self) -> impl Iterator<Item = usize> + '_ {
        self.items[..self.len].iter().map(|&i| i as usize)
    }
}

impl<'a> Eval<'a> {
    pub fn new(t: &'a Tables, army: &'a Army, s: &'a State) -> Self {
        let mut e = Eval {
            t,
            army,
            s,
            units: Default::default(),
            value: [0.; UNITS],
            escape: [0.; UNITS],
            nearest: [None; UNITS],
            path: [[0; UNITS]; UNITS],
        };
        let mut taken = [Cells::EMPTY; 2];
        for i in 0..UNITS {
            if !s.alive(i) {
                continue;
            }
            taken[army.team[i]].add(s.cell(i));
            if !army.is_base[i] {
                e.units[army.team[i]].push(i);
                let durability = s.hp[i] as f32 / army.max_hp[i] as f32;
                e.value[i] = UNIT_VALUE[army.kind[i]] * (KAPPA + (1. - KAPPA) * durability);
            }
        }
        let empty = Cells::ALL.minus(taken[0]).minus(taken[1]);
        for team in 0..2 {
            for n in 0..e.units[team].len {
                let i = e.units[team].items[n] as usize;
                e.measure_escape(i, team, empty);
                e.measure_paths(i, team, empty, &taken);
            }
        }
        e
    }

    /// How much of the room around a unit is further from its nearest enemy
    fn measure_escape(&mut self, i: usize, team: usize, empty: Cells) {
        let s = self.s;
        // min_by_key keeps the first of equals
        self.nearest[i] = self.units[team ^ 1].iter().min_by_key(|&j| s.dist(self.t, i, j));
        self.escape[i] = match self.nearest[i] {
            None => 1.,
            Some(near) => {
                let steps = s.steps(i);
                let room = self.t.diamond[steps][s.cell(i)].and(empty);
                let close = self.t.diamond[s.dist(self.t, i, near)][s.cell(near)];
                match room.count() {
                    0 => 0.,
                    free => room.minus(close).count() as f32 / free as f32,
                }
            }
        };
    }

    /// Cheapest paths over the board: an empty square costs 1, an ally 2, an enemy 5.
    /// A wave of squares goes out from the unit, one cost at a time.
    fn measure_paths(&mut self, i: usize, team: usize, empty: Cells, taken: &[Cells; 2]) {
        let s = self.s;
        let enemy_base = self.army.base[team ^ 1];
        if s.abilities[i] & AB_WIND_WALK != 0 {
            for j in 0..UNITS {
                if s.alive(j) {
                    self.path[i][j] = s.dist(self.t, i, j) as u8;
                }
            }
            return;
        }
        let mut seen = Cells::of(s.cell(i));
        let mut waves = [Cells::EMPTY; 8];
        waves[0] = seen.neighbours();
        let mut left = self.units[team ^ 1].len + s.alive(enemy_base) as usize;
        for d in 1..200usize {
            let back = |k: usize| if d >= k { waves[(d - k) % 8] } else { Cells::EMPTY };
            let foes = back(5).and(taken[team ^ 1]).minus(seen);
            let wave = back(1).and(empty).or(back(2).and(taken[team])).minus(seen).or(foes);
            seen = seen.or(wave);
            waves[d % 8] = wave.neighbours();
            if foes != Cells::EMPTY {
                for j in self.units[team ^ 1].iter().chain(s.alive(enemy_base).then_some(enemy_base)) {
                    if foes.has(s.cell(j)) {
                        self.path[i][j] = d as u8;
                        left -= 1;
                    }
                }
                if left == 0 {
                    break;
                }
            }
        }
    }

    fn duel(&self, a: usize, d: usize) -> f32 {
        let (s, army) = (self.s, self.army);
        let (range_a, range_d) = (army.range[a], army.range[d]);
        let mut speed_a = s.speed(a);
        let mut speed_d = s.speed(d);
        if s.abilities[a] & AB_LOCK != 0 {
            speed_d = 0;
        }
        if s.abilities[d] & AB_LOCK != 0 {
            speed_a = (speed_a - 2).max(0);
        }
        let escape = self.escape[a];
        if range_a == range_d {
            let most = army.max_hp[a].max(army.max_hp[d]) as f32;
            return SLUG * (s.hp[a] - s.hp[d]) as f32 / most * 2.;
        }
        match (range_a > range_d, speed_a > speed_d) {
            (true, true) => KITE * (0.35 + 0.65 * escape),
            (true, false) => -POKE * (0.6 - 0.5 * escape),
            (false, true) => {
                let mut gain = 1.;
                if s.abilities[d] & AB_ADJACENT_PENALTY != 0 {
                    gain += DIVE_PENALTY_BONUS;
                } else if range_d > 1 {
                    gain -= DIVE_STABLE_RANGED;
                }
                if s.abilities[a] & AB_WIND_WALK != 0 {
                    gain += 0.25;
                }
                DIVE * gain
            }
            (false, false) => -HELPLESS * (0.5 + 0.5 * (1. - escape)),
        }
    }

    fn side(&self, team: usize) -> f32 {
        let (t, s, army) = (self.t, self.s, self.army);
        let (mine, foes) = (&self.units[team], &self.units[team ^ 1]);
        let (my_base, enemy_base) = (army.base[team], army.base[team ^ 1]);
        let base_hp = s.hp[my_base].clamp(0, 7) as usize;

        // ---- units and Base
        let can_heal = |i: usize| s.abilities[i] & AB_HEAL != 0;
        let can_give = |i: usize| s.abilities[i] & AB_SACRIFICE != 0 && s.hp[i] > 1;
        let repair = if mine.iter().any(can_heal) { 1. } else if mine.iter().any(can_give) { 0.6 } else { 0. };
        let keep = 1. - repair * BASE_REPAIR_DISCOUNT;
        let mut material = BASE_VALUE[7] - (BASE_VALUE[7] - BASE_VALUE[base_hp]) * keep;
        for i in mine.iter() {
            let full = UNIT_VALUE[army.kind[i]];
            material += full - (full - self.value[i]) * keep;
        }

        // ---- who beats whom, nearby enemies counting more
        let mut duel = 0.;
        for a in mine.iter() {
            let reach = s.speed(a) as f32 / 2. + army.range[a] as f32;
            let (mut sum, mut weights) = (0., 0.);
            for d in foes.iter() {
                let w = 1. / (1. + (self.path[a][d] as f32 - reach).max(0.) / ENGAGEMENT_FALLOFF);
                sum += w * self.duel(a, d);
                weights += w;
            }
            if weights > 0. {
                duel += sum / weights;
            }
        }

        // ---- threats
        let threats_to = |cell: usize| {
            foes.iter().filter(|&e| s.ended & 1 << e == 0 && t.dist[s.cell(e)][cell] as usize <= s.steps(e) + army.range[e] as usize).count() as f32
        };
        let covers = |i: usize, cell: usize| t.dist[s.cell(i)][cell] <= army.range[i];
        let mut protection = 0.;
        if s.alive(my_base) {
            protection -= threats_to(s.cell(my_base)) * BASE_THREAT;
        }
        for v in mine.iter() {
            let threats = threats_to(s.cell(v));
            if threats == 0. {
                continue;
            }
            let importance = self.value[v] / 100.;
            protection -= threats * THREAT * importance;
            if s.hp[v] == 1 {
                protection -= THREAT_LOW_HP;
            }
            let (mut total, mut denied) = (0., 0.);
            for cell in around(s.cell(v)) {
                total += 1.;
                let who = s.occ[cell];
                if (who >= 0 && army.team[who as usize] == team) || mine.iter().any(|a| a != v && covers(a, cell)) {
                    denied += 1.;
                }
            }
            protection += denied / total * APPROACH_CONTROL * importance;
        }
        for e in foes.iter() {
            if s.hp[e] == 1 && mine.iter().any(|a| covers(a, s.cell(e))) {
                protection += KILLABLE;
            }
        }

        // ---- abilities
        let mut abilities = 0.;
        for e in foes.iter().chain(s.alive(enemy_base).then_some(enemy_base)) {
            if s.effects[e] & EF_ADJACENT_PENALTY != 0 {
                abilities += UNIT_VALUE[army.kind[e]] * ADJACENCY_LOCK;
            }
            if s.effects[e] & EF_LOCK != 0 {
                let needs_moving = if army.range[e] >= 3 { 1. } else { 0.5 } + s.speed(e) as f32 / 22.;
                abilities += LOCK_VALUE * needs_moving * (1 + s.lock_rounds[e]) as f32;
            }
        }
        let everyone = || mine.iter().chain(s.alive(my_base).then_some(my_base));
        let hurt_within = |i: usize, range: usize| {
            everyone().any(|j| s.hp[j] < army.max_hp[j] && s.dist(t, i, j) <= range)
        };
        for i in mine.iter() {
            if can_heal(i) && hurt_within(i, army.magic_range[i] as usize) {
                abilities += HEAL_POTENTIAL;
            }
            if can_give(i) && everyone().any(|j| j != i && s.hp[j] < army.max_hp[j] && s.dist(t, i, j) == 1) {
                abilities += SACRIFICE_POTENTIAL;
            }
            if s.abilities[i] & AB_SUICIDE != 0 && s.hp[i] == 1 {
                let net: i32 = blast(s, i).map(|j| if army.team[j] == team { -1 } else { 1 }).sum();
                abilities += net.max(0) as f32 * SUICIDE_THREAT;
            }
            if s.abilities[i] & AB_BERSERK != 0 && mine.len == 2 {
                abilities += BERSERK_PENDING;
            }
            if base_hp < 7 && base_hp > 0 {
                let range = if can_heal(i) { army.magic_range[i] as usize } else if can_give(i) { 1 } else { 0 };
                if range > 0 && s.dist(t, i, my_base) <= range {
                    abilities += BASE_GUARD;
                }
            }
        }

        // ---- position
        let mut position = s.move_points(army, team) as f32 / 2. * TEMPO;
        for i in mine.iter() {
            position -= ADVANCE * self.path[i][enemy_base].min(40) as f32 / 10.;
            if let (3.., Some(near)) = (army.range[i], self.nearest[i]) {
                position -= STANDOFF * s.dist(t, i, near).abs_diff(army.range[i] as usize) as f32 / 4.;
            }
        }

        // ---- damage to the enemy Base counts more as round 20 comes closer
        let damage = 7 - s.hp[enemy_base].max(0);
        let progress = damage as f32 * (BASE_PROGRESS + BASE_PROGRESS_ROUND * s.round as f32);

        material + duel * DUEL_SCALE + protection * PROTECTION_SCALE + abilities * ABILITY_SCALE + position * POSITION_SCALE + progress
    }
}

/// Everyone in the 8 squares around a unit
pub fn blast(s: &State, i: usize) -> impl Iterator<Item = usize> + '_ {
    let c = s.cell(i);
    (0..UNITS).filter(move |&j| j != i && s.alive(j) && touching(c, s.cell(j)))
}

pub fn touching(a: usize, b: usize) -> bool {
    use crate::board::COLS;
    (a / COLS).abs_diff(b / COLS) <= 1 && (a % COLS).abs_diff(b % COLS) <= 1
}
