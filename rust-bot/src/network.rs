//! The neural network that scores a board, trained by train/train.py and written by
//! train/export.py. network.bin is built in; the variable TAKI_NETWORK names another file
//! to use instead. The inputs are those of train/data.py, and train/compare.py checks that
//! both give the same answer.
//!
//! Every input that is present adds one row of numbers to a sum. Small layers turn that
//! sum into one score. The board is seen from the side to move.

use crate::board::{Tables, CELLS, COLS, ROWS};
use crate::state::*;
use std::sync::LazyLock;

/// Side (0 to move, 1 the other) and kind of unit
const GROUPS: usize = 20;
const CONDITIONS: usize = 32;
const DISTANCES: usize = ROWS + COLS;
const MOST_AHEAD: i32 = 40;
const MOST_WIDTH: usize = 256;
/// Points of the old evaluation per unit of the network's answer, as in train/data.py
const POINTS: f32 = 106.;

type Row<const WIDTH: usize> = [i16; WIDTH];

/// The width of the first layer is known to the compiler, because most of the time goes
/// into adding its rows
struct Network<const WIDTH: usize> {
    /// [group][cell][has moved]
    cell: Vec<Row<WIDTH>>,
    /// [group][hit points][effects]
    unit: Vec<Row<WIDTH>>,
    /// Round, who has priority, and how many move points the side to move is ahead
    whole: Vec<Row<WIDTH>>,
    /// [my kind][their kind][distance][mine has moved][theirs has moved]. Empty if unused.
    pairs: Vec<Row<WIDTH>>,
    scale: f32,
    activation: Activation,
    layers: Vec<Layer>,
}

#[derive(Clone, Copy)]
enum Activation {
    /// Between 0 and 1
    Clipped,
    /// Between 0 and 1, then squared
    Squared,
    /// At least 0
    Rectified,
}

struct Layer {
    /// One row for each input
    weights: Vec<f32>,
    bias: Vec<f32>,
}

trait Answer: Send + Sync {
    fn log_odds(&self, t: &Tables, army: &Army, s: &State) -> f32;
}

static NETWORK: LazyLock<Box<dyn Answer>> = LazyLock::new(|| match std::env::var("TAKI_NETWORK") {
    Ok(path) if !path.is_empty() => {
        let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
        read(&bytes)
    }
    _ => read(include_bytes!("../network.bin")),
});

struct Reader<'a>(&'a [u8]);

impl Reader<'_> {
    fn take<const N: usize>(&mut self) -> [u8; N] {
        let (now, rest) = self.0.split_at_checked(N).expect("the network file is cut short");
        self.0 = rest;
        now.try_into().expect("N bytes")
    }
    fn number(&mut self) -> usize {
        u32::from_le_bytes(self.take()) as usize
    }
    fn rows<const WIDTH: usize>(&mut self, n: usize) -> Vec<Row<WIDTH>> {
        (0..n).map(|_| std::array::from_fn(|_| i16::from_le_bytes(self.take()))).collect()
    }
    fn floats(&mut self, n: usize) -> Vec<f32> {
        (0..n).map(|_| f32::from_le_bytes(self.take())).collect()
    }
}

fn read(bytes: &[u8]) -> Box<dyn Answer> {
    let mut file = Reader(bytes);
    assert_eq!(&file.take::<8>(), b"TAKINET2", "not a network file");
    let activation = match file.number() {
        0 => Activation::Clipped,
        1 => Activation::Squared,
        2 => Activation::Rectified,
        n => panic!("unknown activation {n}"),
    };
    let has_pairs = file.number() == 1;
    let scale = file.number() as f32;
    let count = file.number();
    let widths: Vec<usize> = (0..count).map(|_| file.number()).collect();
    assert!(widths.iter().all(|&n| n <= MOST_WIDTH), "a layer is too wide");
    match widths.first() {
        Some(32) => Box::new(Network::<32>::read(file, activation, has_pairs, scale, &widths)),
        Some(64) => Box::new(Network::<64>::read(file, activation, has_pairs, scale, &widths)),
        Some(128) => Box::new(Network::<128>::read(file, activation, has_pairs, scale, &widths)),
        Some(256) => Box::new(Network::<256>::read(file, activation, has_pairs, scale, &widths)),
        other => panic!("the first layer cannot have width {other:?}"),
    }
}

/// How well the side to move stands, in points of the old evaluation
pub fn score(t: &Tables, army: &Army, s: &State) -> f32 {
    log_odds(t, army, s) * POINTS
}

/// How likely the side to move wins, as log(p / (1 - p))
pub fn log_odds(t: &Tables, army: &Army, s: &State) -> f32 {
    NETWORK.log_odds(t, army, s)
}

impl Activation {
    fn apply(self, numbers: &mut [f32]) {
        match self {
            Activation::Clipped => numbers.iter_mut().for_each(|x| *x = x.clamp(0., 1.)),
            Activation::Squared => numbers.iter_mut().for_each(|x| *x = x.clamp(0., 1.) * x.clamp(0., 1.)),
            Activation::Rectified => numbers.iter_mut().for_each(|x| *x = x.max(0.)),
        }
    }
}

