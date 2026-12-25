use alan_core::{
    cut::Cut,
    range::{Index, Partition},
    workloads::*,
    *,
};
#[test]
fn wide() {
    for d in [
        "empty", "chain", "random", "cluster", "star", "external", "disjoint", "dense",
    ] {
        let g = reporting::wide(1000, 67, d, 42);
        let idx = Index::new(&g, Partition::Exact);
        let mut v = Cut::reporting(&g, &idx, 0);
        let mut closed: Vec<_> = (0..g.parent.len()).map(|i| !g.leaf(i as u32)).collect();
        for x in [0, 1, 0, 0, 1, 0] {
            let mut m = Metrics::default();
            v.toggle(&g, &idx, x, &mut m);
            closed[x as usize] = !closed[x as usize];
            assert_eq!(v.groups, View::new(&g, closed.clone()).groups);
            if d == "disjoint" && x == 0 && !closed[0] && closed[1] {
                assert_eq!(m.rectangles, 66)
            }
        }
    }
}
#[test]
fn arbitrary() {
    for d in ["uniform", "hub", "local", "skew"] {
        let g = synthetic::generate(10000, 5000, d, 73);
        let idx = Index::new(&g, Partition::Exact);
        let mut v = Cut::reporting(&g, &idx, 0);
        let mut old = Cut::initial(&g, &idx);
        for (x, _) in ops(&g, "mixed", 120, 73) {
            v.toggle(&g, &idx, x as u32, &mut Metrics::default());
            old.toggle(&g, &idx, x as u32, &mut Metrics::default());
            assert_eq!(v.groups, old.groups);
        }
    }
}
#[test]
fn disconnected_work() {
    let g = graph(10000, "disjoint", 42);
    let idx = Index::new(&g, Partition::Exact);
    let mut v = Cut::reporting(&g, &idx, 0);
    let mut initial = None;
    for (x, stage) in ops(&g, "locality", 60, 42) {
        let mut m = Metrics::default();
        v.toggle(&g, &idx, x as u32, &mut m);
        if stage >= 0 && m.rectangles > 0 {
            let w = (m.rectangles, m.cells, m.emitted);
            assert_eq!(*initial.get_or_insert(w), w);
        }
    }
    assert!(initial.is_some())
}
