use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

struct Tracking;
pub static BYTES: AtomicUsize = AtomicUsize::new(0);
pub static ALLOCS: AtomicUsize = AtomicUsize::new(0);
pub static LIVE: AtomicUsize = AtomicUsize::new(0);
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
pub fn mem(field: &str) -> usize {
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
pub fn cpu() -> i64 {
    // Linux x86_64 CLOCK_THREAD_CPUTIME_ID and timespec.
    unsafe extern "C" {
        fn clock_gettime(id: i32, t: *mut i64) -> i32;
    }
    let mut t = [0i64; 2];
    // SAFETY: timespec is two aligned longs on this benchmark host.
    assert_eq!(unsafe { clock_gettime(3, t.as_mut_ptr()) }, 0);
    t[0] * 1000000000 + t[1]
}