impl Layer {
    fn run(&self, input: &[f32], out: &mut [f32]) {
        // The usual widths are known to the compiler, which makes them much faster
        match self.bias.len() {
            1 => out[0] = self.bias[0] + input.iter().zip(&self.weights).map(|(x, w)| x * w).sum::<f32>(),
            8 => self.run_fixed::<8>(input, out),
            16 => self.run_fixed::<16>(input, out),
            32 => self.run_fixed::<32>(input, out),
            64 => self.run_fixed::<64>(input, out),
            n => {
                out.copy_from_slice(&self.bias);
                for (x, weights) in input.iter().zip(self.weights.chunks_exact(n)) {
                    for (y, w) in out.iter_mut().zip(weights) {
                        *y += x * w;
                    }
                }
            }
        }
    }

    fn run_fixed<const N: usize>(&self, input: &[f32], out: &mut [f32]) {
        let mut sum: [f32; N] = self.bias[..].try_into().expect("N numbers");
        for (&x, weights) in input.iter().zip(self.weights.as_chunks::<N>().0) {
            // Most inputs are 0
            if x > 0. {
                for (y, w) in sum.iter_mut().zip(weights) {
                    *y += x * w;
                }
            }
        }
        out.copy_from_slice(&sum);
    }
}

fn add<const WIDTH: usize>(sum: &mut Row<WIDTH>, row: &Row<WIDTH>) {
    for (a, b) in sum.iter_mut().zip(row) {
        *a = a.wrapping_add(*b);
    }
}

impl<const WIDTH: usize> Network<WIDTH> {
    fn read(mut file: Reader, activation: Activation, has_pairs: bool, scale: f32, widths: &[usize]) -> Self {
        let cell = file.rows(GROUPS * CELLS * 2);
        let unit = file.rows(GROUPS * 8 * CONDITIONS);
        let whole = file.rows(20 + 2 + 2 * MOST_AHEAD as usize + 1);
        let pairs = if has_pairs { file.rows(100 * DISTANCES * 4) } else { vec![] };
        let layers = (0..widths.len())
            .map(|k| {
                let out = widths.get(k + 1).copied().unwrap_or(1);
                Layer { weights: file.floats(widths[k] * out), bias: file.floats(out) }
            })
            .collect();
        assert!(file.0.is_empty(), "the network file is too long");
        Network { cell, unit, whole, pairs, scale, activation, layers }
    }
}

impl<const WIDTH: usize> Answer for Network<WIDTH> {
    fn log_odds(&self, t: &Tables, army: &Army, s: &State) -> f32 {
        let me = s.current as usize;
        let mut sum: Row<WIDTH> = [0; WIDTH];
        let mut mine = [0; UNITS];
        let mut theirs = [0; UNITS];
        let (mut n, mut m) = (0, 0);
        for i in (0..UNITS).filter(|&i| s.alive(i)) {
            let side = army.team[i] ^ me;
            let group = side * 10 + army.kind[i];
            let cell = s.cell(i);
            // The side to move is always at the bottom
            let cell = if me == 1 { (ROWS - 1 - cell / COLS) * COLS + cell % COLS } else { cell };
            let ended = (s.ended >> i & 1) as usize;
            let condition = (s.effects[i] & EF_ADJACENT_PENALTY) as usize | (s.lock_rounds[i] as usize) << 1 | (s.dash_rounds[i] as usize) << 3;
            add(&mut sum, &self.cell[(group * CELLS + cell) * 2 + ended]);
            add(&mut sum, &self.unit[(group * 8 + s.hp[i] as usize) * CONDITIONS + condition]);
            if side == 0 {
                mine[n] = i;
                n += 1;
            } else {
                theirs[m] = i;
                m += 1;
            }
        }
        // Skipped by networks that do not look at pairs
        let n = if self.pairs.is_empty() { 0 } else { n };
        for &a in &mine[..n] {
            let near = &t.dist[s.cell(a)];
            let moved = (s.ended >> a & 1) as usize * 2;
            for &b in &theirs[..m] {
                let kinds = army.kind[a] * 10 + army.kind[b];
                add(&mut sum, &self.pairs[(kinds * DISTANCES + near[s.cell(b)] as usize) * 4 + moved + (s.ended >> b & 1) as usize]);
            }
        }
        let ahead = s.move_points(army, me) - s.move_points(army, me ^ 1);
        add(&mut sum, &self.whole[(s.round as usize).min(19)]);
        add(&mut sum, &self.whole[20 + (s.priority == s.current) as usize]);
        add(&mut sum, &self.whole[(22 + MOST_AHEAD + ahead.clamp(-MOST_AHEAD, MOST_AHEAD)) as usize]);

        // Each layer writes its answers over the inputs of the one before
        let (mut from, mut to) = ([0f32; MOST_WIDTH], [0f32; MOST_WIDTH]);
        let part = 1. / self.scale;
        for (x, &whole) in from[..WIDTH].iter_mut().zip(&sum) {
            *x = whole as f32 * part;
        }
        let mut width = WIDTH;
        for layer in &self.layers {
            self.activation.apply(&mut from[..width]);
            let out = layer.bias.len();
            layer.run(&from[..width], &mut to[..out]);
            std::mem::swap(&mut from, &mut to);
            width = out;
        }
        from[0]
    }
}
