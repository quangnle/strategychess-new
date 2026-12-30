//! Lists the turns worth searching.
//!
//! A unit can often reach 30 squares, but most of them mean the same. Squares where a
//! unit can hit, be hit, support and block the same units are grouped, and one per group
//! is kept: the idea of ai-processor/search/move-gen.js. `limit` is how many squares per
//! unit survive; with ALL_SQUARES nothing is dropped.

use crate::board::{Tables, COLS};
use crate::evaluate::touching;
use crate::state::*;

pub const ALL_SQUARES: usize = usize::MAX;

const KILL: i32 = 100000;
const BASE_HIT: i32 = 40000;
const ATTACK: i32 = 10000;
const PIN: i32 = 3000;
const SUPPORT: i32 = 2000;
const GUARD: i32 = 800;
const SAFE: i32 = 300;

#[derive(Clone, Copy)]
pub struct Scored {
    pub m: Move,
    pub score: i32,
}

/// What a unit standing on `cell` could do and suffer. The masks have one bit per unit.
#[derive(Clone, Copy)]
struct Spot {
    cell: u8,
    home: bool,
    rank: i32,
    hits: u16,
    threats: u16,
    pins: u16,
    supports: u16,
    guards: u16,
    walls: u16,
    silenced: bool,
    corridor: u8,
}

impl Spot {
    fn same_group(&self, o: &Spot) -> bool {
        self.hits == o.hits
            && self.threats == o.threats
            && self.pins == o.pins
            && self.supports == o.supports
            && self.guards == o.guards
            && self.walls == o.walls
            && self.silenced == o.silenced
            && self.corridor == o.corridor
    }
}

#[derive(Default)]
pub struct Generator {
    spots: Vec<Spot>,
    taken: Vec<bool>,
}

impl Generator {
    pub fn list(&mut self, t: &Tables, army: &Army, s: &State, limit: usize, out: &mut Vec<Scored>) {
        out.clear();
        let team = s.current as usize;
        let ready = |i: usize| army.team[i] == team && s.alive(i) && !army.is_base[i] && s.ended & 1 << i == 0;
        for i in (0..UNITS).filter(|&i| ready(i)) {
            self.find_spots(t, army, s, i, limit);
            for spot in &self.spots {
                actions_at(t, army, s, i, spot, out);
            }
        }
        // Nobody can do anything: end one unit's turn so the round goes on
        if out.is_empty() {
            if let Some(i) = (0..UNITS).find(|&i| ready(i)) {
                out.push(Scored { m: Move::new(i, STAY, Act::Pass, 0), score: 0 });
            }
        }
    }

    fn find_spots(&mut self, t: &Tables, army: &Army, s: &State, i: usize, limit: usize) {
        self.spots.clear();
        let grouped = limit != ALL_SQUARES;
        let spots = &mut self.spots;
        let mut look = |cell: usize| {
            let spot = spot_at(t, army, s, i, cell);
            if grouped {
                if let Some(old) = spots.iter_mut().find(|old| old.same_group(&spot)) {
                    if spot.rank > old.rank {
                        *old = spot;
                    }
                    return;
                }
            }
            spots.push(spot);
        };
        look(s.cell(i));
        if s.effects[i] & EF_LOCK == 0 {
            s.reachable(army, i, look);
        }
        if self.spots.len() > limit {
            self.keep_best(limit);
        }
    }

    /// At least one spot of every tactical kind, then the highest ranked
    fn keep_best(&mut self, limit: usize) {
        self.taken.clear();
        self.taken.resize(self.spots.len(), false);
        let mut kept = Vec::with_capacity(limit);
        let kinds: [fn(&Spot) -> bool; 10] = [
            |s| s.hits != 0,
            |s| s.pins != 0,
            |s| s.supports != 0,
            |s| s.guards != 0,
            |s| s.walls != 0,
            |s| s.corridor == 2,
            |s| s.corridor == 1,
            |s| s.threats == 0,
            |s| s.home,
            |_| true,
        ];
        let any = kinds[9];
        for kind in kinds.into_iter().chain(std::iter::repeat(any)) {
            if kept.len() >= limit {
                break;
            }
            let mut best: Option<usize> = None;
            for (k, spot) in self.spots.iter().enumerate() {
                if !self.taken[k] && kind(spot) && best.is_none_or(|b| spot.rank > self.spots[b].rank) {
                    best = Some(k);
                }
            }
            if let Some(k) = best {
                self.taken[k] = true;
                kept.push(self.spots[k]);
            }
        }
        self.spots.clear();
        self.spots.extend(kept);
    }
}

