//! A bot for Strategy Chess. See README.md.

mod board;
mod check;
mod engine;
mod evaluate;
mod house;
mod moves;
mod network;
#[cfg(feature = "online")]
mod play;
mod search;
mod selfplay;
#[cfg(feature = "online")]
mod socket;
mod state;
mod table;

use search::Limits;
#[cfg(feature = "online")]
use std::time::Duration;

fn main() {
    match std::env::args().nth(1).as_deref() {
        None => play_online(),
        Some("engine") => engine::run(),
        Some("check") => check::run(),
        Some("selfplay") => selfplay(),
        Some(other) => fail(&format!("Unknown command {other}. Run without one to play.")),
    }
}

#[cfg(not(feature = "online"))]
fn play_online() {
    fail("This program was built without the part that plays on the server");
}

#[cfg(feature = "online")]
fn play_online() {
    let setting = |name: &str| std::env::var(name).ok().filter(|value| !value.is_empty());
    let number = |name: &str| setting(name).map(|v| v.parse::<f64>().ok().filter(|n| *n > 0.).unwrap_or_else(|| fail(&format!("{name} must be a number above 0"))));
    let mut limits = Limits::default();
    if let Some(seconds) = number("THINK_SECONDS") {
        limits.time = Duration::from_secs_f64(seconds);
    }
    if let Some(threads) = number("THREADS") {
        limits.threads = (threads as usize).max(1);
    }
    play::run(play::Options {
        server: setting("SERVER_URL").unwrap_or_else(|| "http://localhost:3999".into()),
        token: setting("BOT_TOKEN").unwrap_or_else(|| fail("Set BOT_TOKEN")),
        only_match: setting("MATCH_ID"),
        limits,
    });
}

fn selfplay() {
    let mut options = selfplay::Options { games: 1000, nodes: 5000, jobs: Limits::default().threads, seed: 1, out: String::new(), resume: false };
    let mut words: Vec<String> = std::env::args().skip(2).collect();
    options.resume = words.iter().any(|word| word == "--resume");
    words.retain(|word| word != "--resume");
    for pair in words.chunks(2) {
        let value = pair.get(1).unwrap_or_else(|| fail(&format!("{} needs a value", pair[0])));
        let number = || value.parse::<u64>().ok().filter(|n| *n > 0).unwrap_or_else(|| fail(&format!("{} must be a whole number above 0", pair[0])));
        match pair[0].as_str() {
            "--games" => options.games = number(),
            "--nodes" => options.nodes = number(),
            "--jobs" => options.jobs = number() as usize,
            "--seed" => options.seed = number(),
            "--out" => options.out = value.clone(),
            other => fail(&format!("Unknown option {other}")),
        }
    }
    if options.out.is_empty() {
        fail("Name the file to write with --out");
    }
    if let Err(problem) = selfplay::run(options) {
        fail(&problem);
    }
}

fn fail(message: &str) -> ! {
    eprintln!("{message}");
    std::process::exit(1);
}
