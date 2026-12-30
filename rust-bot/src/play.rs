//! Plays matches on the server. BOTS.md describes the events.

use crate::board::COLS;
use crate::moves::describe;
use crate::search::{Answer, Engine, Limits};
use crate::socket::{Result, Socket};
use crate::state::*;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

pub struct Options {
    pub server: String,
    pub token: String,
    /// Play only this match, then exit
    pub only_match: Option<String>,
    pub limits: Limits,
}

struct Job {
    /// Tells answers apart: a new match starts its `seq` again at 0
    ticket: u64,
    army: Army,
    state: State,
}

/// The actions of one turn that are still to be sent
struct Plan {
    unit: String,
    actions: Vec<Value>,
}

struct Bot {
    options: Options,
    jobs: Sender<Job>,
    answers: Receiver<(u64, Plan)>,
    tickets: u64,
    stop: Arc<AtomicBool>,
    match_id: String,
    seat: String,
    /// The ticket and the `seq` of the board being thought about
    thinking: Option<(u64, u64)>,
    /// The second action of a turn, when the first was a move
    rest: Option<Plan>,
    /// The server refused an action: do something simple instead of insisting
    refused: bool,
    finished: bool,
}

pub fn run(options: Options) {
    let (jobs, inbox) = channel::<Job>();
    let (outbox, answers) = channel();
    let stop = Arc::new(AtomicBool::new(false));
    // Thinking has its own thread, so that pings are still answered meanwhile
    std::thread::spawn({
        let (stop, limits) = (stop.clone(), options.limits);
        move || {
            let mut engine = Engine::new(23);
            for job in inbox {
                stop.store(false, Relaxed);
                let answer = engine.think(&job.army, &job.state, limits, &stop);
                println!("{}", summary(&job, &answer));
                if outbox.send((job.ticket, plan(&job.army, answer.m))).is_err() {
                    return;
                }
            }
        }
    });
    let mut bot = Bot {
        options,
        jobs,
        answers,
        tickets: 0,
        stop,
        match_id: String::new(),
        seat: String::new(),
        thinking: None,
        rest: None,
        refused: false,
        finished: false,
    };
    while !bot.finished {
        if let Err(problem) = bot.stay_connected() {
            eprintln!("{problem}. Trying again in 2 seconds.");
            std::thread::sleep(Duration::from_secs(2));
        }
    }
}

fn summary(job: &Job, a: &Answer) -> String {
    let turn = describe(&job.army, a.m);
    format!("round {:2}  {turn:<45} score {:+.0}, {} turns ahead, {:.1}M boards", job.state.round, a.score, a.depth, a.nodes as f64 / 1e6)
}

fn plan(army: &Army, m: Move) -> Plan {
    let unit = army.ids[m.unit()].clone();
    let mut actions = vec![];
    if m.dest() != STAY {
        let cell = m.dest() as usize;
        actions.push(json!({ "action": "move", "unitId": unit, "row": cell / COLS, "col": cell % COLS }));
    }
    let target = || &army.ids[m.target()];
    actions.push(match m.act() {
        Act::Attack => json!({ "action": "attack", "unitId": unit, "targetId": target() }),
        Act::Heal => json!({ "action": "heal", "unitId": unit, "targetId": target() }),
        Act::Sacrifice => json!({ "action": "sacrifice", "unitId": unit, "targetId": target() }),
        Act::Suicide => json!({ "action": "suicide", "unitId": unit }),
        Act::None | Act::Pass => json!({ "action": "end_turn", "unitId": unit }),
    });
    Plan { unit, actions }
}

impl Bot {
    fn stay_connected(&mut self) -> Result<()> {
        let mut socket = Socket::connect(&self.options.server, "/bot")?;
        let mut asked = None;
        while !self.finished {
            if let Some((event, data)) = socket.receive()? {
                self.handle(&mut socket, &event, data, &mut asked)?;
            }
            // After a lost connection an answer waits until the server asks again
            if asked.is_none() {
                continue;
            }
            while let Ok((ticket, plan)) = self.answers.try_recv() {
                if let Some((_, seq)) = self.thinking.take_if(|(current, _)| *current == ticket) {
                    if asked == Some(seq) {
                        self.act(&mut socket, seq, plan)?;
                    }
                }
            }
        }
        Ok(())
    }

