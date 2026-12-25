//! Wavelet matrix over the upper triangle of a DFS-ordered adjacency matrix.
//! One canonical ID per input pair, including parallel and reversed records.
use super::*;

struct Level {
    ones: Vec<u64>,
    prefix: Vec<u32>,
    zeros: u32,
}
impl Level {
    fn rank(&self, i: u32) -> u32 {
        let w = (i / 64) as usize;
        self.prefix[w] + (self.ones[w] & ((1u64 << (i % 64)) - 1)).count_ones()
    }
}
#[derive(Clone, Copy)]
pub enum Partition {
    Exact,
    Width(usize),
    Volume(usize),
}
pub struct Index {
    offsets: Vec<u32>,
    levels: Vec<Level>,
    ids: Vec<u32>,
    // DFS boundaries of destination buckets. Exact uses implicit unit widths.
    bounds: Vec<u32>,
}
impl Index {
    pub fn new(g: &Graph, partition: Partition) -> Self {
        let n = g.parent.len();
        let m = g.edges.len();
        assert!(n > 0 && n < i32::MAX as usize && m < u32::MAX as usize);
        assert!(!g.hidden.contains(&true) && !g.filtered.contains(&true));
        let mut offsets = vec![0u32; n + 1];
        let mut code = vec![0u32; n];
        for &(a, b) in &g.edges {
            assert!(a != b && g.leaf(a) && g.leaf(b));
            let (x, y) = pair(a, b);
            offsets[x as usize] += 1;
            code[y as usize] += 1;
        }
        let mut bounds = vec![];
        if !matches!(partition, Partition::Exact) {
            bounds.push(0);
            let mut sum = 0;
            for (i, c) in code.iter_mut().enumerate() {
                let w = *c as usize;
                let split = match partition {
                    Partition::Width(k) => i % k == 0,
                    Partition::Volume(k) => sum > 0 && sum + w > k,
                    _ => unreachable!(),
                };
                if i > 0 && split {
                    bounds.push(i as u32);
                    sum = 0
                }
                *c = (bounds.len() - 1) as u32;
                sum += w;
            }
            bounds.push(n as u32);
        }
        let bins = if bounds.is_empty() {
            n
        } else {
            bounds.len() - 1
        };
        let mut total = 0;
        for o in &mut offsets {
            total += *o;
            *o = total
        }
        let mut items = vec![(0u32, 0u32); m];
        for (i, &(a, b)) in g.edges.iter().enumerate().rev() {
            let (x, y) = pair(a, b);
            let o = &mut offsets[x as usize];
            *o -= 1;
            items[*o as usize] = (
                if bounds.is_empty() {
                    y
                } else {
                    code[y as usize]
                },
                i as u32,
            );
        }
        drop(code);
        let mut scratch = vec![(0, 0); m];
        let mut levels = vec![];
        for bit in (0..bins.next_power_of_two().trailing_zeros()).rev() {
            let mut ones = vec![0u64; m / 64 + 1];
            for (word, chunk) in ones.iter_mut().zip(items.chunks(64)) {
                for (j, &(y, _)) in chunk.iter().enumerate() {
                    *word |= (((y >> bit) & 1) as u64) << j;
                }
            }
            let mut count = 0;
            let prefix = ones
                .iter()
                .map(|w| {
                    let v = count;
                    count += w.count_ones();
                    v
                })
                .collect();
            let zeros = m as u32 - count;
            let mut next = [0, zeros as usize];
            for &item in &items {
                let dest = &mut next[((item.0 >> bit) & 1) as usize];
                scratch[*dest] = item;
                *dest += 1;
            }
            levels.push(Level {
                ones,
                prefix,
                zeros,
            });
            std::mem::swap(&mut items, &mut scratch);
        }
        drop(scratch);
        let ids = items.into_iter().map(|(_, i)| i).collect();
        Self {
            offsets,
            levels,
            ids,
            bounds,
        }
    }
    fn boundary(&self, k: usize) -> u32 {
        if self.bounds.is_empty() {
            k as u32
        } else {
            self.bounds.get(k).copied().unwrap_or(u32::MAX)
        }
    }
    // Disjoint subtrees guarantee that every pair is stored left-to-right.
    fn query<const PAGE: bool>(
        &self,
        g: &Graph,
        a: u32,
        b: u32,
        limit: usize,
        skip: usize,
        m: &mut Metrics,
    ) -> (u32, Vec<usize>) {
        let (a, b) = pair(a, b);
        let end = g.end[a as usize];
        assert!(end <= b);
        let mut q = Search {
            index: self,
            g,
            lo: b,
            hi: g.end[b as usize],
            limit,
            skip,
            out: vec![],
            m,
        };
        let count = q.visit::<PAGE>(0, 0, self.offsets[a as usize], self.offsets[end as usize]);
        (count, q.out)
    }
    /// Half-open source and destination intervals on the DFS upper triangle.
    pub fn rectangle(&self, g: &Graph, x: Pair, y: Pair, m: &mut Metrics) -> u32 {
        let mut q = Search {
            index: self,
            g,
            lo: y.0,
            hi: y.1,
            limit: 0,
            skip: 0,
            out: vec![],
            m,
        };
        let n = q.visit::<false>(0, 0, self.offsets[x.0 as usize], self.offsets[x.1 as usize]);
        m.rectangles += 1;
        m.empty += usize::from(n == 0);
        n
    }
    pub fn count(&self, g: &Graph, a: u32, b: u32, m: &mut Metrics) -> u32 {
        self.query::<false>(g, a, b, 0, 0, m).0
    }
    /// Stable index order within a snapshot. Sort the complete result for
    /// canonical input order. Offset and limit apply to index order.
    pub fn page(&self, g: &Graph, a: u32, b: u32, skip: usize, limit: usize) -> Vec<usize> {
        self.query::<true>(g, a, b, limit, skip, &mut Metrics::default())
            .1
    }
}
struct Search<'a> {
    index: &'a Index,
    g: &'a Graph,
    lo: u32,
    hi: u32,
    limit: usize,
    skip: usize,
    out: Vec<usize>,
    m: &'a mut Metrics,
}
impl Search<'_> {
    fn visit<const PAGE: bool>(&mut self, d: usize, k: usize, l: u32, r: u32) -> u32 {
        if l == r || (PAGE && self.out.len() == self.limit) {
            return 0;
        }
        self.m.cells += 1;
        let h = self.index.levels.len() - d;
        let a = self.index.boundary(k << h);
        let b = self.index.boundary((k + 1) << h);
        if b <= self.lo || a >= self.hi {
            return 0;
        }
        let covered = self.lo <= a && b <= self.hi;
        if covered {
            if !PAGE {
                return r - l;
            }
            if self.skip >= (r - l) as usize {
                self.skip -= (r - l) as usize;
                return 0;
            }
        }
        if h == 0 {
            let mut n = 0;
            for &id in &self.index.ids[l as usize..r as usize] {
                if !covered {
                    self.m.raw += 1;
                    let (x, y) = self.g.edges[id as usize];
                    if !(self.lo..self.hi).contains(&x.max(y)) {
                        continue;
                    }
                }
                n += 1;
                if PAGE {
                    if self.skip > 0 {
                        self.skip -= 1;
                        continue;
                    }
                    self.out.push(id as usize);
                    if self.out.len() == self.limit {
                        break;
                    }
                }
            }
            return n;
        }
        let level = &self.index.levels[d];
        let (p, q) = (level.rank(l), level.rank(r));
        self.visit::<PAGE>(d + 1, k * 2, l - p, r - q)
            + self.visit::<PAGE>(d + 1, k * 2 + 1, level.zeros + p, level.zeros + q)
    }
}
pub mod weights;
impl Index {
    /// Logical array payloads in bytes, excluding vector headers and slack.
    pub fn payload(&self) -> [usize; 4] {
        [
            self.levels.iter().map(|l| 8 * l.ones.len()).sum(),
            self.levels.iter().map(|l| 4 * l.prefix.len()).sum(),
            4 * self.offsets.len(),
            4 * self.ids.len(),
        ]
    }
}
