//! Board geometry: distances, and sets of squares as bits.

use std::sync::LazyLock;

pub const COLS: usize = 11;
pub const ROWS: usize = 12;
pub const CELLS: usize = COLS * ROWS;

const LANES: u64 = 0x07FF_07FF_07FF_07FF;
const MAX_RADIUS: usize = ROWS + COLS;

/// A set of squares. Each row takes 16 bits, so a step sideways cannot leak into
/// the next row.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Cells([u64; 3]);

impl Cells {
    pub const EMPTY: Cells = Cells([0; 3]);
    pub const ALL: Cells = Cells([LANES; 3]);

    pub fn of(cell: usize) -> Cells {
        let mut set = Cells::EMPTY;
        set.add(cell);
        set
    }

    pub fn add(&mut self, cell: usize) {
        let (row, col) = (cell / COLS, cell % COLS);
        self.0[row / 4] |= 1 << (row % 4 * 16 + col);
    }

    pub fn has(&self, cell: usize) -> bool {
        let (row, col) = (cell / COLS, cell % COLS);
        self.0[row / 4] >> (row % 4 * 16 + col) & 1 != 0
    }

    pub fn and(self, o: Cells) -> Cells {
        Cells([self.0[0] & o.0[0], self.0[1] & o.0[1], self.0[2] & o.0[2]])
    }

    pub fn or(self, o: Cells) -> Cells {
        Cells([self.0[0] | o.0[0], self.0[1] | o.0[1], self.0[2] | o.0[2]])
    }

    pub fn minus(self, o: Cells) -> Cells {
        Cells([self.0[0] & !o.0[0], self.0[1] & !o.0[1], self.0[2] & !o.0[2]])
    }

    pub fn count(self) -> u32 {
        self.0[0].count_ones() + self.0[1].count_ones() + self.0[2].count_ones()
    }

    /// The four neighbours of every square in the set
    pub fn neighbours(self) -> Cells {
        let [a, b, c] = self.0;
        let side = |w: u64| (w << 1 | w >> 1) & LANES;
        Cells([
            side(a) | a << 16 | a >> 16 | b << 48,
            side(b) | b << 16 | a >> 48 | b >> 16 | c << 48,
            side(c) | c << 16 | b >> 48 | c >> 16,
        ])
    }
}

pub struct Tables {
    pub dist: [[u8; CELLS]; CELLS],
    /// diamond[radius][cell]: every square within that distance
    pub diamond: Vec<[Cells; CELLS]>,
}

pub static TABLES: LazyLock<Tables> = LazyLock::new(|| {
    let mut dist = [[0u8; CELLS]; CELLS];
    let mut diamond = vec![[Cells::EMPTY; CELLS]; MAX_RADIUS + 1];
    for a in 0..CELLS {
        for b in 0..CELLS {
            let d = (a / COLS).abs_diff(b / COLS) + (a % COLS).abs_diff(b % COLS);
            dist[a][b] = d as u8;
            for set in &mut diamond[d..] {
                set[a].add(b);
            }
        }
    }
    Tables { dist, diamond }
});

/// Up, down, left, right. The order matters: it is the order of the JavaScript engine.
pub fn around(cell: usize) -> impl Iterator<Item = usize> {
    let (row, col) = (cell / COLS, cell % COLS);
    [
        (row > 0).then(|| cell - COLS),
        (row + 1 < ROWS).then(|| cell + COLS),
        (col > 0).then(|| cell - 1),
        (col + 1 < COLS).then(|| cell + 1),
    ]
    .into_iter()
    .flatten()
}
