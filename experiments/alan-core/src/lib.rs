//! Dense DFS preorder. Each root is its own parent. Edge positions are canonical IDs.
use std::collections::HashMap;
pub type Pair = (u32, u32);
pub type Key = (u32, u32, bool); // sorted endpoints, dashed
pub type Groups = HashMap<Key, u32>;
pub fn pair(a: u32, b: u32) -> Pair {
    (a.min(b), a.max(b))
}
pub struct Graph {
    pub parent: Vec<u32>,
    pub end: Vec<u32>,
    pub edges: Vec<Pair>,
    pub hidden: Vec<bool>,
    pub filtered: Vec<bool>,
    shadow: Vec<bool>,
}
impl Graph {
    pub fn new(parent: Vec<u32>, edges: Vec<Pair>) -> Self {
        let n = parent.len();
        let m = edges.len();
        let mut end: Vec<_> = (1..=n as u32).collect();
        for i in (0..n).rev() {
            let p = parent[i] as usize;
            assert!(p <= i);
            end[p] = end[p].max(end[i]);
        }
        let mut g = Self {
            parent,
            end,
            edges,
            hidden: vec![false; n],
            filtered: vec![false; m],
            shadow: vec![false; m],
        };
        // Static shadows use all edges, even those later filtered by a rule.
        for (i, &(a, b)) in g.edges.iter().enumerate() {
            if g.leaf(a) && g.leaf(b) {
                continue;
            }
            let inside = |x: u32, y: u32| x <= y && y < g.end[x as usize];
            g.shadow[i] = g.edges.iter().any(|&(x, y)| {
                pair(a, b) != pair(x, y)
                    && ((inside(a, x) && inside(b, y)) || (inside(a, y) && inside(b, x)))
            });
        }
        g
    }
    pub fn leaf(&self, x: u32) -> bool {
        self.end[x as usize] == x + 1
    }
    pub fn key(&self, v: &View, i: usize) -> Option<Key> {
        let (a, b) = self.edges[i];
        let (x, y) = (v.proxy[a as usize], v.proxy[b as usize]);
        if self.filtered[i]
            || self.hidden[a as usize]
            || self.hidden[b as usize]
            || self.hidden[x as usize]
            || self.hidden[y as usize]
        {
            return None;
        }
        let expanded = |z| !self.leaf(z) && !v.closed[z as usize];
        let lifted = x != a || y != b;
        let compound = expanded(x) || expanded(y);
        if (lifted && (x == y || compound)) || (!lifted && compound && self.shadow[i]) {
            return None;
        }
        let (l, r) = pair(x, y);
        Some((
            l,
            r,
            !compound && (lifted || v.closed[x as usize] || v.closed[y as usize]),
        ))
    }
    /// Materialize on demand in Step 6 then Step 7 order.
    pub fn ids(&self, v: &View, k: Key) -> Vec<usize> {
        let mut ids = vec![];
        let mut direct = vec![];
        for (i, &(a, b)) in self.edges.iter().enumerate() {
            if self.key(v, i) == Some(k) {
                if pair(a, b) == (k.0, k.1) {
                    direct.push(i)
                } else {
                    ids.push(i)
                }
            }
        }
        ids.extend(direct);
        ids
    }
}
#[derive(Clone)]
pub struct View {
    pub closed: Vec<bool>,
    pub proxy: Vec<u32>,
    pub groups: Groups,
}
impl View {
    pub fn new(g: &Graph, closed: Vec<bool>) -> Self {
        let mut v = Self {
            proxy: vec![0; closed.len()],
            closed,
            groups: Groups::new(),
        };
        v.rebuild(g);
        v
    }
    fn resolve(&mut self, g: &Graph, start: usize, end: usize) {
        for i in start..end {
            let p = g.parent[i] as usize;
            self.proxy[i] = if p != i && (self.closed[p] || self.proxy[p] != p as u32) {
                self.proxy[p]
            } else {
                i as u32
            };
        }
    }
    pub fn rebuild(&mut self, g: &Graph) {
        self.resolve(g, 0, g.parent.len());
        self.groups.clear();
        for i in 0..g.edges.len() {
            if let Some(k) = g.key(self, i) {
                *self.groups.entry(k).or_default() += 1
            }
        }
    }
}
pub mod csr;
pub mod synthetic;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn csr_walk() {
        for seed in 1..=16 {
            let mut rng = synthetic::Random(seed);
            let edges = (0..60)
                .map(|_| (rng.pick(10) as u32, rng.pick(10) as u32))
                .collect();
            let mut g = Graph::new(vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5], edges);
            for v in g.hidden.iter_mut().chain(&mut g.filtered) {
                *v = rng.pick(5) == 0
            }
            let index = csr::Csr::new(&g);
            let mut v = View::new(&g, vec![false; 10]);
            for _ in 0..100 {
                let x = [0, 1, 5, 6][rng.pick(4)];
                index.toggle(&g, &mut v, x);
                let expected = View::new(&g, v.closed.clone());
                assert_eq!(v.proxy, expected.proxy);
                assert_eq!(v.groups, expected.groups);
            }
        }
    }
}
pub mod matrix;

/// Optional counters for experiment 2. Times are nanoseconds.
#[derive(Default)]
pub struct Metrics {
    pub rectangles: usize,
    pub empty: usize,
    pub emitted: usize,
    pub raw: usize,
    pub cells: usize,
    pub locate: u128,
    pub refine: u128,
    pub proxy: u128,
    pub update: u128,
    pub hits: usize,
    pub misses: usize,
    pub cache_bytes: usize,
    pub prep: u128,
    pub wasted: u128,
}
pub mod attributes;
pub mod cache;
pub mod coverage;
pub mod cut;
pub mod endpoints;
pub mod evidence;
pub mod explore;
pub mod range;
pub mod reporting;
pub mod reuse;
pub mod workloads;
pub mod real;
