//! `taki-bot selfplay`: the bot plays itself on many threads and writes every board with
//! its score and the result of the game, to train an evaluation on. README.md describes
//! the file.

use crate::moves::Generator;
use crate::search::{Engine, Limits};
use crate::state::*;
use crate::board::TABLES;
use std::collections::HashSet;
use std::fs::{File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

pub const RECORD: usize = 80;
/// Each game starts with this many random turns, so that no two are alike
const RANDOM_TURNS: std::ops::RangeInclusive<u64> = 4..=12;
/// Small, because it is emptied before every game
const TABLE_BITS: u32 = 16;

pub struct Options {
    pub games: u64,
    pub nodes: u64,
    pub jobs: usize,
    pub seed: u64,
    pub out: String,
    /// Goes on with a file that was not finished, made with the same options
    pub resume: bool,
}

struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ z >> 30).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ z >> 27).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ z >> 31
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

/// A hero and five soldiers. Every other army has at most one Tanker: those are the
/// strong ones, which good opponents will bring.
fn random_army(random: &mut Random) -> [usize; 6] {
    let mut kinds = [0; 6];
    loop {
        kinds[0] = FIRST_HERO + random.below(HEROES);
        for kind in &mut kinds[1..] {
            *kind = RANGER + random.below(FIRST_HERO - RANGER);
        }
        if random.below(2) == 0 || kinds.iter().filter(|&&k| k == TANKER).count() <= 1 {
            return kinds;
        }
    }
}

struct Game {
    records: Vec<[u8; RECORD]>,
    outcome: Outcome,
}

fn play_game(engine: &mut Engine, generator: &mut Generator, number: u64, options: &Options) -> Game {
    let mut random = Random(options.seed.wrapping_mul(0xD134_2543_DE82_EF95) ^ number.wrapping_mul(0xA076_1D64_78BD_642F));
    let limits = Limits { time: Duration::from_secs(3600), nodes: options.nodes, threads: 1, ..Limits::default() };
    let never = AtomicBool::new(false);
    let mut turns = vec![];
    loop {
        let (army, mut s) = start([random_army(&mut random), random_army(&mut random)]);
        for _ in 0..*RANDOM_TURNS.start() + random.next() % (RANDOM_TURNS.end() - RANDOM_TURNS.start() + 1) {
            if s.outcome(&army) != Outcome::Ongoing {
                break;
            }
            generator.list(&TABLES, &army, &s, 10, &mut turns);
            // Half of them sensible, so that the boards look like real games
            if random.below(2) == 0 {
                turns.sort_by_key(|x| -x.score);
                turns.truncate(3);
            }
            s.play(&army, turns[random.below(turns.len())].m);
        }
        if s.outcome(&army) != Outcome::Ongoing {
            continue;
        }

        engine.forget();
        let mut records = vec![];
        let mut turn = 0;
        while s.outcome(&army) == Outcome::Ongoing {
            let answer = engine.think(&army, &s, limits, &never);
            // With a single possible turn nothing was searched, so there is no score
            if answer.depth > 0 {
                let score = if s.current == 0 { answer.score } else { -answer.score };
                records.push(record(&army, &s, answer.m, score, number, turn));
            }
            s.play(&army, answer.m);
            turn += 1;
        }
        let outcome = s.outcome(&army);
        let result: i8 = match outcome {
            Outcome::Win(0) => 1,
            Outcome::Win(_) => -1,
            _ => 0,
        };
        for r in &mut records {
            r[RESULT_AT] = result as u8;
        }
        return Game { records, outcome };
    }
}

const RESULT_AT: usize = 61;

fn record(army: &Army, s: &State, m: Move, score: f32, game: u64, turn: u16) -> [u8; RECORD] {
    let mut bytes = Vec::with_capacity(RECORD);
    bytes.extend(army.kind.map(|k| k as u8));
    bytes.extend(s.pos);
    bytes.extend(s.hp.map(|hp| hp.max(0) as u8));
    for i in 0..UNITS {
        let went_berserk = army.kind[i] == TREZDIN && s.abilities[i] & AB_BERSERK == 0;
        bytes.push((s.effects[i] & EF_ADJACENT_PENALTY) | (s.lock_rounds[i] as u8) << 1 | (s.dash_rounds[i] as u8) << 3 | (went_berserk as u8) << 5);
    }
    bytes.extend(s.ended.to_le_bytes());
    bytes.extend([s.round, s.priority, s.current]);
    bytes.push(0); // the result, once it is known
    bytes.extend(turn.to_le_bytes());
    bytes.extend(score.to_le_bytes());
    bytes.extend(m.0.to_le_bytes());
    bytes.extend(game.to_le_bytes());
    bytes.try_into().expect("80 bytes")
}

