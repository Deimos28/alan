//! Optional per-view bounded cache. Counts depend on two snapshot intervals
//! only, so changing the opposite endpoint needs no invalidation.
use super::{range::Index, *};
use std::time::Instant;

#[derive(Default, Clone)]
struct Entry {
    key: Pair,
    count: u32,
    pending_ns: u64,
}
pub struct Cache {
    slots: Vec<Entry>,
    pub ahead: bool,
    pub prepared: usize,
    pub consumed: usize,
    unused: u128,
}
impl Cache {
    pub fn new(bytes: usize, ahead: bool) -> Self {
        let n = bytes / std::mem::size_of::<Entry>();
        assert!(n > 0);
        Self {
            slots: vec![Entry::default(); n],
            ahead,
            prepared: 0,
            consumed: 0,
            unused: 0,
        }
    }
    pub fn bytes(&self) -> usize {
        self.slots.len() * std::mem::size_of::<Entry>()
    }
    pub fn unused(&self) -> u128 {
        self.unused
    }
    pub fn query<const PREFETCH: bool>(
        &mut self,
        g: &Graph,
        index: &Index,
        x: u32,
        y: u32,
        m: &mut Metrics,
    ) -> u32 {
        let key = pair(x, y);
        // Mix both halves before reducing to a slot. Empty keys are (0,0).
        let mut hash = (key.0 as u64) << 32 | key.1 as u64;
        hash = (hash ^ (hash >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        hash = (hash ^ (hash >> 27)).wrapping_mul(0x94d049bb133111eb);
        let pos = ((hash ^ (hash >> 31)) as usize) % self.slots.len();
        let slot = &mut self.slots[pos];
        if slot.key == key {
            if !PREFETCH {
                m.hits += 1;
                if slot.pending_ns > 0 {
                    self.consumed += 1;
                    self.unused -= slot.pending_ns as u128;
                    slot.pending_ns = 0;
                }
            }
            return slot.count;
        }
        let start = PREFETCH.then(Instant::now);
        let count = index.count(g, x, y, m);
        // Evicted preparation remains charged to unused unless consumed.
        let pending_ns = if let Some(t) = start {
            let ns = t.elapsed().as_nanos().max(1);
            self.prepared += 1;
            self.unused += ns;
            ns as u64
        } else {
            m.misses += 1;
            0
        };
        *slot = Entry {
            key,
            count,
            pending_ns,
        };
        count
    }
}
