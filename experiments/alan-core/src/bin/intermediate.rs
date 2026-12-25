mod support;
use alan_core::{endpoints::*, workloads::*, *};
use std::sync::atomic::Ordering::Relaxed;
use std::time::Instant;
use support::*;
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [n, ratio, seed, steps] = args.as_slice() else {
        panic!("n percent seed steps")
    };
    let n = n.parse().unwrap();
    let ratio = ratio.parse().unwrap();
    let seed = seed.parse().unwrap();
    let steps = steps.parse().unwrap();
    if n == 0 {
        let edges: Vec<_> = (0..steps)
            .map(|i| if i % 2 == 0 { (0, 2) } else { (2, 0) })
            .collect();
        for i in 0..5 {
            let t = Instant::now();
            let g = Graph::new(vec![0, 0, 2], edges.clone());
            std::hint::black_box(&g);
            let full = t.elapsed().as_nanos();
            let t = Instant::now();
            let e = Endpoints::build(vec![0, 0, 2], edges.clone());
            std::hint::black_box(&e);
            println!("{steps},{i},{full},{}", t.elapsed().as_nanos());
        }
        return;
    }
    let t = Instant::now();
    let mut g = graph(n, "uniform", seed);
    let seq = ops(&g, "mixed", steps, seed);
    replace(&mut g, ratio, seed + 7);
    let intermediate = g.edges.iter().filter(|(_, y)| !g.leaf(*y)).count();
    let gen = t.elapsed().as_micros();
    let t = Instant::now();
    let e = Endpoints::build(std::mem::take(&mut g.parent), std::mem::take(&mut g.edges));
    drop(g);
    let build = t.elapsed().as_micros();
    let peak = mem("VmHWM");
    let rss = mem("VmRSS");
    let t = Instant::now();
    let mut v = e.initial();
    let mut out = Groups::new();
    e.render(&v, &mut out, &mut Metrics::default());
    let init = t.elapsed().as_micros();
    let mut max_session = 0;
    for (i, (x, _)) in seq.into_iter().enumerate() {
        let mut m = Metrics::default();
        let a = ALLOCS.load(Relaxed);
        let b = BYTES.load(Relaxed);
        let clock = cpu();
        let t = Instant::now();
        e.toggle(&mut v, x, &mut m);
        let split = t.elapsed().as_nanos();
        e.render(&v, &mut out, &mut m);
        let ns = t.elapsed().as_nanos();
        let cpu_ns = cpu() - clock;
        let bytes = BYTES.load(Relaxed) - b;
        let allocs = ALLOCS.load(Relaxed) - a;
        max_session = max_session.max(v.bytes() + out.capacity() * 17);
        let (&k, &members) = out.iter().min_by_key(|(k, _)| **k).unwrap();
        let t = Instant::now();
        let page = e.page(k, 0, 32);
        let inspect = t.elapsed().as_nanos();
        assert_eq!(page.len(), 32.min(members as usize));
        println!("uniform,{n},{ratio},{seed},atoms,mixed,{i},{ns},{cpu_ns},{split},{},{inspect},{},{},{},{},{},{allocs},{bytes},{members}",ns-split,m.rectangles,m.empty,m.cells,v.groups.len(),out.len());
    }
    eprintln!(
        "{n},{ratio},{seed},{intermediate},{gen},{build},{init},{rss},{peak},{max_session},{}",
        mem("VmRSS")
    );
}
