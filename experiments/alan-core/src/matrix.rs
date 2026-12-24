//! Two-level lookahead for unfiltered, loop-free leaf relationships.
use super::{csr::Csr, *};
pub struct Matrix {
    blocks: Vec<usize>,
    rows: Vec<Vec<(usize, u32)>>,
}
fn adjust(groups: &mut Groups, key: Key, weight: u32, add: bool) {
    if add {
        *groups.entry(key).or_default() += weight
    } else {
        let n = groups.get_mut(&key).unwrap();
        *n -= weight;
        if *n == 0 {
            groups.remove(&key);
        }
    }
}
impl Matrix {
    pub fn new(g: &Graph) -> Self {
        assert!(!g.filtered.contains(&true) && !g.hidden.contains(&true));
        let mut blocks = vec![];
        let mut owner = vec![u32::MAX; g.parent.len()];
        let mut i = 0;
        while i < owner.len() {
            let p = g.parent[i] as usize;
            if p == i || g.parent[p] == p as u32 {
                assert!(!g.leaf(i as u32));
                i += 1;
                continue;
            }
            let end = g.end[i] as usize;
            owner[i..end].fill(blocks.len() as u32);
            blocks.push(i);
            i = end;
        }
        let n = blocks.len();
        assert!(n <= 4096);
        let mut counts = vec![0u32; n * n];
        for &(a, b) in &g.edges {
            assert!(a != b && g.leaf(a) && g.leaf(b));
            let (x, y) = pair(owner[a as usize], owner[b as usize]);
            if x != y {
                counts[x as usize * n + y as usize] += 1
            }
        }
        let mut rows = vec![vec![]; n];
        for i in 0..n {
            for j in i + 1..n {
                let count = counts[i * n + j];
                if count > 0 {
                    rows[i].push((j, count));
                    rows[j].push((i, count))
                }
            }
        }
        Self { blocks, rows }
    }
    /// Derive the all-closed cut directly from the matrix.
    pub fn initial(&self, g: &Graph) -> View {
        let n = g.parent.len();
        let mut v = View {
            closed: (0..n).map(|i| !g.leaf(i as u32)).collect(),
            proxy: vec![0; n],
            groups: Groups::new(),
        };
        v.resolve(g, 0, n);
        for (i, row) in self.rows.iter().enumerate() {
            for &(j, count) in row {
                if j <= i {
                    continue;
                }
                let (l, r) = pair(v.proxy[self.blocks[i]], v.proxy[self.blocks[j]]);
                if l != r {
                    adjust(&mut v.groups, (l, r, true), count, true)
                }
            }
        }
        v
    }
    pub fn toggle(&self, g: &Graph, csr: &Csr, v: &mut View, x: usize) -> usize {
        self.measured::<false>(g, csr, v, x, &mut Metrics::default())
    }
    pub fn measured<const PROFILE: bool>(
        &self,
        g: &Graph,
        csr: &Csr,
        v: &mut View,
        x: usize,
        metrics: &mut Metrics,
    ) -> usize {
        let p = g.parent[x] as usize;
        if g.parent[p] != p as u32 {
            return csr.measured::<PROFILE>(g, v, x, metrics);
        }
        let end = g.end[x] as usize;
        let inside = |i: usize| (x..end).contains(&i);
        let mut work = 0;
        for add in [false, true] {
            let start = PROFILE.then(std::time::Instant::now);
            if add {
                v.closed[x] = !v.closed[x];
                v.resolve(g, x, end);
                if let Some(t) = start {
                    metrics.proxy += t.elapsed().as_nanos()
                }
            }
            let rows = PROFILE.then(std::time::Instant::now);
            // A block split by the cut needs raw relationships. Suppress every
            // matrix cell incident to it, then count those edges exactly once.
            let split = |b: usize| v.proxy[b] == b as u32 && !v.closed[b] && !g.leaf(b as u32);
            for (i, &b) in self.blocks.iter().enumerate() {
                if !inside(b) || split(b) {
                    continue;
                }
                for &(j, count) in &self.rows[i] {
                    if PROFILE {
                        metrics.cells += 1
                    }
                    let other = self.blocks[j];
                    if (inside(other) && j < i) || split(other) {
                        continue;
                    }
                    let (l, r) = pair(v.proxy[b], v.proxy[other]);
                    if l != r {
                        adjust(&mut v.groups, (l, r, !g.leaf(l) || !g.leaf(r)), count, add)
                    }
                }
            }
            if let Some(t) = rows {
                metrics.update += t.elapsed().as_nanos()
            }
            let correction = PROFILE.then(std::time::Instant::now);
            for &b in &self.blocks {
                if !split(b) {
                    continue;
                }
                for node in b..g.end[b] as usize {
                    for &id in &csr.ids[csr.offsets[node] as usize..csr.offsets[node + 1] as usize]
                    {
                        work += 1;
                        let (a, z) = g.edges[id as usize];
                        if !inside(a as usize) && !inside(z as usize) {
                            continue;
                        }
                        // With both blocks split, only the first endpoint contributes.
                        if node == z as usize {
                            let k = self.blocks.partition_point(|&s| s <= a as usize) - 1;
                            if split(self.blocks[k]) {
                                continue;
                            }
                        }
                        if let Some(key) = g.key(v, id as usize) {
                            adjust(&mut v.groups, key, 1, add)
                        }
                    }
                }
            }
            if let Some(t) = correction {
                metrics.refine += t.elapsed().as_nanos()
            }
        }
        if PROFILE {
            metrics.raw = work
        }
        work
    }
}
/// Save the preceding groups for immediate reversal. One per session.
#[derive(Default)]
pub struct Undo(Option<(usize, Groups)>);
impl Undo {
    pub fn toggle(
        &mut self,
        m: &Matrix,
        g: &Graph,
        c: &Csr,
        v: &mut View,
        x: usize,
    ) -> (usize, bool) {
        if let Some((last, groups)) = &mut self.0 {
            if x == *last {
                v.closed[x] = !v.closed[x];
                v.resolve(g, x, g.end[x] as usize);
                std::mem::swap(groups, &mut v.groups);
                return (0, true);
            }
        }
        self.0 = Some((x, v.groups.clone()));
        (m.toggle(g, c, v, x), false)
    }
}
#[test]
fn refine() {
    for kind in ["local", "uniform", "skew", "hub", "dense", "uneven"] {
        let g = synthetic::generate(10000, 30000, kind, 11);
        let c = Csr::new(&g);
        let m = Matrix::new(&g);
        let mut u = Undo::default();
        let mut v = m.initial(&g);
        assert_eq!(v.groups, View::new(&g, v.closed.clone()).groups);
        for x in [0, 1, 2, 0, 0, 1, 1, 0]
            .into_iter()
            .chain(synthetic::trace(&g, "mixed", 50, 32))
        {
            u.toggle(&m, &g, &c, &mut v, x);
            let expected = View::new(&g, v.closed.clone());
            assert_eq!(v.groups, expected.groups);
            assert_eq!(v.proxy, expected.proxy)
        }
    }
}
