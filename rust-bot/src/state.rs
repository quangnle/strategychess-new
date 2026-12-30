//! The rules, as in ai-processor/search/search-state.js. tools/test-taki-bot.js
//! plays random games with both and compares them.

use crate::board::{around, Tables, CELLS, COLS, ROWS, TABLES};
use serde_json::Value;

pub const UNITS: usize = 14;
pub const MAX_ROUNDS: u8 = 20;
pub const DEAD: u8 = 255;
const NOBODY: i8 = -1;

pub const AB_ADJACENT_PENALTY: u8 = 1;
pub const AB_SACRIFICE: u8 = 1 << 1;
pub const AB_LOCK: u8 = 1 << 2;
pub const AB_BERSERK: u8 = 1 << 3;
pub const AB_HEAL: u8 = 1 << 4;
pub const AB_SUICIDE: u8 = 1 << 5;
pub const AB_WIND_WALK: u8 = 1 << 6;
pub const AB_BARRIER: u8 = 1 << 7;

pub const EF_ADJACENT_PENALTY: u8 = 1;
pub const EF_LOCK: u8 = 1 << 1;
pub const EF_DASH: u8 = 1 << 2;
pub const EF_SUICIDE: u8 = 1 << 3;

const DASH_CAP_X2: i8 = 9;
const NAMES: [&str; 10] = ["Base", "Ranger", "Tanker", "Assassin", "Trezdin", "Trarex", "Taki", "Ara", "Nizza", "Wizzi"];
const FULL_HP: [i8; 10] = [7, 2, 5, 3, 7, 3, 5, 3, 3, 3];
const SPEED_X2: [i8; 10] = [0, 6, 4, 10, 5, 7, 7, 7, 11, 7];
const RANGE: [u8; 10] = [0, 4, 1, 1, 1, 4, 1, 5, 1, 3];
const MAGIC_RANGE: [u8; 10] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 5];
const ABILITIES: [u8; 10] = [
    0,
    AB_ADJACENT_PENALTY,
    AB_SACRIFICE | AB_BARRIER,
    0,
    AB_BERSERK,
    0,
    AB_LOCK,
    AB_ADJACENT_PENALTY,
    AB_SUICIDE | AB_WIND_WALK,
    AB_HEAL,
];
pub const RANGER: usize = 1;
pub const TANKER: usize = 2;
pub const FIRST_HERO: usize = 4;
pub const TREZDIN: usize = 4;
pub const HEROES: usize = 6;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Act {
    None,
    Attack,
    Heal,
    Sacrifice,
    Suicide,
    Pass,
}

/// One unit's whole turn, packed like in JavaScript:
/// unit (4 bits) | square (8) | action (3) | target (4)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Move(pub u32);

pub const STAY: u8 = 255;

impl Move {
    pub const NONE: Move = Move(0x7FFFF);

