use alan_core::{synthetic::*, *};
use std::time::Instant;
fn rss(field: &str) -> usize {
    std::fs::read_to_string("/proc/self/status")
        .unwrap()
        .lines()
        .find(|s| s.starts_with(field))
        .unwrap()
        .split_whitespace()
        .nth(1)
        .unwrap()
        .parse::<usize>()
        .unwrap()
        * 1024
}
fn visible(g: &Graph, v: &View) -> usize {
    let (mut i, mut n) = (0, 0);
    while i < v.closed.len() {
        n += 1;
        i = if v.closed[i] {
            g.end[i] as usize
        } else {
            i + 1
        }
    }
    n
}
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [algo, n, m, kind, pattern, steps, seed] = args.as_slice() else {
        panic!("algorithm leaves edges distribution trace steps seed")
    };
    let n = n.parse().unwrap();
    let m = m.parse().unwrap();
    let steps = steps.parse::<usize>().unwrap();
    let seed = seed.parse().unwrap();
    let start = Instant::now();
    let g = generate(n, m, kind, seed);
    let build = start.elapsed().as_millis();
    let ops = trace(&g, pattern, steps, seed + 1);
    let start = Instant::now();
    let index = start.elapsed().as_millis();
    let start = Instant::now();
    let mut v = View::new(&g, (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect());
    let init = start.elapsed().as_millis();
    let mut times = vec![];
    let mut examined = 0;
    let mut changed = 0;
    let mut max_nodes = 0;
    let mut max_edges = 0;
    for (i, &x) in [ops[0], ops[0]].iter().chain(&ops).enumerate() {
        let before = v.groups.clone();
        let nodes = visible(&g, &v);
        let now = Instant::now();
        let work = match algo.as_str() {
            "full" => {
                v.closed[x] = !v.closed[x];
                v.rebuild(&g);
                m
            }
            _ => panic!("unknown algorithm"),
        };
        let us = now.elapsed().as_nanos() as f64 / 1000.;
        if i < 2 {
            continue;
        }
        times.push(us);
        examined += work;
        let after = visible(&g, &v);
        max_nodes = max_nodes.max(after);
        max_edges = max_edges.max(v.groups.len());
        changed += nodes.abs_diff(after)
            + before
                .iter()
                .filter(|(k, c)| v.groups.get(k) != Some(c))
                .count()
            + v.groups.keys().filter(|k| !before.contains_key(k)).count();
    }
    times.sort_by(f64::total_cmp);
    let q = |p: usize| times[(steps * p).div_ceil(100) - 1];
    let steady = rss("VmRSS:");
    let peak = rss("VmHWM:");
    println!("{algo},{n},{m},{kind},{pattern},{steps},{seed},{},{build},{index},{init},{steady},{peak},{:.3},{:.3},{:.3},{:.3},{},{},{max_nodes},{max_edges}",g.parent.len(),q(50),q(95),q(99),q(100),examined/steps,changed/steps)
}
