//! Sparse mixed-depth view. Only toggled containers and displayed edges
//! require per-session state. Expanded descendants survive a parent close.
use super::{cache::Cache, range::Index, workloads::*, *};
use std::collections::HashSet;
#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;
// Inner phase clocks are optional diagnostics, unavailable on bare WASM.
#[cfg(target_arch = "wasm32")]
struct Instant;
#[cfg(target_arch = "wasm32")]
impl Instant {
    fn now() -> Self {
        Self
    }
    fn elapsed(&self) -> std::time::Duration {
        std::time::Duration::ZERO
    }
}

#[derive(Default)]
pub struct Cut {
    threshold: Option<usize>,
    pub groups: Groups,
    neighbors: HashMap<u32, HashSet<u32>>,
    pub(crate) open: HashSet<u32>,
    pub(crate) journal: Option<Vec<Key>>,
}
impl Cut {
    /// Use subdivision at or above the specified sibling count.
    pub fn reporting(g: &Graph, index: &Index, threshold: usize) -> Self {
        let mut v = Self {
            threshold: Some(threshold),
            ..Self::default()
        };
        let mut add = vec![];
        reporting::discover(
            g,
            index,
            &roots(g),
            vec![],
            &mut Metrics::default(),
            &mut add,
        );
        for (x, y, w) in add {
            v.link(g, x, y, w)
        }
        v
    }
    pub fn initial(g: &Graph, index: &Index) -> Self {
        let mut v = Self::default();
        let r = roots(g);
        let mut m = Metrics::default();
        for (i, &a) in r.iter().enumerate() {
            for &b in &r[..i] {
                let w = index.count(g, a as u32, b as u32, &mut m);
                if w > 0 {
                    v.link(g, a as u32, b as u32, w)
                }
            }
        }
        v
    }
    pub fn bytes(&self) -> usize {
        self.groups.capacity() * 17
            + self.open.capacity() * 5
            + self.neighbors.capacity() * 56
            + self
                .neighbors
                .values()
                .map(|s| s.capacity() * 5)
                .sum::<usize>()
    }
    fn key(g: &Graph, x: u32, y: u32) -> Key {
        let (a, b) = pair(x, y);
        (a, b, !g.leaf(a) || !g.leaf(b))
    }
    fn link(&mut self, g: &Graph, x: u32, y: u32, w: u32) {
        let key = Self::key(g, x, y);
        if let Some(j) = &mut self.journal {
            j.push(key)
        }
        *self.groups.entry(key).or_default() += w;
        self.neighbors.entry(x).or_default().insert(y);
        self.neighbors.entry(y).or_default().insert(x);
    }
    fn drain(&mut self, g: &Graph, x: u32) -> Vec<(u32, u32)> {
        let mut out = vec![];
        if let Some(set) = self.neighbors.remove(&x) {
            for y in set {
                let row = self.neighbors.get_mut(&y).unwrap();
                row.remove(&x);
                if row.is_empty() {
                    self.neighbors.remove(&y);
                }
                if let Some(j) = &mut self.journal {
                    j.push(Self::key(g, x, y))
                }
                out.push((y, self.groups.remove(&Self::key(g, x, y)).unwrap()))
            }
        }
        out
    }
    fn frontier(&self, g: &Graph, x: u32, out: &mut Vec<u32>) {
        if self.open.contains(&x) {
            for c in children(g, x as usize) {
                self.frontier(g, c as u32, out)
            }
        } else {
            out.push(x)
        }
    }
    pub fn toggle(&mut self, g: &Graph, index: &Index, x: u32, m: &mut Metrics) {
        self.cached(g, index, x, m, None)
    }
    pub(crate) fn visible(&self, g: &Graph, mut x: u32) -> bool {
        while g.parent[x as usize] != x {
            x = g.parent[x as usize];
            if !self.open.contains(&x) {
                return false;
            }
        }
        true
    }
    pub fn cached(
        &mut self,
        g: &Graph,
        index: &Index,
        x: u32,
        m: &mut Metrics,
        mut cache: Option<&mut Cache>,
    ) {
        assert!(!g.leaf(x));
        // A programmatic toggle below the cut only changes remembered state.
        if !self.visible(g, x) {
            if !self.open.remove(&x) {
                self.open.insert(x);
            }
            return;
        }
        if self.open.contains(&x) {
            let t = Instant::now();
            let mut cut = vec![];
            self.frontier(g, x, &mut cut);
            self.open.remove(&x);
            m.locate += t.elapsed().as_nanos();
            let t = Instant::now();
            for c in cut {
                for (y, w) in self.drain(g, c) {
                    if !(x..g.end[x as usize]).contains(&y) {
                        self.link(g, x, y, w)
                    }
                }
            }
            m.update += t.elapsed().as_nanos();
        } else {
            self.open.insert(x);
            self.expand(g, index, x, m, &mut cache);
        }
    }
    fn expand(
        &mut self,
        g: &Graph,
        index: &Index,
        x: u32,
        m: &mut Metrics,
        cache: &mut Option<&mut Cache>,
    ) {
        let t = Instant::now();
        let kids = children(g, x as usize);
        let links = self.drain(g, x);
        m.locate += t.elapsed().as_nanos();
        let t = Instant::now();
        let mut add = vec![];
        if self.threshold.is_some_and(|k| kids.len() >= k) {
            reporting::discover(g, index, &kids, links, m, &mut add)
        } else {
            let mut count = |a, b| match cache {
                Some(c) => c.query::<false>(g, index, a, b, m),
                None => {
                    let n = index.count(g, a, b, m);
                    m.rectangles += 1;
                    m.empty += usize::from(n == 0);
                    n
                }
            };
            for (i, &c) in kids.iter().enumerate() {
                for &d in &kids[..i] {
                    let w = count(c as u32, d as u32);
                    if w > 0 {
                        add.push((c as u32, d as u32, w))
                    }
                }
            }
            for (y, mut left) in links {
                for (i, &c) in kids.iter().enumerate() {
                    // The final marginal follows by conservation.
                    let w = if i + 1 == kids.len() {
                        left
                    } else {
                        count(c as u32, y)
                    };
                    if w > 0 {
                        add.push((c as u32, y, w));
                        left -= w
                    }
                    if left == 0 {
                        break;
                    }
                }
            }
        }
        m.emitted += add.len();
        m.refine += t.elapsed().as_nanos();
        let t = Instant::now();
        for (a, b, w) in add {
            self.link(g, a, b, w)
        }
        m.update += t.elapsed().as_nanos();
        for c in kids {
            if self.open.contains(&(c as u32)) {
                self.expand(g, index, c as u32, m, cache)
            }
        }
    }

