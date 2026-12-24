//! Sparse mixed-depth view. Only toggled containers and displayed edges
//! require per-session state. Expanded descendants survive a parent close.
use super::{range::Index, workloads::*, *};
use std::{collections::HashSet, time::Instant};

#[derive(Default)]
pub struct Cut {
    pub groups: Groups,
    neighbors: HashMap<u32, HashSet<u32>>,
    open: HashSet<u32>,
}
impl Cut {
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
        assert!(!g.leaf(x));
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
            self.expand(g, index, x, m);
        }
    }
    fn expand(&mut self, g: &Graph, index: &Index, x: u32, m: &mut Metrics) {
        let t = Instant::now();
        let kids = children(g, x as usize);
        let links = self.drain(g, x);
        m.locate += t.elapsed().as_nanos();
        let t = Instant::now();
        let mut add = vec![];
        for (i, &c) in kids.iter().enumerate() {
            for &d in &kids[..i] {
                let w = index.count(g, c as u32, d as u32, m);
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
                    index.count(g, c as u32, y, m)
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
        m.refine += t.elapsed().as_nanos();
        let t = Instant::now();
        for (a, b, w) in add {
            self.link(g, a, b, w)
        }
        m.update += t.elapsed().as_nanos();
        for c in kids {
            if self.open.contains(&(c as u32)) {
                self.expand(g, index, c as u32, m)
            }
        }
    }
}
