//! Include a private first child for each container used as an endpoint.
//! The private cut conserves *all* links. Only the rendered view applies
//! expanded-parent suppression and the static shadow test.
use super::{
    cut::Cut,
    range::{Index, Partition},
    *,
};

pub struct Endpoints {
    pub graph: Graph,
    pub index: Index,
    pub(crate) node: Vec<u32>,
    pub(crate) point: Vec<u32>,
    pub(crate) owner: Vec<u32>,
}
impl Endpoints {
    pub fn build(parent: Vec<u32>, mut edges: Vec<Pair>) -> Self {
        let mut attached = vec![false; parent.len()];
        for &(a, b) in &edges {
            assert_ne!(a, b);
            attached[a as usize] = true;
            attached[b as usize] = true
        }
        let mut p = Vec::with_capacity(parent.len());
        let mut node = vec![0; parent.len()];
        let mut point = node.clone();
        let mut owner = Vec::with_capacity(parent.len());
        for (i, &parent_id) in parent.iter().enumerate() {
            let x = p.len() as u32;
            node[i] = x;
            p.push(node[parent_id as usize]);
            owner.push(i as u32);
            if attached[i] && parent.get(i + 1) == Some(&(i as u32)) {
                p.push(x);
                owner.push(i as u32)
            }
            point[i] = p.len() as u32 - 1;
        }
        for (a, b) in &mut edges {
            *a = point[*a as usize];
            *b = point[*b as usize]
        }
        let graph = Graph::new(p, edges);
        let index = Index::new(&graph, Partition::Exact);
        Self {
            graph,
            index,
            node,
            point,
            owner,
        }
    }
    pub fn initial(&self) -> Cut {
        Cut::reporting(&self.graph, &self.index, 32)
    }
    pub fn toggle(&self, v: &mut Cut, x: usize, m: &mut Metrics) {
        v.toggle(&self.graph, &self.index, self.node[x], m)
    }
    pub(crate) fn direct(&self, a: u32, b: u32, m: &mut Metrics) -> u32 {
        let (a, b) = pair(self.point[a as usize], self.point[b as usize]);
        self.index.rectangle(&self.graph, (a, a + 1), (b, b + 1), m)
    }
    pub(crate) fn crossing(&self, a: u32, b: u32, m: &mut Metrics) -> u32 {
        let (x, y) = pair(self.node[a as usize], self.node[b as usize]);
        let g = &self.graph;
        let (u, v) = (g.end[x as usize], g.end[y as usize]);
        if u <= y {
            return self.index.rectangle(g, (x, u), (y, v), m);
        }
        // Nested intervals: either the smaller endpoint precedes the
        // descendant, or it is in the descendant. Never count D x D twice.
        self.index.rectangle(g, (x, y), (y, v), m) + self.index.rectangle(g, (y, v), (y, u), m)
    }
    pub fn render(&self, cut: &Cut, out: &mut Groups, m: &mut Metrics) {
        out.clear();
        for (&(x, y, d), &weight) in &cut.groups {
            let (a, b) = (self.owner[x as usize], self.owner[y as usize]);
            if self.node[a as usize] == x && self.node[b as usize] == y {
                out.insert((a, b, d), weight);
            } else {
                // At least one exposed self point. Only exact canonical
                // endpoints can render, and only without a finer witness.
                let n = self.direct(a, b, m);
                if n > 0 && n == self.crossing(a, b, m) {
                    out.insert((a, b, false), n);
                }
            }
        }
    }
    /// Index-order membership. Only call with a rendered key.
    pub fn page(&self, k: Key, skip: usize, limit: usize) -> Vec<usize> {
        let map = if k.2 { &self.node } else { &self.point };
        self.index.page(
            &self.graph,
            map[k.0 as usize],
            map[k.1 as usize],
            skip,
            limit,
        )
    }
    pub fn ordered(&self, k: Key) -> Vec<usize> {
        let mut ids = self.page(k, 0, usize::MAX);
        ids.sort_unstable_by_key(|&i| {
            let (a, b) = self.graph.edges[i];
            (
                pair(self.owner[a as usize], self.owner[b as usize]) == (k.0, k.1),
                i,
            )
        });
        ids
    }
}
/// Replace the second endpoint of selected records by distinct per-source
/// containers. Original source leaves and edge ordinals stay fixed.
pub fn replace(g: &mut Graph, percent: usize, seed: u64) {
    let ids: Vec<_> = (0..g.parent.len() as u32).filter(|&x| !g.leaf(x)).collect();
    let mut rng = synthetic::Random(seed);
    for row in g.edges.chunks_mut(10) {
        for j in 0..row.len() {
            if rng.pick(100) < percent {
                loop {
                    let b = ids[rng.pick(ids.len())];
                    if !row[..j].iter().any(|e| e.1 == b) {
                        row[j].1 = b;
                        break;
                    }
                }
            }
        }
    }
}
