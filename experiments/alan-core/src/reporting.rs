//! A sibling slice is a contiguous DFS interval. Split the triangle
//! recursively, then distribute each nonzero cross-rectangle by mass.
use super::{range::Index, *};
struct Search<'a> {
    g: &'a Graph,
    index: &'a Index,
    m: &'a mut Metrics,
    add: &'a mut Vec<(u32, u32, u32)>,
}
impl Search<'_> {
    fn span(&self, x: &[usize]) -> Pair {
        (x[0] as u32, self.g.end[x[x.len() - 1]])
    }
    fn count(&mut self, a: &[usize], b: &[usize]) -> u32 {
        self.index
            .rectangle(self.g, self.span(a), self.span(b), self.m)
    }
    fn cross(&mut self, a: &[usize], b: &[usize], n: u32) {
        if n == 0 {
            return;
        }
        if a.len() == 1 && b.len() == 1 {
            self.add.push((a[0] as u32, b[0] as u32, n));
            return;
        }
        if a.len() >= b.len() {
            let (l, r) = a.split_at(a.len() / 2);
            let w = self.count(l, b);
            self.cross(l, b, w);
            self.cross(r, b, n - w);
        } else {
            let (l, r) = b.split_at(b.len() / 2);
            let w = self.count(a, l);
            self.cross(a, l, w);
            self.cross(a, r, n - w);
        }
    }
    fn triangle(&mut self, x: &[usize]) {
        if x.len() < 2 {
            return;
        }
        let (a, b) = x.split_at(x.len() / 2);
        self.triangle(a);
        self.triangle(b);
        let n = self.count(a, b);
        self.cross(a, b, n);
    }
}
pub(crate) fn discover(
    g: &Graph,
    index: &Index,
    kids: &[usize],
    links: Vec<(u32, u32)>,
    m: &mut Metrics,
    add: &mut Vec<(u32, u32, u32)>,
) {
    let mut q = Search { g, index, m, add };
    q.triangle(kids);
    for (y, n) in links {
        if (y as usize) < kids[0] {
            q.cross(&[y as usize], kids, n)
        } else {
            q.cross(kids, &[y as usize], n)
        }
    }
}
/// One wide root. External and disconnected controls add singleton roots.
pub fn wide(n: usize, f: usize, d: &str, seed: u64) -> Graph {
    assert!(f >= 2 && n >= 2 * f);
    let mut p = vec![0];
    let mut leaves = Vec::with_capacity(n);
    let mut start = vec![];
    for i in 0..f {
        let x = p.len() as u32;
        p.push(0);
        start.push(x + 1);
        for _ in i * n / f..(i + 1) * n / f {
            leaves.push(p.len() as u32);
            p.push(x)
        }
    }
    let mut rng = synthetic::Random(seed);
    let mut edges = vec![];
    match d {
        "empty" => {}
        "chain" => edges.extend(leaves.windows(2).map(|w| (w[0], w[1]))),
        "star" => edges.extend(start[1..].iter().map(|&x| (start[0], x))),
        "random" => {
            for _ in 0..f * 3 {
                let i = rng.pick(f);
                let j = (i + 1 + rng.pick(f - 1)) % f;
                edges.push((start[i], start[j]))
            }
        }
        "cluster" | "dense" => {
            for (i, &x) in start.iter().enumerate() {
                let a = if d == "dense" { 0 } else { i / 16 * 16 };
                for &y in &start[a..i] {
                    edges.push((x, y))
                }
            }
        }
        "external" | "disjoint" => {
            for &x in &start {
                let y = p.len() as u32;
                p.push(y);
                if d == "external" {
                    edges.push((x, y))
                } else {
                    p.push(y + 1);
                    edges.push((y, y + 1))
                }
            }
        }
        _ => panic!(),
    }
    Graph::new(p, edges)
}
