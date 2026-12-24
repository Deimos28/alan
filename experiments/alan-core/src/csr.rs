use super::*;
pub struct Csr {
    pub(crate) offsets: Vec<u32>,
    pub(crate) ids: Vec<u32>,
}
impl Csr {
    pub fn new(g: &Graph) -> Self {
        let mut offsets = vec![0u32; g.parent.len() + 1];
        assert!(g.edges.len() < u32::MAX as usize / 2);
        for &(a, b) in &g.edges {
            offsets[a as usize] += 1;
            if a != b {
                offsets[b as usize] += 1
            }
        }
        let mut total = 0;
        for x in &mut offsets {
            total += *x;
            *x = total
        }
        let mut ids = vec![0; total as usize];
        for (i, &(a, b)) in g.edges.iter().enumerate() {
            for &j in &[a, b][..if a == b { 1 } else { 2 }] {
                let p = &mut offsets[j as usize];
                *p -= 1;
                ids[*p as usize] = i as u32;
            }
        }
        Self { offsets, ids }
    }
    // Two passes avoid storing an unbounded undo list. Visit internal pairs
    // only at the first endpoint.
    pub fn toggle(&self, g: &Graph, v: &mut View, x: usize) -> usize {
        self.measured::<false>(g, v, x, &mut Metrics::default())
    }
    pub fn measured<const PROFILE: bool>(
        &self,
        g: &Graph,
        v: &mut View,
        x: usize,
        metrics: &mut Metrics,
    ) -> usize {
        let end = g.end[x] as usize;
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
            let scan = PROFILE.then(std::time::Instant::now);
            if PROFILE {
                metrics.raw += (self.offsets[end] - self.offsets[x]) as usize;
            }
            for j in x..end {
                for &id in &self.ids[self.offsets[j] as usize..self.offsets[j + 1] as usize] {
                    let (a, b) = g.edges[id as usize];
                    if a != b && j == b as usize && (x..end).contains(&(a as usize)) {
                        continue;
                    }
                    work += 1;
                    if let Some(k) = g.key(v, id as usize) {
                        if add {
                            *v.groups.entry(k).or_default() += 1
                        } else {
                            let count = v.groups.get_mut(&k).unwrap();
                            *count -= 1;
                            if *count == 0 {
                                v.groups.remove(&k);
                            }
                        }
                    }
                }
            }
            if let Some(t) = scan {
                metrics.refine += t.elapsed().as_nanos()
            }
        }
        work / 2
    }
}
