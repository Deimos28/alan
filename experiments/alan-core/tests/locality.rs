use alan_core::{
    cut::Cut,
    range::{Index, Partition::*},
    workloads::*,
    *,
};
use std::collections::HashMap;
fn verify(g: &Graph, idx: &Index, v: &Cut, closed: &[bool]) {
    let full = View::new(g, closed.to_vec());
    assert_eq!(v.groups, full.groups);
    let mut ids = HashMap::<Key, Vec<usize>>::new();
    let mut suppressed = 0;
    for (i, &(a, b)) in g.edges.iter().enumerate() {
        if let Some(k) = g.key(&full, i) {
            ids.entry(k).or_default().push(i)
        } else {
            assert_eq!(full.proxy[a as usize], full.proxy[b as usize]);
            suppressed += 1
        }
    }
    assert_eq!(
        v.groups.values().sum::<u32>() as usize + suppressed,
        g.edges.len()
    );
    for ((x, y, _), want) in ids {
        let mut got = idx.page(g, y, x, 0, 3);
        got.extend(idx.page(g, x, y, 3, usize::MAX));
        got.sort_unstable();
        assert_eq!(got, want)
    }
}
fn walk(g: &Graph, ops: &[usize]) {
    for p in [Exact, Width(64), Volume(17)] {
        let idx = Index::new(g, p);
        let mut v = Cut::initial(g, &idx);
        let mut closed: Vec<_> = (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect();
        verify(g, &idx, &v, &closed);
        for &x in ops {
            closed[x] = !closed[x];
            v.toggle(g, &idx, x as u32, &mut Metrics::default());
            verify(g, &idx, &v, &closed)
        }
    }
}
#[test]
fn generated() {
    for (i, d) in ["uniform", "local", "hub", "skew", "dense", "uneven"]
        .iter()
        .enumerate()
    {
        let g = synthetic::generate(10000, 1500, d, i as u64 + 41);
        walk(
            &g,
            &synthetic::trace(&g, if i % 2 == 0 { "mixed" } else { "random" }, 60, 43),
        )
    }
}
#[test]
fn reversed_and_asymmetric() {
    let mut edges = vec![(2, 7), (8, 3), (7, 2), (4, 9), (3, 2), (2, 8), (9, 2)];
    edges.extend([(7, 2); 65]);
    let g = Graph::new(vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5], edges);
    walk(&g, &[0, 1, 5, 6, 0, 5, 0, 5, 1, 6, 5, 0, 5, 6, 0, 1]);
    walk(&Graph::new(g.parent, vec![]), &[0, 5, 6, 1, 0, 0])
}
#[test]
fn unrelated_refinements_do_not_add_work() {
    let g = graph(10000, "disjoint", 42);
    let idx = Index::new(&g, Exact);
    let mut v = Cut::initial(&g, &idx);
    let mut probes = [None, None];
    for (x, stage) in ops(&g, "locality", 60, 42) {
        let mut m = Metrics::default();
        v.toggle(&g, &idx, x as u32, &mut m);
        if stage >= 0 {
            let work = (m.cells, m.raw);
            assert_eq!(*probes[usize::from(m.cells == 0)].get_or_insert(work), work);
        }
    }
    assert!(probes.iter().all(Option::is_some))
}
#[test]
fn typescript_pairs() {
    let out = std::process::Command::new("node")
        .arg("tests/pairs.mjs")
        .output()
        .unwrap();
    assert!(out.status.success());
    let lines = String::from_utf8(out.stdout).unwrap();
    assert_eq!(lines.lines().count(), 16);
    let g = Graph::new(
        vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5],
        vec![(2, 7), (8, 3), (7, 2), (4, 9), (3, 2), (2, 8), (9, 2)],
    );
    let idx = Index::new(&g, Exact);
    let mut v = Cut::initial(&g, &idx);
    for line in lines.lines() {
        let mut fields = line.split_whitespace();
        v.toggle(
            &g,
            &idx,
            fields.next().unwrap().parse().unwrap(),
            &mut Metrics::default(),
        );
        let mut rows = vec![];
        for &(a, b, d) in v.groups.keys() {
            for id in idx.page(&g, a, b, 0, 32) {
                rows.push(format!("{a},{b},{},{id}", d as u8))
            }
        }
        rows.sort();
        assert_eq!(rows, fields.collect::<Vec<_>>())
    }
}

#[test]
fn cache_eviction_and_history() {
    let g = synthetic::generate(10000, 3000, "uniform", 42);
    let idx = Index::new(&g, Exact);
    for bytes in [32, 1024 * 1024] {
        for ahead in [false, true] {
            let mut cache = cache::Cache::new(bytes, ahead);
            let mut v = Cut::initial(&g, &idx);
            let mut closed: Vec<_> = (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect();
            let mut hits = 0;
            let mut misses = 0;
            for (x, _) in ops(&g, "locality", 60, 42)
                .into_iter()
                .chain(ops(&g, "reopen", 24, 42))
                .chain(ops(&g, "mixed", 50, 42))
            {
                let mut m = Metrics::default();
                closed[x] = !closed[x];
                v.cached(&g, &idx, x as u32, &mut m, Some(&mut cache));
                v.prepare(&g, &idx, x as u32, &mut cache, &mut m);
                hits += m.hits;
                misses += m.misses;
                assert!(m.cache_bytes <= bytes);
                verify(&g, &idx, &v, &closed);
            }
            assert!(misses > 0);
            if bytes > 32 {
                assert!(hits > 0);
                if ahead {
                    assert!(cache.consumed > 0)
                }
            } else {
                assert!(misses > 1000)
            }
        }
    }
}
#[test]
fn replay_returns_to_initial_cut() {
    let g = synthetic::generate(10000, 3000, "uniform", 73);
    let idx = Index::new(&g, Exact);
    let mut v = Cut::initial(&g, &idx);
    let mut cache = cache::Cache::new(1024 * 1024, true);
    let initial = v.groups.clone();
    let mut first = vec![];
    let mut closed: Vec<_> = (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect();
    for (i, (x, _)) in ops(&g, "replay", 300, 73).into_iter().enumerate() {
        let mut m = Metrics::default();
        closed[x] = !closed[x];
        v.cached(&g, &idx, x as u32, &mut m, Some(&mut cache));
        v.prepare(&g, &idx, x as u32, &mut cache, &mut m);
        verify(&g, &idx, &v, &closed);
        if i < 100 {
            first.push(v.groups.clone())
        }
        if i == 199 {
            assert_eq!(initial, v.groups)
        }
        if i >= 200 {
            assert_eq!(first[i - 200], v.groups)
        }
    }
}
