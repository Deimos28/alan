use alan_core::{
    attributes::*,
    cut::Cut,
    range::{weights::Sums, Index, Partition},
    *,
};
#[test]
fn filters() {
    for mode in [
        "calls",
        "union",
        "confident",
        "recent",
        "directed",
        "entities",
        "s1",
        "s10",
        "s100",
        "s500",
        "all",
    ] {
        let make = || synthetic::generate(10000, 3000, "uniform", 42);
        let oracle = make();
        let mut g = make();
        let ids = select(&mut g, mode);
        let idx = Index::new(&g, Partition::Exact);
        let sums = Sums::new(&idx, |j| attr(ids[j as usize]).traffic);
        let mut v = Cut::reporting(&g, &idx, 0);
        let mut closed: Vec<_> = (0..g.parent.len()).map(|x| !g.leaf(x as u32)).collect();
        let path = synthetic::trace(&g, "mixed", 35, 73);
        for &x in path.iter().chain(path.iter().rev()) {
            v.toggle(&g, &idx, x as u32, &mut Metrics::default());
            closed[x] = !closed[x];
            let reference = brute(&oracle, &closed, mode);
            assert_eq!(v.groups.len(), reference.len());
            let mut total = 0;
            for (&(a, b, _), &n) in &v.groups {
                let s = &reference[&(a, b)];
                assert_eq!(s.ids.len(), n as usize);
                assert_eq!(&scan(&g, &idx, &ids, (a, b)), s);
                assert_eq!(sums.sum(&g, b, a), s.sum);
                if mode == "calls" {
                    assert_eq!(display(n).0, s.calls >= 100)
                }
                total += s.sum;
            }
            assert_eq!(total, reference.values().map(|x| x.sum).sum());
        }
    }
}
#[test]
fn threshold_and_empty() {
    let mut g = Graph::new(vec![0, 0, 2, 2], vec![(1, 3); 1000]);
    let ids = select(&mut g, "calls");
    assert!(ids.len() > 100 && ids.len() < 500);
    let idx = Index::new(&g, Partition::Exact);
    let v = Cut::initial(&g, &idx);
    let count = v.groups[&(0, 2, true)];
    assert_eq!(display(count), (true, "normal"));
    assert!(!display(99).0);
    assert_eq!(display(500), (true, "heavy"));
    let empty = Graph::new(vec![0, 1], vec![]);
    let idx = Index::new(&empty, Partition::Exact);
    assert_eq!(Sums::new(&idx, |_| 0).sum(&empty, 0, 1), 0)
}
#[test]
fn aggregate_before_threshold() {
    let mut edges = vec![];
    for i in 0..500 {
        edges.push(if i % 2 == 0 { (1, 4) } else { (4, 2) });
    }
    let mut g = Graph::new(vec![0, 0, 0, 3, 3], edges);
    let ids = select(&mut g, "calls");
    assert_eq!(
        ids,
        (0..500).filter(|&i| attr(i).kind == 0).collect::<Vec<_>>()
    );
    let idx = Index::new(&g, Partition::Exact);
    let mut v = Cut::reporting(&g, &idx, 0);
    let w = v.groups[&(0, 3, true)];
    assert!(display(w).0);
    v.toggle(&g, &idx, 0, &mut Metrics::default());
    assert_eq!(w, v.groups.values().sum());
    assert!(v.groups.values().all(|&n| !display(n).0));
    v.toggle(&g, &idx, 0, &mut Metrics::default());
    assert_eq!(w, v.groups[&(0, 3, true)]);
}
