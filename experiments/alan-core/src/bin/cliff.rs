//! Reproduce Experiment 3's aggregation loop in independent processes.
mod support;
use alan_core::{
    attributes::attr,
    cut::Cut,
    range::{weights::Sums, Index, Partition},
    workloads::*,
    *,
};
use std::{collections::HashMap, sync::atomic::Ordering::Relaxed, time::Instant};
use support::*;
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [n, seed, len, mode] = args.as_slice() else {
        panic!("leaves seed steps fresh|clear")
    };
    let n = n.parse().unwrap();
    let seed = seed.parse().unwrap();
    let steps = len.parse().unwrap();
    let g = graph(n, "uniform", seed);
    let seq = ops(&g, "mixed", steps, seed);
    let t = Instant::now();
    let idx = Index::new(&g, Partition::Exact);
    let build = t.elapsed().as_millis();
    let t = Instant::now();
    let sums = Sums::new(&idx, |j| attr(j).traffic);
    let weights = t.elapsed().as_millis();
    let peak = mem("VmHWM");
    let rss = mem("VmRSS");
    let mut cut = Cut::reporting(&g, &idx, 32);
    let mut cache = HashMap::new();
    let mut maxbytes = 0;
    let mut previous = cut.groups.clone();
    for (i, (x, _)) in seq.into_iter().enumerate() {
        let mut m = Metrics::default();
        let mut total = 0;
        let mut computations = 0;
        let a = ALLOCS.load(Relaxed);
        let b = BYTES.load(Relaxed);
        let live = LIVE.load(Relaxed);
        let c = cpu();
        let t = Instant::now();
        cut.toggle(&g, &idx, x as u32, &mut m);
        let nav = t.elapsed().as_nanos();
        for &(x, y, _) in cut.groups.keys() {
            if mode == "fresh" {
                computations += 1;
                total += sums.sum(&g, x, y)
            } else {
                if cache.len() == 65536 {
                    cache.clear()
                }
                total += *cache.entry((x, y)).or_insert_with(|| {
                    computations += 1;
                    sums.sum(&g, x, y)
                })
            }
        }
        let ns = t.elapsed().as_nanos();
        let cpu_ns = cpu() - c;
        let alloc = ALLOCS.load(Relaxed) - a;
        let bytes = BYTES.load(Relaxed) - b;
        let freed = bytes + live - LIVE.load(Relaxed);
        let kept = cut
            .groups
            .keys()
            .filter(|k| previous.contains_key(k))
            .count();
        let groups = cut.groups.len();
        let add = groups - kept;
        let remove = previous.len() - kept;
        previous.clone_from(&cut.groups);
        maxbytes = maxbytes.max(cut.bytes());
        println!("{mode},uniform,{n},{seed},mixed,0,{i},-1,{x},{groups},{kept},{add},{remove},0,{computations},{kept},{},{},{},{nav},{ns},{cpu_ns},{alloc},{bytes},{freed},0,0,{total},0,0,0,0",m.rectangles,m.cells,m.raw);
    }
    eprintln!(
        "{mode},uniform,{n},{seed},mixed,0,{build},{weights},{rss},{peak},{maxbytes},{},{}",
        cache.capacity() * 17,
        mem("VmRSS")
    );
}
