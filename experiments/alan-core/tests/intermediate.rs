use alan_core::{endpoints::*, *};
fn parent() -> Vec<u32> {
    vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5]
}
#[test]
fn typescript() {
    let out = std::process::Command::new("node")
        .arg("tests/intermediate.mjs")
        .output()
        .unwrap();
    assert!(out.status.success());
    let data = String::from_utf8(out.stdout).unwrap();
    assert_eq!(data.lines().count(), 16);
    let e = Endpoints::build(
        parent(),
        vec![
            (0, 5),
            (2, 7),
            (8, 3),
            (2, 5),
            (6, 1),
            (7, 2),
            (9, 4),
            (4, 6),
            (1, 9),
            (0, 1),
            (1, 0),
            (0, 2),
            (2, 1),
            (6, 9),
            (9, 6),
            (8, 6),
            (5, 7),
            (3, 4),
        ],
    );
    let mut v = e.initial();
    let mut prior = 15;
    for line in data.lines() {
        let mut fields = line.split_whitespace();
        let mask = fields.next().unwrap().parse::<usize>().unwrap();
        for (i, x) in [0, 1, 5, 6].into_iter().enumerate() {
            if (mask ^ prior) >> i & 1 != 0 {
                e.toggle(&mut v, x, &mut Metrics::default())
            }
        }
        prior = mask;
        let mut groups = Groups::new();
        e.render(&v, &mut groups, &mut Metrics::default());
        let mut got = vec![];
        for (&(x, y, d), &n) in &groups {
            let ids = e.ordered((x, y, d));
            assert_eq!(ids.len(), n as usize);
            if d {
                got.push(
                    ids.into_iter()
                        .fold(format!("{x},{y},1"), |s, i| format!("{s},{i}")),
                )
            } else {
                for i in ids {
                    got.push(format!("{x},{y},0,{i}"))
                }
            }
        }
        got.sort();
        assert_eq!(got, fields.collect::<Vec<_>>(), "{mask}");
    }
}
#[test]
fn random() {
    for seed in 0..60 {
        let mut rng = synthetic::Random(seed);
        let edges: Vec<_> = (0..seed % 35)
            .map(|_| {
                let x = rng.pick(10);
                (x as u32, ((x + 1 + rng.pick(9)) % 10) as u32)
            })
            .collect();
        let g = Graph::new(parent(), edges.clone());
        let e = Endpoints::build(parent(), edges);
        let mut closed: Vec<_> = (0..10).map(|x| !g.leaf(x)).collect();
        let mut v = e.initial();
        let mut got = Groups::new();
        for _ in 0..80 {
            let x = [0, 1, 5, 6][rng.pick(4)];
            closed[x] = !closed[x];
            e.toggle(&mut v, x, &mut Metrics::default());
            let oracle = View::new(&g, closed.clone());
            e.render(&v, &mut got, &mut Metrics::default());
            assert_eq!(got, oracle.groups);
            for &k in got.keys() {
                assert_eq!(e.ordered(k), g.ids(&oracle, k))
            }
        }
    }
}
#[test]
fn generated_with_nested_restoration() {
    for pct in [0, 1, 10, 50, 100] {
        let mut raw = synthetic::generate(10000, 1000, "uniform", 42);
        replace(&mut raw, pct, 49);
        let g = Graph::new(raw.parent, raw.edges);
        let e = Endpoints::build(g.parent.clone(), g.edges.clone());
        let mut v = e.initial();
        let mut got = Groups::new();
        let mut closed: Vec<_> = (0..g.parent.len() as u32).map(|x| !g.leaf(x)).collect();
        let path = synthetic::trace(&g, "mixed", 60, 43);
        for &x in path.iter().chain(path.iter().rev()) {
            closed[x] = !closed[x];
            e.toggle(&mut v, x, &mut Metrics::default());
            let oracle = View::new(&g, closed.clone());
            e.render(&v, &mut got, &mut Metrics::default());
            assert_eq!(oracle.groups, got);
            let mut ids = std::collections::BTreeSet::new();
            for &k in got.keys() {
                for i in e.ordered(k) {
                    assert!(ids.insert(i));
                    assert_eq!(g.key(&oracle, i), Some(k));
                }
            }
            assert_eq!(ids.len(), got.values().sum::<u32>() as usize)
        }
    }
}
