//! Remembers boards already searched. All threads share it, and that is how they help
//! each other: what one has searched, the others look up.

use crate::state::*;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::LazyLock;

struct Keys {
    place: [[u64; 256]; UNITS],
    condition: [[u64; 512]; UNITS],
    ended: [u64; UNITS],
    round: [u64; 32],
    side: [u64; 4],
}

static KEYS: LazyLock<Box<Keys>> = LazyLock::new(|| {
    let mut seed = 0x9E37_79B9_7F4A_7C15u64;
    let mut next = || {
        // splitmix64
        seed = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = seed;
        z = (z ^ z >> 30).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ z >> 27).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ z >> 31
    };
    let mut keys = Box::new(Keys { place: [[0; 256]; UNITS], condition: [[0; 512]; UNITS], ended: [0; UNITS], round: [0; 32], side: [0; 4] });
    keys.place.iter_mut().flatten().for_each(|k| *k = next());
    keys.condition.iter_mut().flatten().for_each(|k| *k = next());
    keys.ended.iter_mut().for_each(|k| *k = next());
    keys.round.iter_mut().for_each(|k| *k = next());
    keys.side.iter_mut().for_each(|k| *k = next());
    keys
});

/// Everything that can change during a match is in the hash
pub fn hash(s: &State) -> u64 {
    let keys = &**KEYS;
    let mut h = keys.round[(s.round & 31) as usize] ^ keys.side[(s.current * 2 + s.priority) as usize];
    for i in 0..UNITS {
        let condition = (s.hp[i].max(0) as usize & 7)
            | ((s.effects[i] & EF_ADJACENT_PENALTY) as usize) << 3
            | (s.lock_rounds[i] as usize & 3) << 4
            | (s.dash_rounds[i] as usize & 3) << 6
            | ((s.abilities[i] & AB_BERSERK != 0) as usize) << 8;
        h ^= keys.place[i][s.pos[i] as usize] ^ keys.condition[i][condition];
        if s.ended & 1 << i != 0 {
            h ^= keys.ended[i];
        }
    }
    h
}

#[derive(Clone, Copy, PartialEq)]
pub enum Bound {
    Exact,
    AtLeast,
    AtMost,
}

pub struct Found {
    pub m: Move,
    pub score: i32,
    pub depth: i32,
    pub bound: Bound,
}

/// `key ^ data` is stored next to `data`. If two threads write at once the two do not
/// fit together, and the entry is ignored.
#[derive(Default)]
struct Entry {
    check: AtomicU64,
    data: AtomicU64,
}

pub struct Table {
    entries: Vec<Entry>,
    mask: usize,
}

const SCORE_SHIFT: i32 = 1 << 25;

impl Table {
    pub fn new(bits: u32) -> Table {
        let mut entries = Vec::new();
        entries.resize_with(1 << bits, Entry::default);
        Table { entries, mask: (1 << bits) - 1 }
    }

    pub fn clear(&self) {
        for entry in &self.entries {
            entry.check.store(0, Relaxed);
            entry.data.store(0, Relaxed);
        }
    }

    pub fn get(&self, key: u64) -> Option<Found> {
        for slot in 0..2 {
            let entry = &self.entries[(key as usize & self.mask) ^ slot];
            let data = entry.data.load(Relaxed);
            if data != 0 && entry.check.load(Relaxed) ^ data == key {
                return Some(Found {
                    m: Move((data & 0x7FFFF) as u32),
                    score: (data >> 19 & 0x3FF_FFFF) as i32 - SCORE_SHIFT,
                    depth: (data >> 45 & 127) as i32,
                    bound: match data >> 52 & 3 {
                        1 => Bound::Exact,
                        2 => Bound::AtLeast,
                        _ => Bound::AtMost,
                    },
                });
            }
        }
        None
    }

    /// One slot of each pair keeps the deepest search of this turn, the other the latest
    pub fn put(&self, key: u64, turn: u8, found: Found) {
        let bound = match found.bound {
            Bound::Exact => 1,
            Bound::AtLeast => 2,
            Bound::AtMost => 3,
        };
        let data = found.m.0 as u64
            | ((found.score + SCORE_SHIFT) as u64) << 19
            | (found.depth.clamp(0, 127) as u64) << 45
            | bound << 52
            | (turn as u64) << 54;
        let first = key as usize & self.mask & !1;
        let deep = &self.entries[first];
        let old = deep.data.load(Relaxed);
        let old_key = deep.check.load(Relaxed) ^ old;
        let keep = (old >> 54 & 0xFF) as u8 == turn && (old >> 45 & 127) as i32 > found.depth && old_key != key;
        let entry = if keep { &self.entries[first + 1] } else { deep };
        entry.data.store(data, Relaxed);
        entry.check.store(key ^ data, Relaxed);
    }
}
