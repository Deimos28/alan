use super::*;
pub struct Random(pub u64);
impl Random {
    pub fn pick(&mut self, n: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((self.0 >> 32) as usize) % n
    }
}
pub(crate) fn tree(p: &mut Vec<u32>, leaves: &mut Vec<u32>, parent: Option<u32>, n: usize) {
    let x = p.len() as u32;
    p.push(parent.unwrap_or(x));
    if n == 1 {
        leaves.push(x);
        return;
    }
    let k = if n <= 32 { n } else { 8 };
    for i in 0..k {
        tree(p, leaves, Some(x), n / k + usize::from(i < n % k))
    }
}
/// Each source owns a forward half-ring, so reversed duplicates are impossible.
pub fn generate(n: usize, m: usize, kind: &str, seed: u64) -> Graph {
    assert!(n >= 10000 && m.div_ceil(n) <= 32 && m < u32::MAX as usize / 2);
    let mut rng = Random(seed);
    let mut p = vec![];
    let mut leaves = vec![];
    let mut left = n;
    for i in 0..16 {
        let size = if i == 0 && kind == "uneven" {
            n / 2
        } else {
            left / (16 - i)
        };
        tree(&mut p, &mut leaves, None, size);
        left -= size;
    }
    let mut edges = Vec::with_capacity(m);
    let mut targets = Vec::with_capacity(32);
    for a in 0..n {
        targets.clear();
        let d = m / n + usize::from(a < m % n);
        while targets.len() < d {
            let span = n / 2 - 1;
            let offset = match kind {
                "uniform" | "uneven" => 1 + rng.pick(span),
                "local" => {
                    if rng.pick(100) < 98 {
                        1 + rng.pick(128)
                    } else {
                        1 + rng.pick(span)
                    }
                }
                "dense" if a < n / 16 => n / 16 - a + rng.pick(n / 16),
                "dense" => 1 + rng.pick(span),
                "hub" if targets.is_empty() && a > n / 2 => n - a,
                "hub" => 1 + rng.pick(span),
                "skew" => {
                    let x = rng.pick(n) as f64 / n as f64;
                    let b = (x.powi(4) * n as f64) as usize;
                    let delta = (b + n - a) % n;
                    if delta > 0 && delta <= span {
                        delta
                    } else {
                        1 + rng.pick(span)
                    }
                }
                _ => panic!("unknown distribution"),
            };
            let b = (a + offset) % n;
            if !targets.contains(&b) {
                targets.push(b);
                edges.push((leaves[a], leaves[b]))
            }
        }
    }
    Graph::new(p, edges)
}
/// Start with every internal node closed. A trace contains only visible toggles.
pub fn trace(g: &Graph, pattern: &str, len: usize, seed: u64) -> Vec<usize> {
    let roots: Vec<_> = (0..g.parent.len())
        .filter(|&i| g.parent[i] == i as u32)
        .collect();
    let mut rng = Random(seed);
    let mut closed: Vec<_> = (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect();
    let mut path = vec![0];
    while !g.leaf((*path.last().unwrap() + 1) as u32) {
        path.push(path.last().unwrap() + 1)
    }
    let mut ops = vec![];
    for i in 0..len {
        let x = match pattern {
            "repeat" => roots[7],
            "hub" => 0,
            "adjacent" => roots[[0, 1, 1, 0][i % 4]],
            "drill" => {
                let j = i % (2 * path.len());
                path[j.min(2 * path.len() - 1 - j)]
            }
            "mixed" | "random" => {
                let mut choices = vec![];
                let mut j = 0;
                while j < closed.len() {
                    if !g.leaf(j as u32) {
                        choices.push(j)
                    }
                    j = if closed[j] { g.end[j] as usize } else { j + 1 }
                }
                if pattern == "mixed" && i % 3 != 0 {
                    *choices.iter().find(|&&j| closed[j]).unwrap_or(&0)
                } else {
                    choices[rng.pick(choices.len())]
                }
            }
            _ => panic!("unknown pattern"),
        };
        closed[x] = !closed[x];
        ops.push(x)
    }
    ops
}
#[test]
fn unique() {
    for kind in ["uniform", "local", "hub", "skew", "dense", "uneven"] {
        let g = generate(10000, 100000, kind, 42);
        assert_eq!(
            g.edges
                .iter()
                .map(|&(a, b)| pair(a, b))
                .collect::<std::collections::HashSet<_>>()
                .len(),
            100000
        )
    }
}