fn spot_at(t: &Tables, army: &Army, s: &State, i: usize, cell: usize) -> Spot {
    let team = army.team[i];
    let home = s.cell(i);
    let near = &t.dist[cell];
    let can_give = s.abilities[i] & AB_SACRIFICE != 0 && s.hp[i] > 1;
    let can_heal = s.abilities[i] & AB_HEAL != 0;
    let mut spot = Spot {
        cell: cell as u8,
        home: cell == home,
        rank: 0,
        hits: 0,
        threats: 0,
        pins: 0,
        supports: 0,
        guards: 0,
        walls: 0,
        silenced: s.effects[i] & EF_ADJACENT_PENALTY != 0,
        corridor: 0,
    };
    let my_base = army.base[team];
    let base_cell = s.cell(my_base);
    for j in 0..UNITS {
        if !s.alive(j) || j == i {
            continue;
        }
        let bit = 1u16 << j;
        let d = near[s.cell(j)] as usize;
        if army.team[j] == team {
            if d == 1 {
                spot.guards |= bit;
            }
            if s.hp[j] < army.max_hp[j] && ((can_heal && d <= army.magic_range[i] as usize) || (can_give && d == 1)) {
                spot.supports |= bit;
            }
            if s.abilities[i] & s.abilities[j] & AB_BARRIER != 0 {
                if let Some(middle) = barrier_square(cell, s.cell(j)) {
                    if s.occ[middle] < 0 || middle == home {
                        spot.walls |= bit;
                    }
                }
            }
            continue;
        }
        if d <= army.range[i] as usize {
            spot.hits |= bit;
        }
        if d == 1 {
            if s.abilities[j] & AB_ADJACENT_PENALTY != 0 {
                spot.pins |= bit;
            }
            if s.abilities[i] & AB_ADJACENT_PENALTY != 0 {
                spot.silenced = true;
            }
        }
        if !army.is_base[j] {
            if s.ended & bit == 0 && d <= s.steps(j) + army.range[j] as usize {
                spot.threats |= bit;
            }
            // On a shortest way from this enemy to my Base
            if d + near[base_cell] as usize == t.dist[s.cell(j)][base_cell] as usize {
                spot.corridor = (spot.corridor + 1).min(2);
            }
        }
    }
    if spot.silenced {
        spot.hits = 0;
    }
    let n = |mask: u16| mask.count_ones() as i32;
    spot.rank = n(spot.hits) * 40 + n(spot.pins) * 30 + n(spot.supports) * 20 + n(spot.guards) * 12 + spot.corridor as i32 * 10
        - n(spot.threats) * 25
        - spot.silenced as i32 * 35
        + spot.home as i32 * 2;
    spot
}

fn actions_at(t: &Tables, army: &Army, s: &State, i: usize, spot: &Spot, out: &mut Vec<Scored>) {
    let cell = spot.cell as usize;
    let dest = if spot.home { STAY } else { spot.cell };
    let team = army.team[i];
    let mut place = spot.pins.count_ones() as i32 * PIN - spot.threats.count_ones() as i32 * 120;
    if spot.guards != 0 {
        place += GUARD;
    }
    if spot.threats == 0 {
        place += SAFE;
    }
    let before = out.len();
    let mut add = |act: Act, target: usize, score: i32| out.push(Scored { m: Move::new(i, dest, act, target), score });

    for j in bits(spot.hits) {
        let mut score = place + ATTACK + 200 - army.max_hp[j] as i32 * 10;
        if s.hp[j] == 1 {
            score += KILL;
        }
        if army.is_base[j] {
            score += BASE_HIT + (8 - s.hp[j] as i32) * 500;
        }
        add(Act::Attack, j, score);
    }
    for j in bits(spot.supports) {
        let d = t.dist[cell][s.cell(j)];
        let missing = (army.max_hp[j] - s.hp[j]) as i32;
        if s.abilities[i] & AB_HEAL != 0 && d <= army.magic_range[i] {
            add(Act::Heal, j, place + SUPPORT + missing * 150);
        }
        if s.abilities[i] & AB_SACRIFICE != 0 && s.hp[i] > 1 && d == 1 {
            add(Act::Sacrifice, j, place + SUPPORT + missing * 100 - 200);
        }
    }
    if s.abilities[i] & AB_SUICIDE != 0 && s.hp[i] == 1 {
        let (mut foes, mut friends) = (0, 0);
        for j in (0..UNITS).filter(|&j| j != i && s.alive(j) && touching(cell, s.cell(j))) {
            if army.team[j] == team {
                friends += 1;
            } else {
                foes += 1;
            }
        }
        if foes > 0 {
            add(Act::Suicide, 0, place + foes * 1500 - friends * 1500);
        }
    }
    let quiet = place - if out.len() > before { 500 } else { 0 };
    out.push(Scored { m: Move::new(i, dest, Act::None, 0), score: quiet });
    // The JavaScript engine does not know that Wizzi can heal itself
    if s.abilities[i] & AB_HEAL != 0 && s.hp[i] < army.max_hp[i] {
        let missing = (army.max_hp[i] - s.hp[i]) as i32;
        out.push(Scored { m: Move::new(i, dest, Act::Heal, i), score: place + SUPPORT + missing * 150 });
    }
}

fn bits(mut mask: u16) -> impl Iterator<Item = usize> {
    std::iter::from_fn(move || {
        (mask != 0).then(|| {
            let i = mask.trailing_zeros() as usize;
            mask &= mask - 1;
            i
        })
    })
}

pub fn describe(army: &Army, m: Move) -> String {
    let unit = &army.ids[m.unit()];
    let to = if m.dest() == STAY { String::new() } else { format!(" to {},{}", m.dest() as usize / COLS, m.dest() as usize % COLS) };
    match m.act() {
        Act::None | Act::Pass => format!("{unit}{to}"),
        Act::Suicide => format!("{unit}{to} blows up"),
        act => format!("{unit}{to} {act:?} {}", army.ids[m.target()]).to_lowercase(),
    }
}