    pub fn new(unit: usize, dest: u8, act: Act, target: usize) -> Move {
        Move(unit as u32 | (dest as u32) << 4 | (act as u32) << 12 | (target as u32) << 15)
    }
    pub fn unit(self) -> usize {
        (self.0 & 15) as usize
    }
    pub fn dest(self) -> u8 {
        (self.0 >> 4) as u8
    }
    pub fn act(self) -> Act {
        match self.0 >> 12 & 7 {
            0 => Act::None,
            1 => Act::Attack,
            2 => Act::Heal,
            3 => Act::Sacrifice,
            4 => Act::Suicide,
            _ => Act::Pass,
        }
    }
    pub fn target(self) -> usize {
        (self.0 >> 15 & 15) as usize
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Outcome {
    Ongoing,
    Win(usize),
    Draw,
}

/// What never changes during a match
#[derive(Clone)]
pub struct Army {
    pub ids: Vec<String>,
    pub kind: [usize; UNITS],
    pub team: [usize; UNITS],
    pub max_hp: [i8; UNITS],
    pub range: [u8; UNITS],
    pub magic_range: [u8; UNITS],
    pub is_base: [bool; UNITS],
    pub base: [usize; 2],
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct State {
    pub pos: [u8; UNITS],
    pub hp: [i8; UNITS],
    pub speed_x2: [i8; UNITS],
    pub abilities: [u8; UNITS],
    pub effects: [u8; UNITS],
    pub lock_rounds: [i8; UNITS],
    pub dash_rounds: [i8; UNITS],
    pub dash_x2: [i8; UNITS],
    pub occ: [i8; CELLS],
    pub ended: u16,
    pub round: u8,
    pub priority: u8,
    pub current: u8,
}

/// Reads a snapshot of the engine ({ units, teamIds, ... }) or the publicState the
/// server sends to bots ({ teams: { blue, red }, ... }).
pub fn read_state(json: &Value) -> Option<(Army, State)> {
    let units: Vec<&Value> = match json["units"].as_array() {
        Some(list) => list.iter().collect(),
        None => ["blue", "red"].iter().filter_map(|t| json["teams"][*t]["units"].as_array()).flatten().collect(),
    };
    if units.len() != UNITS {
        return None;
    }
    let first_team = json["teamIds"][0].as_str().unwrap_or("blue");
    let mut army = Army {
        ids: vec![],
        kind: [0; UNITS],
        team: [0; UNITS],
        max_hp: [0; UNITS],
        range: [0; UNITS],
        magic_range: [0; UNITS],
        is_base: [false; UNITS],
        base: [usize::MAX; 2],
    };
    let round = json["round"].as_u64().or(json["roundNo"].as_u64())? as u8;
    let mut s = State {
        pos: [DEAD; UNITS],
        hp: [0; UNITS],
        speed_x2: [0; UNITS],
        abilities: [0; UNITS],
        effects: [0; UNITS],
        lock_rounds: [0; UNITS],
        dash_rounds: [0; UNITS],
        dash_x2: [0; UNITS],
        occ: [NOBODY; CELLS],
        ended: 0,
        round,
        // Blue has it in round 0, then it changes sides every round
        priority: round % 2,
        current: 0,
    };
    let x2 = |v: &Value| (v.as_f64().unwrap_or(0.0) * 2.0).round() as i8;

    for (i, u) in units.iter().enumerate() {
        army.ids.push(u["id"].as_str()?.to_string());
        let kind = NAMES.iter().position(|name| Some(*name) == u["name"].as_str())?;
        army.kind[i] = kind;
        army.max_hp[i] = FULL_HP[kind];
        army.team[i] = (u["teamId"].as_str()? != first_team) as usize;
        army.range[i] = u["range"].as_u64()? as u8;
        army.magic_range[i] = u["magicRange"].as_u64().unwrap_or(0) as u8;
        army.is_base[i] = kind == 0;
        if kind == 0 {
            army.base[army.team[i]] = i;
        }
        s.hp[i] = u["hp"].as_i64()?.max(0) as i8;
        s.speed_x2[i] = x2(&u["speed"]);
        for ability in u["abilities"].as_array()? {
            s.abilities[i] |= match ability.as_str()? {
                "adjacent penalty" => AB_ADJACENT_PENALTY,
                "sacrifice" => AB_SACRIFICE,
                "lock" => AB_LOCK,
                "berserk" => AB_BERSERK,
                "heal" => AB_HEAL,
                "suicide" => AB_SUICIDE,
                "wind walk" => AB_WIND_WALK,
                "barrier" => AB_BARRIER,
                _ => 0,
            };
        }
        for effect in u["effects"].as_array()? {
            let rounds = effect["duration"].as_i64().unwrap_or(0) as i8;
            match effect["name"].as_str()? {
                "adjacent penalty" => s.effects[i] |= EF_ADJACENT_PENALTY,
                "suicide" => s.effects[i] |= EF_SUICIDE,
                "lock" => {
                    s.effects[i] |= EF_LOCK;
                    s.lock_rounds[i] = rounds;
                }
                "dash" => {
                    s.effects[i] |= EF_DASH;
                    s.dash_rounds[i] = rounds;
                    s.dash_x2[i] = x2(&effect["value"]);
                }
                _ => {}
            }
        }
        if s.hp[i] > 0 {
            let (row, col) = (u["row"].as_u64()? as usize, u["col"].as_u64()? as usize);
            if row >= ROWS || col >= COLS {
                return None;
            }
            s.pos[i] = (row * COLS + col) as u8;
            s.occ[row * COLS + col] = i as i8;
        }
        if u["ended"].as_bool().unwrap_or(false) {
            s.ended |= 1 << i;
        }
    }
    if army.base.contains(&usize::MAX) {
        return None;
    }
    match json["currentTurnTeamId"].as_str() {
        Some(team) => s.current = (team != first_team) as u8,
        None => s.pick_team(&army),
    }
    Some((army, s))
}

/// The first board of a match: for each team its hero, then its five soldiers
pub fn start(armies: [[usize; 6]; 2]) -> (Army, State) {
    let mut kind = [0; UNITS];
    let mut pos = [0; UNITS];
    let mut occ = [NOBODY; CELLS];
    for team in 0..2 {
        // Blue is at the bottom, red mirrors it at the top
        let row = |from_edge: usize| if team == 0 { ROWS - 1 - from_edge } else { from_edge };
        for slot in 0..7 {
            let i = team * 7 + slot;
            let (row, col) = match slot {
                0 => (row(2), 5),
                6 => (row(0), 5),
                _ => (row(1), 2 + slot),
            };
            kind[i] = if slot < 6 { armies[team][slot] } else { 0 };
            pos[i] = (row * COLS + col) as u8;
            occ[row * COLS + col] = i as i8;
        }
    }
    let army = Army {
        ids: (0..UNITS).map(|i| format!("{}_{}_{}", ["blue", "red"][i / 7], NAMES[kind[i]], i % 7)).collect(),
        kind,
        team: std::array::from_fn(|i| i / 7),
        max_hp: kind.map(|k| FULL_HP[k]),
        range: kind.map(|k| RANGE[k]),
        magic_range: kind.map(|k| MAGIC_RANGE[k]),
        is_base: kind.map(|k| k == 0),
        base: [6, 13],
    };
    let mut s = State {
        pos,
        hp: army.max_hp,
        speed_x2: kind.map(|k| SPEED_X2[k]),
        abilities: kind.map(|k| ABILITIES[k]),
        effects: [0; UNITS],
        lock_rounds: [0; UNITS],
        dash_rounds: [0; UNITS],
        dash_x2: [0; UNITS],
        occ,
        ended: 0,
        round: 0,
        priority: 0,
        current: 0,
    };
    s.pick_team(&army);
    (army, s)
}

impl State {
    pub fn alive(&self, i: usize) -> bool {
        self.hp[i] > 0
    }

    pub fn cell(&self, i: usize) -> usize {
        self.pos[i] as usize
    }

    pub fn dist(&self, t: &Tables, a: usize, b: usize) -> usize {
        t.dist[self.cell(a)][self.cell(b)] as usize
    }

    pub fn speed(&self, i: usize) -> i8 {
        if self.effects[i] & EF_DASH != 0 {
            DASH_CAP_X2.min(self.speed_x2[i] + self.dash_x2[i])
        } else {
            self.speed_x2[i]
        }
    }

    /// Squares per turn: walking rounds half a speed up, flying rounds it down
    pub fn steps(&self, i: usize) -> usize {
        let speed = self.speed(i) as usize;
        if self.abilities[i] & AB_WIND_WALK != 0 {
            speed / 2
        } else {
            speed.div_ceil(2)
        }
    }

    /// Calls `f` with every square a unit can go to, in the order of the JavaScript engine
    pub fn reachable(&self, army: &Army, i: usize, mut f: impl FnMut(usize)) {
        let mut occ = self.occ;
        self.close_barriers(army, army.team[i] ^ 1, &mut occ);
        let steps = self.steps(i);
        let start = self.cell(i);

        if self.abilities[i] & AB_WIND_WALK != 0 {
            let near = &TABLES.dist[start];
            for cell in 0..CELLS {
                if near[cell] as usize <= steps && occ[cell] == NOBODY {
                    f(cell);
                }
            }
            return;
        }

        let mut queue = [(0u8, 0u8); CELLS];
        queue[0] = (start as u8, 0);
        let (mut head, mut tail) = (0, 1);
        while head < tail {
            let (cell, d) = queue[head];
            head += 1;
            if d as usize >= steps {
                continue;
            }
            for next in around(cell as usize) {
                if occ[next] == NOBODY {
                    occ[next] = i as i8; // seen
                    f(next);
                    queue[tail] = (next as u8, d + 1);
                    tail += 1;
                }
            }
        }
    }

    /// Fills the empty square between two Tankers of `team`
    fn close_barriers(&self, army: &Army, team: usize, occ: &mut [i8; CELLS]) {
        for i in 0..UNITS {
            if army.team[i] != team || !self.alive(i) || self.abilities[i] & AB_BARRIER == 0 {
                continue;
            }
            for j in i + 1..UNITS {
                if army.team[j] != team || !self.alive(j) || self.abilities[j] & AB_BARRIER == 0 {
                    continue;
                }
                if let Some(middle) = barrier_square(self.cell(i), self.cell(j)) {
                    if self.occ[middle] == NOBODY {
                        occ[middle] = i as i8;
                    }
                }
            }
        }
    }

    pub fn move_points(&self, army: &Army, team: usize) -> i32 {
        (0..UNITS)
            .filter(|&i| army.team[i] == team && self.alive(i) && !army.is_base[i] && self.ended & 1 << i == 0)
            .map(|i| self.speed(i) as i32)
            .sum()
    }

    fn pick_team(&mut self, army: &Army) {
        let (a, b) = (self.move_points(army, 0), self.move_points(army, 1));
        self.current = if a > b { 0 } else if b > a { 1 } else { self.priority };
    }

    pub fn outcome(&self, army: &Army) -> Outcome {
        for team in 0..2 {
            let army_left = (0..UNITS).any(|i| army.team[i] == team && self.alive(i) && !army.is_base[i]);
            // Both armies can die at once. Blue's is looked at first, like in the game.
            if self.hp[army.base[team]] <= 0 {
                return Outcome::Win(team ^ 1);
            }
            if team == 0 && self.hp[army.base[1]] <= 0 {
                return Outcome::Win(0);
            }
            if !army_left {
                return Outcome::Win(team ^ 1);
            }
        }
        if self.round >= MAX_ROUNDS {
            Outcome::Draw
        } else {
            Outcome::Ongoing
        }
    }

    fn enemy_adjacent(&self, army: &Army, i: usize) -> bool {
        around(self.cell(i)).any(|cell| {
            let j = self.occ[cell];
            j != NOBODY && army.team[j as usize] != army.team[i] && self.alive(j as usize)
        })
    }

    fn add_penalties(&mut self, army: &Army) {
        for i in 0..UNITS {
            if self.abilities[i] & AB_ADJACENT_PENALTY != 0 && self.alive(i) && self.enemy_adjacent(army, i) {
                self.effects[i] |= EF_ADJACENT_PENALTY;
            }
        }
    }

    fn flag_suicide(&mut self) {
        for i in 0..UNITS {
            if self.abilities[i] & AB_SUICIDE != 0 && self.hp[i] == 1 {
                self.effects[i] |= EF_SUICIDE;
            }
        }
    }

    pub fn play(&mut self, army: &Army, m: Move) {
        let i = m.unit();
        if m.dest() != STAY {
            self.occ[self.cell(i)] = NOBODY;
            self.pos[i] = m.dest();
            self.occ[self.cell(i)] = i as i8;
            self.add_penalties(army);
        }
        let target = m.target();
        match m.act() {
            Act::Attack => {
                self.hp[target] -= 1;
                if self.abilities[i] & AB_LOCK != 0 {
                    if self.alive(target) {
                        self.effects[target] |= EF_LOCK;
                        self.lock_rounds[target] = 2;
                    }
                    if self.effects[i] & EF_DASH == 0 {
                        self.effects[i] |= EF_DASH;
                        self.dash_rounds[i] = 2;
                        self.dash_x2[i] = 2;
                    }
                }
                self.flag_suicide();
                self.add_penalties(army);
            }
            Act::Heal => {
                self.hp[target] += 1;
                self.flag_suicide();
            }
            Act::Sacrifice => {
                self.hp[i] -= 1;
                self.hp[target] += 1;
                self.add_penalties(army);
                self.flag_suicide();
            }
            Act::Suicide => {
                self.hp[i] = 0;
                let (row, col) = (self.cell(i) / COLS, self.cell(i) % COLS);
                for r in row.saturating_sub(1)..=(row + 1).min(ROWS - 1) {
                    for c in col.saturating_sub(1)..=(col + 1).min(COLS - 1) {
                        let j = self.occ[r * COLS + c];
                        if j != NOBODY && self.alive(j as usize) {
                            self.hp[j as usize] -= 1;
                        }
                    }
                }
                self.add_penalties(army);
            }
            Act::None | Act::Pass => {}
        }
        self.finish_turn(army, i);
    }

    fn finish_turn(&mut self, army: &Army, acted: usize) {
        for i in 0..UNITS {
            if !self.alive(i) && self.pos[i] != DEAD {
                self.occ[self.cell(i)] = NOBODY;
                self.pos[i] = DEAD;
            }
        }
        for i in 0..UNITS {
            if self.abilities[i] & AB_BERSERK == 0 || !self.alive(i) {
                continue;
            }
            let left = (0..UNITS).filter(|&j| army.team[j] == army.team[i] && self.alive(j) && !army.is_base[j]).count();
            if left == 1 {
                self.hp[i] = army.max_hp[i].min(self.hp[i] + 1);
                self.speed_x2[i] += 2;
                self.abilities[i] &= !AB_BERSERK;
            }
        }
        for i in 0..UNITS {
            if self.abilities[i] & AB_ADJACENT_PENALTY == 0 {
                continue;
            }
            if self.alive(i) && self.enemy_adjacent(army, i) {
                self.effects[i] |= EF_ADJACENT_PENALTY;
            } else {
                self.effects[i] &= !EF_ADJACENT_PENALTY;
            }
        }
        self.flag_suicide();
        self.ended |= 1 << acted;

        if (0..UNITS).all(|i| !self.alive(i) || army.is_base[i] || self.ended & 1 << i != 0) {
            self.round += 1;
            self.ended = 0;
            self.priority ^= 1;
            for i in 0..UNITS {
                if !self.alive(i) {
                    continue;
                }
                if self.effects[i] & EF_LOCK != 0 {
                    self.lock_rounds[i] -= 1;
                    if self.lock_rounds[i] <= 0 {
                        self.effects[i] &= !EF_LOCK;
                        self.lock_rounds[i] = 0;
                    }
                }
                if self.effects[i] & EF_DASH != 0 {
                    self.dash_rounds[i] -= 1;
                    if self.dash_rounds[i] <= 0 {
                        self.effects[i] &= !EF_DASH;
                        self.dash_rounds[i] = 0;
                        self.dash_x2[i] = 0;
                    }
                }
            }
        }
        self.pick_team(army);
    }
}

/// The square between two others on one line at distance 2
pub fn barrier_square(a: usize, b: usize) -> Option<usize> {
    let (ra, ca, rb, cb) = (a / COLS, a % COLS, b / COLS, b % COLS);
    ((ra == rb && ca.abs_diff(cb) == 2) || (ca == cb && ra.abs_diff(rb) == 2)).then_some((a + b) / 2)
}