    /// Predict one child after an expansion. Use a hard count budget,
    /// processing internal pairs before incident rows.
    pub fn prepare(&self, g: &Graph, index: &Index, x: u32, cache: &mut Cache, m: &mut Metrics) {
        m.cache_bytes = cache.bytes();
        if !cache.ahead || !self.open.contains(&x) || !self.visible(g, x) {
            return;
        }
        let t = Instant::now();
        if let Some(y) = children(g, x as usize)
            .into_iter()
            .map(|c| c as u32)
            .find(|c| !g.leaf(*c) && !self.open.contains(c))
        {
            let kids = children(g, y as usize);
            let mut rows: Vec<_> = self
                .neighbors
                .get(&y)
                .into_iter()
                .flatten()
                .copied()
                .collect();
            rows.sort_unstable();
            let internal = kids
                .iter()
                .enumerate()
                .flat_map(|(i, &a)| kids[..i].iter().map(move |&b| (a, b as u32)));
            let external = rows
                .into_iter()
                .flat_map(|b| kids[..kids.len() - 1].iter().map(move |&a| (a, b)));
            let mut bg = Metrics::default();
            for (a, b) in internal.chain(external).take(2048) {
                cache.query::<true>(g, index, a as u32, b, &mut bg);
            }
        }
        m.prep = t.elapsed().as_nanos();
    }
}
