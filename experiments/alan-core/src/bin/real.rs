//! Experiment 5 driver for graphs extracted from real code.
//!   real trace <graph> <steps> <seed>
//!   real stats <graph> | real stats synthetic <kind> <leaves>
//!   real run <full|csr|range> <graph> <trace> [per-step.csv]
#[allow(dead_code)]
mod support;
use alan_core::{endpoints::Endpoints, real::*, *};
use std::io::Write;
use std::time::Instant;
use support::mem;
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    match args.as_slice() {
        ["trace", path, steps, seed] => {
            let (parent, _) = load(path);
            let g = forest(&parent);
            for x in synthetic::trace(&g, "mixed", steps.parse().unwrap(), seed.parse().unwrap()) {
                println!("{x}")
            }
        }
        ["stats", "synthetic", kind, n] => {
            let g = workloads::graph(n.parse().unwrap(), kind, 42);
            for (k, v) in stats(&g.parent, &g.edges) {
                println!("{k}\t{v}")
            }
        }
        ["stats", path] => {
            let (parent, edges) = load(path);
            for (k, v) in stats(&parent, &edges) {
                println!("{k}\t{v}")
            }
        }
        ["run", engine, path, trace, rest @ ..] => run(engine, path, trace, rest.first().copied()),
        _ => panic!("see the header of src/bin/real.rs"),
    }
}
fn run(engine: &str, path: &str, trace: &str, steps_out: Option<&str>) {
    let t = Instant::now();
    let (parent, edges) = load(path);
    let (n, m) = (parent.len(), edges.len());
    let ops: Vec<usize> = std::fs::read_to_string(trace)
        .unwrap()
        .lines()
        .map(|l| l.parse().unwrap())
        .collect();
    let load_ms = t.elapsed().as_millis();
    let mut rows = vec![];
    let mut times = vec![];
    let (build_ms, index_ms, init_us);
    if engine == "range" {
        let t = Instant::now();
        let e = Endpoints::build(parent, edges);
        build_ms = t.elapsed().as_millis();
        index_ms = 0;
        let t = Instant::now();
        let mut v = e.initial();
        let mut out = Groups::new();
        e.render(&v, &mut out, &mut Metrics::default());
        init_us = t.elapsed().as_micros();
        for &x in &ops {
            let mut metrics = Metrics::default();
            let t = Instant::now();
            e.toggle(&mut v, x, &mut metrics);
            e.render(&v, &mut out, &mut metrics);
            let ns = t.elapsed().as_nanos();
            times.push(ns);
            rows.push((x, ns, out.len(), 0));
        }
    } else {
        // Graph::new runs the static shadow pass: every edge touching a
        // container is checked against all edges.
        let t = Instant::now();
        let g = Graph::new(parent, edges);
        build_ms = t.elapsed().as_millis();
        let t = Instant::now();
        let index = (engine == "csr").then(|| csr::Csr::new(&g));
        index_ms = t.elapsed().as_millis();
        let t = Instant::now();
        let mut v = View::new(&g, (0..n).map(|i| !g.leaf(i as u32)).collect());
        init_us = t.elapsed().as_micros();
        for &x in &ops {
            let t = Instant::now();
            match &index {
                Some(index) => {
                    index.toggle(&g, &mut v, x);
                }
                None => {
                    v.closed[x] = !v.closed[x];
                    v.rebuild(&g)
                }
            }
            let ns = t.elapsed().as_nanos();
            times.push(ns);
            let (mut i, mut visible) = (0, 0);
            while i < n {
                visible += 1;
                i = if v.closed[i] { g.end[i] as usize } else { i + 1 }
            }
            rows.push((x, ns, v.groups.len(), visible));
        }
    }
    if let Some(p) = steps_out {
        let mut f = std::fs::File::create(p).unwrap();
        writeln!(f, "step,node,ns,groups,visible_nodes").unwrap();
        for (i, (x, ns, groups, visible)) in rows.iter().enumerate() {
            writeln!(f, "{i},{x},{ns},{groups},{visible}").unwrap()
        }
    }
    times.sort_unstable();
    let q = |p: usize| times[(times.len() * p).div_ceil(100) - 1] as f64 / 1000.;
    println!(
        "{engine},{n},{m},{load_ms},{build_ms},{index_ms},{init_us},{},{:.1},{:.1},{:.1},{},{},{},{}",
        ops.len(),
        q(50),
        q(95),
        q(100),
        rows.iter().map(|r| r.2).max().unwrap(),
        rows.last().unwrap().2,
        mem("VmRSS"),
        mem("VmHWM")
    )
}
