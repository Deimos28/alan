use alan_core::{workloads::*, *};
use std::{collections::HashSet, time::Instant};

trait Engine {
    fn groups(&self) -> &Groups;
    fn toggle(&mut self, g: &Graph, x: usize, m: &mut Metrics);
    fn prepare(&mut self, _: &Graph, _: usize, _: &mut Metrics) {}
    fn page(&self, g: &Graph, k: Key) -> Vec<usize>;
    fn stats(&self) -> (usize, usize, u128) {
        (0, 0, 0)
    }
    fn session(&self, g: &Graph) -> usize {
        g.parent.len() * 5 + self.groups().capacity() * 17
    }
}
struct Local {
    index: range::Index,
    v: cut::Cut,
    cache: Option<cache::Cache>,
}
impl Engine for Local {
    fn groups(&self) -> &Groups {
        &self.v.groups
    }
    fn toggle(&mut self, g: &Graph, x: usize, m: &mut Metrics) {
        self.v
            .cached(g, &self.index, x as u32, m, self.cache.as_mut())
    }
    fn prepare(&mut self, g: &Graph, x: usize, m: &mut Metrics) {
        if let Some(c) = &mut self.cache {
            self.v.prepare(g, &self.index, x as u32, c, m)
        }
    }
    fn stats(&self) -> (usize, usize, u128) {
        self.cache
            .as_ref()
            .map_or((0, 0, 0), |c| (c.prepared, c.consumed, c.unused()))
    }
    fn page(&self, g: &Graph, k: Key) -> Vec<usize> {
        self.index.page(g, k.0, k.1, 0, 32)
    }
    fn session(&self, _: &Graph) -> usize {
        self.v.bytes()
    }
}
struct Old {
    c: csr::Csr,
    m: matrix::Matrix,
    v: View,
    profile: bool,
}
impl Engine for Old {
    fn groups(&self) -> &Groups {
        &self.v.groups
    }
    fn toggle(&mut self, g: &Graph, x: usize, m: &mut Metrics) {
        if self.profile {
            self.m.measured::<true>(g, &self.c, &mut self.v, x, m);
        } else {
            self.m.toggle(g, &self.c, &mut self.v, x);
        }
    }
    fn page(&self, g: &Graph, k: Key) -> Vec<usize> {
        g.ids(&self.v, k).into_iter().take(32).collect()
    }
}
fn mem(name: &str) -> usize {
    std::fs::read_to_string("/proc/self/status")
        .unwrap()
        .lines()
        .find(|s| s.starts_with(name))
        .unwrap()
        .split_whitespace()
        .nth(1)
        .unwrap()
        .parse::<usize>()
        .unwrap()
        * 1024
}
fn visible(g: &Graph, open: &HashSet<usize>) -> (usize, usize) {
    let (mut i, mut n, mut split) = (0, 0, 0);
    while i < g.parent.len() {
        n += 1;
        if open.contains(&i) {
            split += usize::from(depth(g, i) == 2);
            i += 1
        } else {
            i = g.end[i] as usize
        }
    }
    (n, split)
}
fn main() {
    let a: Vec<_> = std::env::args().skip(1).collect();
    let [algo, size, dist, trace, len, seed, rep] = a.as_slice() else {
        panic!("algorithm leaves distribution trace length seed repetition")
    };
    let n = size.parse().unwrap();
    let s = seed.parse().unwrap();
    let start = Instant::now();
    let g = graph(n, dist, s);
    let gen = start.elapsed().as_millis();
    let seq = ops(&g, trace, len.parse().unwrap(), s);
    let rss0 = mem("VmRSS");
    let now = Instant::now();
    let index;
    let mut e: Box<dyn Engine> = match algo.as_str() {
        "matrix" | "plain" => {
            let c = csr::Csr::new(&g);
            let m = matrix::Matrix::new(&g);
            index = now.elapsed().as_micros();
            let v = m.initial(&g);
            Box::new(Old {
                c,
                m,
                v,
                profile: algo == "matrix",
            })
        }
        "range" | "width" | "volume" | "cache" | "ahead" => {
            use range::Partition::*;
            let part = match algo.as_str() {
                "width" => Width(64),
                "volume" => Volume(640),
                _ => Exact,
            };
            let idx = range::Index::new(&g, part);
            index = now.elapsed().as_micros();
            let v = cut::Cut::initial(&g, &idx);
            Box::new(Local {
                index: idx,
                v,
                cache: matches!(algo.as_str(), "ahead" | "cache")
                    .then(|| cache::Cache::new(1024 * 1024, algo == "ahead")),
            })
        }
        _ => panic!(),
    };
    let init = now.elapsed().as_micros() - index;
    let rss1 = mem("VmRSS");
    // Degree prefix is strictly instrumentation, built after sampling index RSS.
    let mut degree = vec![0u32; g.parent.len() + 1];
    for &(a, b) in &g.edges {
        degree[a as usize + 1] += 1;
        degree[b as usize + 1] += 1
    }
    for i in 1..degree.len() {
        degree[i] += degree[i - 1]
    }
    let mut open = HashSet::new();
    let mut nodes = roots(&g).len();
    let mut split = 0;
    let mut inspector = false;
    let mut session = 0;
    for (i, &(x, stage)) in seq.iter().enumerate() {
        let meta = Instant::now();
        let end = g.end[x] as usize;
        let expand = !open.contains(&x);
        let before = e.groups().len();
        let sum = |groups: &Groups| {
            groups
                .iter()
                .filter(|((a, b, _), _)| {
                    (x..end).contains(&(*a as usize)) || (x..end).contains(&(*b as usize))
                })
                .map(|(_, v)| *v as usize)
                .sum::<usize>()
        };
        let old = sum(e.groups());
        let mut m = Metrics::default();
        let pre = meta.elapsed().as_nanos();
        let prior = e.stats();
        let t = Instant::now();
        e.toggle(&g, x, &mut m);
        let elapsed = t.elapsed().as_nanos();
        e.prepare(&g, x, &mut m);
        let (prepared, consumed, waste) = e.stats();
        if i + 1 == seq.len() {
            m.wasted = waste
        }
        let extra = if matches!(algo.as_str(), "ahead" | "cache") {
            format!(",{},{}", prepared - prior.0, consumed - prior.1)
        } else {
            String::new()
        };
        let post = Instant::now();
        if expand {
            open.insert(x);
        } else {
            open.remove(&x);
        }
        let new = sum(e.groups());
        let (next, blocks) = visible(&g, &open);
        let crossing = old.min(new);
        let affected = old.max(new);
        let incident = ((degree[end] - degree[x]) as usize + crossing) / 2;
        assert!(affected <= incident);
        let after = e.groups().len();
        let d = depth(&g, x);
        let sub = end - x;
        session = session.max(e.session(&g));
        let overhead = pre + post.elapsed().as_nanos();
        let mut inspect = 0;
        let mut weight = 0;
        if !inspector && trace == "mixed" && algo != "plain" {
            if let Some(&k) = e
                .groups()
                .iter()
                .filter(|(_, w)| **w == 1)
                .map(|(k, _)| k)
                .min()
            {
                let tic = Instant::now();
                let page = e.page(&g, k);
                inspect = tic.elapsed().as_nanos();
                assert_eq!(page.len(), 1);
                inspector = true;
                weight = 1
            }
        }
        if i + 1 == seq.len() && algo != "plain" && trace != "mixed" && algo != "matrix" {
            if let Some((&k, &w)) = e.groups().iter().max_by_key(|(k, w)| (**w, **k)) {
                let tic = Instant::now();
                let page = e.page(&g, k);
                inspect = tic.elapsed().as_nanos();
                assert_eq!(page.len(), 32.min(w as usize));
                weight = w;
            }
        }
        let Metrics {
            raw,
            cells,
            locate,
            refine,
            proxy,
            update,
            hits,
            misses,
            cache_bytes,
            prep,
            wasted,
            ..
        } = m;
        println!("{algo},{n},{dist},{trace},{s},{rep},{i},{stage},{x},{expand},{d},{sub},{incident},{raw},{cells},{affected},{split},{blocks},{nodes},{next},{before},{after},{hits},{misses},{locate},{refine},{proxy},{update},{elapsed},{prep},{wasted},{cache_bytes},{overhead},{weight},{inspect}{extra}");
        nodes = next;
        split = blocks;
    }
    let rss = mem("VmRSS");
    let peak = mem("VmHWM");
    eprintln!("{algo},{n},{dist},{trace},{s},{rep},{gen},{index},{init},{rss0},{rss1},{rss},{peak},{session}");
}
