//! `taki-bot engine`: answers positions on standard input, for tools/taki-bench.js.
//! Input: { state, ms, nodes, depth, threads, rootSquares, squares }, one per line.
//! With { house: level } the House AI answers instead, and only maxNodes counts.

use crate::house::{self, House};
use crate::moves::{describe, ALL_SQUARES};
use crate::search::{Answer, Engine, Limits};
use crate::state::*;
use crate::board::COLS;
use serde_json::{json, Value};
use std::io::{stdin, stdout, BufRead, Write};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

/// A turn in the form the JavaScript engine uses: { unitId, dest, action }
fn plan(army: &Army, m: Move) -> Value {
    let kind = match m.act() {
        Act::Attack => "attack",
        Act::Heal => "heal",
        Act::Sacrifice => "sacrifice",
        Act::Suicide => "suicide",
        Act::None | Act::Pass => "",
    };
    json!({
        "unitId": army.ids[m.unit()],
        "dest": (m.dest() != STAY).then(|| json!({ "row": m.dest() as usize / COLS, "col": m.dest() as usize % COLS })),
        "action": (!kind.is_empty()).then(|| json!({ "type": kind, "targetId": (kind != "suicide").then(|| &army.ids[m.target()]) })),
    })
}

pub fn run() {
    let mut engine = Engine::new(22);
    let mut house = None;
    let stop = AtomicBool::new(false);
    for line in stdin().lock().lines().map_while(Result::ok) {
        let input: Value = serde_json::from_str(&line).expect("one JSON object per line");
        let (army, s) = read_state(&input["state"]).expect("a full state");
        let mut limits = Limits::default();
        let number = |name: &str| input[name].as_u64();
        limits.time = number("ms").map_or(Duration::from_secs(3600), Duration::from_millis);
        limits.nodes = number("nodes").unwrap_or(limits.nodes);
        limits.depth = number("depth").map_or(limits.depth, |d| d as i32);
        limits.threads = number("threads").map_or(limits.threads, |n| n as usize);
        let squares = |name: &str, usual: usize| number(name).map_or(usual, |n| if n == 0 { ALL_SQUARES } else { n as usize });
        limits.root_squares = squares("rootSquares", limits.root_squares);
        limits.squares = squares("squares", limits.squares);
        let Answer { m, score, depth, nodes } = match input["house"].as_str() {
            Some(name) => {
                let mut level = house::level(name).expect("a House AI level");
                level.nodes = number("maxNodes").unwrap_or(level.nodes);
                house.get_or_insert_with(House::new).think(&army, &s, level)
            }
            None => engine.think(&army, &s, limits, &stop),
        };
        let answer = json!({ "plan": plan(&army, m), "text": describe(&army, m), "score": score, "depth": depth, "nodes": nodes });
        println!("{answer}");
        stdout().flush().expect("stdout");
    }
}
