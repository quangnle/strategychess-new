//! `taki-bot check`: for tools/test-taki-bot.js. Each input line is { state, move };
//! the answer is how this program scores the board, which turns it lists (without Wizzi
//! healing itself, which the JavaScript engine leaves out), and the board after the move.

use crate::board::TABLES;
use crate::evaluate::evaluate;
use crate::moves::Generator;
use crate::network;
use crate::state::{read_state, Act, Move, Outcome, DEAD};
use serde_json::{json, Value};
use std::io::{stdin, stdout, BufRead, Write};

pub fn run() {
    let mut generator = Generator::default();
    let mut moves = vec![];
    let mut out = stdout().lock();
    for line in stdin().lock().lines().map_while(Result::ok) {
        let input: Value = serde_json::from_str(&line).expect("one JSON object per line");
        let (army, mut s) = read_state(&input["state"]).expect("a full state");
        let score = evaluate(&TABLES, &army, &s);
        let network = network::log_odds(&TABLES, &army, &s);
        generator.list(&TABLES, &army, &s, 10, &mut moves);
        let heals_itself = |m: Move| m.act() == Act::Heal && m.target() == m.unit();
        let listed: Vec<_> = moves.iter().filter(|x| !heals_itself(x.m)).map(|x| [x.m.0 as i64, x.score as i64]).collect();
        s.play(&army, Move(input["move"].as_u64().expect("a move") as u32));
        let outcome = match s.outcome(&army) {
            Outcome::Ongoing => 0,
            Outcome::Win(team) => team + 1,
            Outcome::Draw => 3,
        };
        let cells: Vec<i32> = s.pos.iter().map(|&p| if p == DEAD { -1 } else { p as i32 }).collect();
        let answer = json!({
            "score": score,
            "network": network,
            "moves": listed,
            "next": {
                "cells": cells, "hp": s.hp, "speed": s.speed_x2, "abilities": s.abilities, "effects": s.effects,
                "lock": s.lock_rounds, "dash": s.dash_rounds, "occ": s.occ.to_vec(), "ended": s.ended,
                "round": s.round, "priority": s.priority, "current": s.current, "outcome": outcome
            }
        });
        writeln!(out, "{answer}").expect("stdout");
    }
}