    fn handle(&mut self, socket: &mut Socket, event: &str, data: Value, asked: &mut Option<u64>) -> Result<()> {
        let text = |name: &str| data[name].as_str().unwrap_or_default().to_string();
        match event {
            "connect" => socket.emit("bot:auth", json!({ "token": self.options.token }))?,
            "bot:authenticated" => {
                println!("connected to {} as {}", self.options.server, text("name"));
                match &self.options.only_match {
                    Some(id) => socket.emit("bot:join", json!({ "matchId": id }))?,
                    None => socket.emit("bot:ready", json!({}))?,
                }
            }
            "bot:waiting" => println!("online, waiting for matches"),
            "bot:match" => {
                println!("match against {}", text("opponent"));
                socket.emit("bot:join", json!({ "matchId": data["matchId"] }))?;
            }
            "bot:joined" => {
                if self.match_id != text("matchId") {
                    self.forget();
                    self.match_id = text("matchId");
                }
                self.seat = text("seat");
                println!("playing {}", self.seat);
            }
            "bot:your_turn" => {
                let state = &data["publicState"];
                let seq = state["seq"].as_u64().ok_or("a turn without seq")?;
                *asked = Some(seq);
                self.answer(socket, seq, state)?;
            }
            "bot:action_error" => {
                eprintln!("refused [{}]: {}", text("code"), text("error"));
                self.rest = None;
                self.refused = data["retry"].as_bool().unwrap_or(false);
            }
            "bot:error" => {
                eprintln!("{}", text("error"));
                std::process::exit(1);
            }
            "bot:cancelled" => {
                println!("match cancelled");
                self.end();
            }
            "bot:ended" => {
                let winner = text("winner");
                let result = if winner == "draw" { "draw" } else if winner == self.seat { "won" } else { "lost" };
                println!("{result} in round {} {}", data["publicState"]["round"], data["publicState"]["endReason"].as_str().unwrap_or(""));
                self.end();
            }
            _ => {}
        }
        Ok(())
    }

    fn answer(&mut self, socket: &mut Socket, seq: u64, state: &Value) -> Result<()> {
        let unit = state["currentTurnUnitId"].as_str();
        if std::mem::take(&mut self.refused) {
            return self.act_simply(socket, seq, state);
        }
        if let Some(unit) = unit {
            // My move was accepted and its second half is due
            return match self.rest.take() {
                Some(plan) if plan.unit == unit => self.act(socket, seq, plan),
                _ => self.act_simply(socket, seq, state),
            };
        }
        self.rest = None;
        if self.thinking.is_some_and(|(_, current)| current == seq) {
            return Ok(()); // asked again after a lost connection
        }
        match read_state(state) {
            Some((army, state)) => {
                self.stop.store(self.thinking.is_some(), Relaxed);
                self.tickets += 1;
                self.thinking = Some((self.tickets, seq));
                self.jobs.send(Job { ticket: self.tickets, army, state }).map_err(|e| e.to_string())
            }
            None => self.act_simply(socket, seq, state),
        }
    }

    fn act(&mut self, socket: &mut Socket, seq: u64, mut plan: Plan) -> Result<()> {
        let action = plan.actions.remove(0);
        self.rest = (!plan.actions.is_empty()).then_some(plan);
        self.send(socket, seq, action)
    }

    /// An attack the server lists, best on a weak unit, or else the end of the turn
    fn act_simply(&mut self, socket: &mut Socket, seq: u64, state: &Value) -> Result<()> {
        let legal = state["legalActions"].as_array().cloned().unwrap_or_default();
        let hp = |id: &Value| {
            let units = ["blue", "red"].iter().filter_map(|team| state["teams"][*team]["units"].as_array()).flatten();
            units.filter(|u| u["id"] == *id).find_map(|u| u["hp"].as_i64()).unwrap_or(99)
        };
        let attack = legal.iter().filter(|a| a["action"] == "attack").min_by_key(|a| hp(&a["targetId"]));
        match attack.or(legal.iter().find(|a| a["action"] == "end_turn")) {
            Some(action) => self.send(socket, seq, action.clone()),
            None => Ok(()),
        }
    }

    fn send(&mut self, socket: &mut Socket, seq: u64, mut action: Value) -> Result<()> {
        action["matchId"] = json!(self.match_id);
        action["seq"] = json!(seq);
        socket.emit("bot:action", action)
    }

    fn forget(&mut self) {
        self.stop.store(true, Relaxed);
        self.thinking = None;
        self.rest = None;
        self.refused = false;
    }

    fn end(&mut self) {
        self.forget();
        self.match_id.clear();
        self.finished = self.options.only_match.is_some();
    }
}