#[derive(Default)]
struct Totals {
    games: u64,
    boards: u64,
    blue: u64,
    red: u64,
}

impl Totals {
    fn add(&mut self, boards: usize, result: i8) {
        self.games += 1;
        self.boards += boards as u64;
        match result {
            1 => self.blue += 1,
            -1 => self.red += 1,
            _ => {}
        }
    }
}

/// The games already in a file. The last one may have been cut short, so it is taken off
/// the file and played again.
fn read_done(path: &str) -> std::io::Result<(File, HashSet<u64>, Totals)> {
    let bytes = std::fs::read(path)?;
    let game = |r: &[u8]| u64::from_le_bytes(r[RECORD - 8..RECORD].try_into().expect("8 bytes"));
    let (mut done, mut totals, mut kept) = (HashSet::new(), Totals::default(), 0);
    let whole = &bytes[..bytes.len() / RECORD * RECORD];
    let records: Vec<&[u8]> = whole.chunks_exact(RECORD).collect();
    let mut games = records.chunk_by(|a, b| game(a) == game(b)).peekable();
    while let Some(records) = games.next() {
        if games.peek().is_some() {
            done.insert(game(records[0]));
            totals.add(records.len(), records[0][RESULT_AT] as i8);
            kept += records.len() * RECORD;
        }
    }
    // Not opened with append: Windows would not let such a file be made shorter
    let mut file = OpenOptions::new().write(true).open(path)?;
    file.set_len(kept as u64)?;
    file.seek(SeekFrom::End(0))?;
    Ok((file, done, totals))
}

pub fn run(options: Options) -> Result<(), String> {
    let problem = |e: std::io::Error| format!("{}: {e}", options.out);
    let (mut file, done, mut totals) = if options.resume && std::path::Path::new(&options.out).exists() {
        read_done(&options.out).map_err(problem)?
    } else {
        // Never writes over data that took hours to make
        let file = OpenOptions::new().write(true).create_new(true).open(&options.out).map_err(problem)?;
        (file, HashSet::new(), Totals::default())
    };
    let before = totals.boards;
    if before > 0 {
        println!("Going on after {} games", totals.games);
    }
    let from = Instant::now();
    let next = AtomicU64::new(0);
    let (sender, finished) = channel::<Game>();
    std::thread::scope(|scope| {
        for _ in 0..options.jobs {
            let (sender, next, options, done) = (sender.clone(), &next, &options, &done);
            scope.spawn(move || {
                let mut engine = Engine::new(TABLE_BITS);
                let mut generator = Generator::default();
                loop {
                    let number = next.fetch_add(1, Relaxed);
                    if number < options.games && done.contains(&number) {
                        continue;
                    }
                    if number >= options.games || sender.send(play_game(&mut engine, &mut generator, number, options)).is_err() {
                        return;
                    }
                }
            });
        }
        drop(sender);

        let already = totals.games;
        let mut told = Instant::now();
        let report = |t: &Totals| {
            let seconds = from.elapsed().as_secs_f64();
            let left = seconds / (t.games - already).max(1) as f64 * options.games.saturating_sub(t.games) as f64;
            println!(
                "{} of {} games, {} boards, {:.0} boards a second, {:.0} minutes left. Blue won {}, red {}, drawn {}",
                t.games,
                options.games,
                t.boards,
                (t.boards - before) as f64 / seconds,
                left / 60.,
                t.blue,
                t.red,
                t.games - t.blue - t.red
            );
        };
        // Whole games are written at once, so stopping with Ctrl+C loses only the unfinished ones
        for game in finished {
            file.write_all(&game.records.concat()).map_err(|e| e.to_string())?;
            totals.add(
                game.records.len(),
                match game.outcome {
                    Outcome::Win(0) => 1,
                    Outcome::Win(_) => -1,
                    _ => 0,
                },
            );
            if told.elapsed() > Duration::from_secs(10) {
                told = Instant::now();
                report(&totals);
            }
        }
        report(&totals);
        Ok(())
    })
}
