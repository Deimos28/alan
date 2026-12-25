use std::collections::HashMap;
mod support;
use alan_core::{
    attributes::*,
    cut::Cut,
    range::{weights::Sums, Index, Partition},
    workloads::*,
    *,
};
use std::sync::atomic::Ordering::Relaxed;
use std::time::Instant;
use support::*;
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [n, mode, seed, steps] = args.as_slice() else {
        panic!("n predicate seed steps")
    };
    let n = n.parse().unwrap();
    let seed = seed.parse().unwrap();
    let steps = steps.parse().unwrap();
    let mut g = graph(n, "uniform", seed);
    let seq = ops(&g, "mixed", steps, seed);
    let t = Instant::now();
    let ids = select(&mut g, mode);
    let filter = t.elapsed().as_micros();
    let f = ids.len();
    let t = Instant::now();
    let idx = Index::new(&g, Partition::Exact);
    let build = t.elapsed().as_micros();
    let rss = mem("VmRSS");
    let base = LIVE.load(Relaxed);
    let t = Instant::now();
    let sums = Sums::new(&idx, |j| attr(ids[j as usize]).traffic);
    let sum_build = t.elapsed().as_micros();
    let extra = LIVE.load(Relaxed) - base;
    let peak = mem("VmHWM");
    let weighted = mem("VmRSS");
    let t = Instant::now();
    let mut v = Cut::reporting(&g, &idx, 32);
    let init = t.elapsed().as_micros();
    let mut max_session = 0;
    let mut cache = HashMap::new();
    let mut max_cache = 0;
    for (i, (x, _)) in seq.into_iter().enumerate() {
        let mut m = Metrics::default();
        let a = ALLOCS.load(Relaxed);
        let b = BYTES.load(Relaxed);
        let clock = cpu();
        let t = Instant::now();
        v.toggle(&g, &idx, x as u32, &mut m);
        let ns = t.elapsed().as_nanos();
        let cpu_ns = cpu() - clock;
        let bytes = BYTES.load(Relaxed) - b;
        let allocs = ALLOCS.load(Relaxed) - a;
        max_session = max_session.max(v.bytes());
        let t = Instant::now();
        let mut visible = 0;
        let mut heavy = 0;
        for &w in v.groups.values() {
            if mode == "calls" {
                let (show, style) = display(w);
                if show {
                    visible += 1;
                    heavy += usize::from(style == "heavy")
                }
            } else {
                visible += 1
            }
        }
        let post = t.elapsed().as_nanos();
        let t = Instant::now();
        let total: u64 = v.groups.keys().map(|&(x, y, _)| sums.sum(&g, x, y)).sum();
        let query = t.elapsed().as_nanos();
        let mut misses = 0;
        let t = Instant::now();
        let mut cached = 0;
        for &(x, y, _) in v.groups.keys() {
            if cache.len() == 65536 {
                cache.clear()
            }
            cached += *cache.entry((x, y)).or_insert_with(|| {
                misses += 1;
                sums.sum(&g, x, y)
            });
        }
        let cache_ns = t.elapsed().as_nanos();
        assert_eq!(total, cached);
        max_cache = max_cache.max(cache.capacity() * 17);
        // Compare one exact sum to a full membership scan on the same pair.
        let mut members = 0;
        let mut scan_ns = 0;
        let mut inspect = 0;
        if let Some((&(x, y, _), &w)) = v.groups.iter().min_by_key(|(k, w)| (**w, **k)) {
            let t = Instant::now();
            let z = sums.sum(&g, x, y);
            inspect = t.elapsed().as_nanos();
            let t = Instant::now();
            let s = scan(&g, &idx, &ids, (x, y));
            scan_ns = t.elapsed().as_nanos();
            members = s.ids.len();
            assert_eq!(members, w as usize);
            assert_eq!(s.sum, z);
            std::hint::black_box(s);
        }
        println!("uniform,{n},{f},{seed},{mode},mixed,{i},{ns},{cpu_ns},{query},{cache_ns},{post},{inspect},{scan_ns},{},{},{},{},{},{allocs},{bytes},{members},{visible},{heavy},{misses},{total}",m.rectangles,m.empty,m.cells,m.raw,v.groups.len());
    }
    eprintln!("{n},{mode},{seed},{f},{filter},{build},{sum_build},{init},{extra},{rss},{weighted},{peak},{max_session},{max_cache},{}",mem("VmRSS"));
}
