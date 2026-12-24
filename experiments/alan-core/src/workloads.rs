use super::*;
pub fn graph(n: usize, kind: &str, seed: u64) -> Graph {
    if kind != "disjoint" {
        return synthetic::generate(n, n * 10, kind, seed);
    }
    assert_eq!(n % 16, 0);
    let mut g = synthetic::generate(n, n * 10, "uniform", seed);
    let leaves: Vec<_> = (0..g.parent.len() as u32).filter(|&x| g.leaf(x)).collect();
    // Each root owns an independent half-ring. No cross-root pairs.
    let mut rng = synthetic::Random(seed);
    let size = n / 16;
    for (i, row) in g.edges.chunks_exact_mut(10).enumerate() {
        for j in 0..10 {
            loop {
                let b = leaves[i / size * size + (i + 1 + rng.pick(size / 2 - 1)) % size];
                if !row[..j].iter().any(|e| e.1 == b) {
                    row[j].1 = b;
                    break;
                }
            }
        }
    }
    g
}
pub fn children(g: &Graph, x: usize) -> Vec<usize> {
    let mut i = x + 1;
    let mut out = vec![];
    while i < g.end[x] as usize {
        out.push(i);
        i = g.end[i] as usize
    }
    out
}
pub fn roots(g: &Graph) -> Vec<usize> {
    let mut i = 0;
    let mut out = vec![];
    while i < g.parent.len() {
        out.push(i);
        i = g.end[i] as usize
    }
    out
}
pub fn depth(g: &Graph, mut x: usize) -> usize {
    let mut d = 0;
    while g.parent[x] as usize != x {
        x = g.parent[x] as usize;
        d += 1
    }
    d
}
/// -1 denotes a setup operation or a regular trace. Nonnegative stages
/// identify just the ten probes at that number of distant split blocks.
pub fn ops(g: &Graph, kind: &str, len: usize, seed: u64) -> Vec<(usize, i32)> {
    let r = roots(g);
    if kind == "locality" {
        let blocks = children(g, 1);
        assert_eq!(blocks.len(), 8);
        let mut v = vec![(0, -1), (1, -1)];
        let mut prev = 0;
        for stage in [0, 1, 2, 4, 8] {
            for &b in &blocks[prev..stage] {
                v.push((b, -1))
            }
            v.extend([(r[7], stage as i32); 10]);
            prev = stage;
        }
        return v;
    }
    if kind == "reopen" {
        return [r[0], r[7], r[15], r[0], r[7], r[15]]
            .into_iter()
            .cycle()
            .take(len)
            .map(|x| (x, -1))
            .collect();
    }
    synthetic::trace(g, kind, len, seed + 1)
        .into_iter()
        .map(|x| (x, -1))
        .collect()
}
#[test]
fn disconnected() {
    let g = graph(10000, "disjoint", 42);
    let r = roots(&g);
    for (a, b) in &g.edges {
        assert_eq!(
            r.partition_point(|x| *x <= *a as usize),
            r.partition_point(|x| *x <= *b as usize)
        )
    }
    assert_eq!(ops(&g, "locality", 0, 42).len(), 60);
}
