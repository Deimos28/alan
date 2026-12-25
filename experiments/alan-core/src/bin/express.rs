use alan_core::{
    cut::Cut,
    range::{Index, Partition},
    workloads::*,
    *,
};
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::time::Instant;
struct Tracking;
static BYTES: AtomicUsize = AtomicUsize::new(0);
static ALLOCS: AtomicUsize = AtomicUsize::new(0);
static LIVE: AtomicUsize = AtomicUsize::new(0);
// SAFETY: forward unchanged layouts and pointers to System. The counters
// perform no allocation and the benchmark is single threaded.
unsafe impl GlobalAlloc for Tracking {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            BYTES.fetch_add(l.size(), Relaxed);
            ALLOCS.fetch_add(1, Relaxed);
            LIVE.fetch_add(l.size(), Relaxed);
        }
        p
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        LIVE.fetch_sub(l.size(), Relaxed);
        System.dealloc(p, l)
    }
}
#[global_allocator]
static A: Tracking = Tracking;
fn mem(field: &str) -> usize {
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
fn cpu() -> i64 {
    // Linux x86_64 CLOCK_THREAD_CPUTIME_ID and timespec.
    unsafe extern "C" {
        fn clock_gettime(id: i32, t: *mut i64) -> i32;
    }
    let mut t = [0i64; 2];
    // SAFETY: timespec is two aligned longs on this benchmark host.
    assert_eq!(unsafe { clock_gettime(3, t.as_mut_ptr()) }, 0);
    t[0] * 1000000000 + t[1]
}
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [dist, n, f, steps, seed, mode] = args.as_slice() else {
        panic!("dist n fanout steps seed mode")
    };
    let n = n.parse().unwrap();
    let f = f.parse().unwrap();
    let steps = steps.parse().unwrap();
    let seed = seed.parse().unwrap();
    let start = Instant::now();
    let g = if f == 0 {
        graph(n, dist, seed)
    } else {
        reporting::wide(n, f, dist, seed)
    };
    let gen = start.elapsed().as_micros();
    let seq = if f == 0 {
        ops(&g, "mixed", steps, seed)
    } else {
        vec![(0, -1); steps * 2]
    };
    let base = LIVE.load(Relaxed);
    let t = Instant::now();
    let idx = Index::new(&g, Partition::Exact);
    let build = t.elapsed().as_micros();
    let shared = LIVE.load(Relaxed) - base;
    let peak = mem("VmHWM");
    let rss = mem("VmRSS");
    let t = Instant::now();
    let mut v = match mode.as_str() {
        "base" => Cut::initial(&g, &idx),
        "split" => Cut::reporting(&g, &idx, 0),
        "auto" => Cut::reporting(&g, &idx, 32),
        _ => panic!(),
    };
    let init = t.elapsed().as_micros();
    let mut max_session = 0;
    for (i, (x, _)) in seq.into_iter().enumerate() {
        let mut m = Metrics::default();
        let live = LIVE.load(Relaxed);
        let alloc = ALLOCS.load(Relaxed);
        let bytes = BYTES.load(Relaxed);
        let clock = cpu();
        let t = Instant::now();
        v.toggle(&g, &idx, x as u32, &mut m);
        let ns = t.elapsed().as_nanos();
        let cpu_ns = cpu() - clock;
        let freed = BYTES.load(Relaxed) - bytes + live - LIVE.load(Relaxed);
        let allocs = ALLOCS.load(Relaxed) - alloc;
        let allocated = BYTES.load(Relaxed) - bytes;
        max_session = max_session.max(v.bytes());
        let phase = if f == 0 {
            "mixed"
        } else if i % 2 == 0 {
            "expand"
        } else {
            "collapse"
        };
        let Metrics {
            rectangles,
            empty,
            raw,
            cells,
            emitted,
            locate,
            refine,
            update,
            ..
        } = m;
        println!("{dist},{n},{f},{seed},{mode},{phase},{i},{ns},{cpu_ns},{locate},{refine},{update},{rectangles},{empty},{cells},{raw},{emitted},{},{allocs},{allocated},{freed}",v.groups.len());
    }
    let final_peak = mem("VmHWM");
    let final_rss = mem("VmRSS");
    eprintln!("{dist},{n},{f},{seed},{mode},{gen},{build},{init},{shared},{rss},{peak},{max_session},{final_rss},{final_peak}");
}
