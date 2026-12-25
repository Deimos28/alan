//! Reproducible virtual columns. Canonical ordinals are stable across filters.
use super::*;
#[derive(Clone, Copy)]
pub struct Attr {
    pub kind: u8, // call, ownership, shared resource, co-change
    pub traffic: u8,
    pub confidence: u16, // thousandths
    pub age_days: u8,
    pub reverse: bool,
    pub sample: u16,
}
pub fn attr(i: u32) -> Attr {
    let mut h = (i as u64).wrapping_add(0x9e3779b97f4a7c15);
    h = (h ^ (h >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    h = (h ^ (h >> 27)).wrapping_mul(0x94d049bb133111eb);
    h ^= h >> 31;
    Attr {
        kind: (h & 3) as u8,
        traffic: (h >> 2) as u8,
        confidence: ((h >> 10) as u16) % 1001,
        age_days: ((h >> 26) as u8) % 30,
        reverse: h >> 63 != 0,
        sample: ((h >> 34) as u32 % 1000) as u16,
    }
}
pub fn eligible(mode: &str, id: u32, (a, b): Pair) -> bool {
    let v = attr(id);
    match mode {
        "calls" => v.kind == 0,
        "union" => v.kind == 0 || v.kind == 2,
        "confident" => v.confidence > 800,
        "recent" => v.age_days < 7,
        "entities" => !a.is_multiple_of(5) && !b.is_multiple_of(5),
        "directed" => !v.reverse,
        "s1" => v.sample < 1,
        "s10" => v.sample < 10,
        "s100" => v.sample < 100,
        "s500" => v.sample < 500,
        "all" => true,
        _ => panic!("predicate"),
    }
}
/// Reference operates on original ordinals and walks parents independently.
#[derive(Default, Debug, PartialEq)]
pub struct Stats {
    pub ids: Vec<u32>,
    pub sum: u64,
    pub max: u16,
    pub calls: u32,
    pub forward: u32,
}
pub fn brute(g: &Graph, closed: &[bool], mode: &str) -> HashMap<Pair, Stats> {
    let proxy = |mut x: u32| {
        let mut p = x;
        while g.parent[x as usize] != x {
            x = g.parent[x as usize];
            if closed[x as usize] {
                p = x
            }
        }
        p
    };
    let mut out = HashMap::<Pair, Stats>::new();
    for (i, &(a, b)) in g.edges.iter().enumerate() {
        if !eligible(mode, i as u32, (a, b)) {
            continue;
        }
        let (a, b) = (proxy(a), proxy(b));
        if a == b {
            continue;
        }
        let v = attr(i as u32);
        let s = out.entry(pair(a, b)).or_default();
        s.ids.push(i as u32);
        s.sum += v.traffic as u64;
        s.max = s.max.max(v.confidence);
        s.calls += u32::from(v.kind == 0);
        s.forward += u32::from(if v.reverse { b < a } else { a < b });
    }
    out
}
/// Consume a fresh leaf graph before indexing. Keep canonical IDs and
/// remove records that do not match. Topology does not change.
pub fn select(g: &mut Graph, mode: &str) -> Vec<u32> {
    assert!(!g.hidden.contains(&true) && !g.filtered.contains(&true));
    assert!(g.edges.len() < u32::MAX as usize);
    let mut i = 0u32;
    let mut ids = Vec::new();
    g.edges.retain(|&e| {
        let keep = eligible(mode, i, e);
        if keep {
            ids.push(i)
        }
        i += 1;
        keep
    });
    g.edges.shrink_to_fit();
    ids.shrink_to_fit();
    g.filtered.truncate(ids.len());
    g.shadow.truncate(ids.len());
    ids
}
/// Lazy fallback for attributes without a rank summary.
pub fn scan(g: &Graph, index: &range::Index, ids: &[u32], (a, b): Pair) -> Stats {
    let mut out = Stats::default();
    for j in index.page(g, a, b, 0, usize::MAX) {
        let id = ids[j];
        let v = attr(id);
        out.ids.push(id);
        out.sum += v.traffic as u64;
        out.max = out.max.max(v.confidence);
        out.calls += u32::from(v.kind == 0);
        let (x, y) = g.edges[j];
        out.forward += u32::from((x < y) != v.reverse);
    }
    out.ids.sort_unstable();
    out
}
/// Applied to a call-only cut after lifting. Styling cannot change membership.
pub fn display(calls: u32) -> (bool, &'static str) {
    (calls >= 100, if calls >= 500 { "heavy" } else { "normal" })
}
