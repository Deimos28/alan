use alan_core::{attributes::attr, explore::*, synthetic::Random, *};
fn verify(g: &Graph, closed: &[bool], s: &Session, p: &Projection, replica: &Display, scale: u8) {
    let v = View::new(g, closed.to_vec());
    let mut want = Display::default();
    for (i, &proxy) in v.proxy.iter().enumerate() {
        if proxy == i as u32 && !g.hidden[i] {
            want.nodes.insert(proxy);
        }
    }
    let mut seen = std::collections::HashSet::new();
    for (&(a, b, d), &count) in &v.groups {
        let ids = g.ids(&v, (a, b, d));
        let sum = ids
            .iter()
            .map(|&i| (attr(i as u32).traffic ^ scale) as u64)
            .sum();
        let w = Value {
            count,
            sum,
            dashed: d,
        };
        want.groups.insert((a, b), w);
        let members = p.ordered((a, b), w);
        assert_eq!(
            members,
            ids.into_iter().map(|x| x as u32).collect::<Vec<_>>()
        );
        for id in members {
            assert!(seen.insert(id));
        }
    }
    assert_eq!(&want, s.display());
    assert_eq!(replica, s.display());
}
#[test]
fn randomized_delta_replay() {
    for seed in 0..40 {
        let mut r = Random(seed);
        let edges: Vec<_> = (0..35)
            .map(|_| {
                let x = r.pick(14);
                (x as u32, ((x + 1 + r.pick(13)) % 14) as u32)
            })
            .collect();
        let make = || {
            Graph::new(
                vec![0, 0, 1, 1, 3, 3, 0, 7, 7, 8, 8, 7, 11, 11],
                edges.clone(),
            )
        };
        let mut g = make();
        let all = make();
        for x in &mut g.hidden {
            *x = r.pick(8) == 0
        }
        for x in &mut g.filtered {
            *x = r.pick(3) == 0
        }
        let a = Projection::masked(1, &g);
        let b = Projection::all(2, all.parent.clone(), edges.clone());
        let wa = a.weights(|i| attr(i).traffic);
        let wb = b.weights(|i| attr(i).traffic ^ 127);
        let mut s = Session::new(&wa, [0, 1, 8, 256][seed as usize % 4]);
        let mut replica = s.display().clone();
        let mut closed: Vec<_> = (0..14).map(|x| !g.leaf(x)).collect();
        let mut full = false;
        for _ in 0..120 {
            if r.pick(5) == 0 {
                s.clear_history()
            }
            let d = if r.pick(9) == 0 {
                full = !full;
                let (n, d) = s.replace(if full { &wb } else { &wa });
                s = n;
                d
            } else {
                let x = [0, 1, 3, 7, 8, 11][r.pick(6)];
                closed[x] = !closed[x];
                s.toggle(x as u32, &mut Metrics::default())
            };
            assert_eq!(d.version, if full { 2 } else { 1 });
            d.apply(&mut replica);
            if full {
                verify(&all, &closed, &s, &b, &replica, 127)
            } else {
                verify(&g, &closed, &s, &a, &replica, 0)
            }
        }
    }
}
#[test]
fn hidden_witness() {
    let mut g = Graph::new(vec![0, 0, 2, 2], vec![(0, 2), (1, 3)]);
    g.filtered[1] = true;
    let p = Projection::masked(1, &g);
    let w = p.weights(|_| 3);
    let mut s = Session::new(&w, 0);
    assert_eq!(s.display().groups.len(), 1);
    s.toggle(0, &mut Metrics::default());
    assert!(s.display().groups.is_empty())
}
#[test]
fn ts() {
    let result = std::process::Command::new("node")
        .arg("tests/intermediate.mjs")
        .output()
        .unwrap();
    assert!(result.status.success());
    let data = String::from_utf8(result.stdout).unwrap();
    assert_eq!(data.lines().count(), 16);
    let p = Projection::all(
        0,
        vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5],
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
    let w = p.weights(|_| 1);
    let mut s = Session::new(&w, 1);
    let mut prior = 15;
    for line in data.lines() {
        let mut fields = line.split_whitespace();
        let mask = fields.next().unwrap().parse::<usize>().unwrap();
        for (i, x) in [0, 1, 5, 6].into_iter().enumerate() {
            if (mask ^ prior) >> i & 1 != 0 {
                s.toggle(x, &mut Metrics::default());
            }
        }
        prior = mask;
        let mut got = vec![];
        for (&(a, b), &v) in &s.display().groups {
            let ids = p.ordered((a, b), v);
            assert_eq!(v.sum, ids.len() as u64);
            if v.dashed {
                got.push(
                    ids.into_iter()
                        .fold(format!("{a},{b},1"), |s, i| format!("{s},{i}")),
                )
            } else {
                for i in ids {
                    got.push(format!("{a},{b},0,{i}"))
                }
            }
        }
        got.sort();
        assert_eq!(got, fields.collect::<Vec<_>>());
    }
}
#[test]
fn active_outlives_cache() {
    let g = alan_core::reporting::wide(1000, 64, "dense", 42);
    let p = Projection::all(1, g.parent, g.edges);
    let w = p.weights(|_| 3);
    let mut s = Session::new(&w, 2);
    for _ in 0..8 {
        s.toggle(0, &mut Metrics::default());
        s.clear_history();
        assert_eq!(s.display().groups.len(), 2016);
        assert!(s.display().groups.values().all(|v| v.sum == 3));
        s.toggle(0, &mut Metrics::default());
        assert!(s.display().groups.is_empty());
    }
}

#[test]
fn masked_ts() {
    let result = std::process::Command::new("node")
        .arg("tests/masked.mjs")
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let text = String::from_utf8(result.stdout).unwrap();
    let mut lines = text.lines();
    let edges: Vec<Pair> = lines
        .next()
        .unwrap()
        .split_whitespace()
        .map(|xy| {
            let (a, b) = xy.split_once(',').unwrap();
            (a.parse().unwrap(), b.parse().unwrap())
        })
        .collect();
    let rows: Vec<_> = lines.collect();
    assert_eq!(rows.len(), 24 * 16);
    for (version, trace) in rows.as_chunks::<16>().0.iter().enumerate() {
        let mut g = Graph::new(vec![0, 0, 1, 1, 0, 5, 5, 6, 6, 5], edges.clone());
        let mut first = trace[0].split_whitespace().skip(1);
        for r in [&mut g.hidden, &mut g.filtered] {
            for i in first.next().unwrap().split(',').filter(|x| *x != "-") {
                r[i.parse::<usize>().unwrap()] = true;
            }
        }
        let p = Projection::masked(version as u64, &g);
        let w = p.weights(|id| id as u8 + 1);
        let mut s = Session::new(&w, 2);
        let mut replica = s.display().clone();
        let mut prior = 15;
        for line in trace {
            let mut fields = line.split_whitespace();
            let mask = fields.next().unwrap().parse::<usize>().unwrap();
            for (i, x) in [0, 1, 5, 6].into_iter().enumerate() {
                if (prior ^ mask) >> i & 1 != 0 {
                    s.toggle(x, &mut Metrics::default()).apply(&mut replica)
                }
            }
            prior = mask;
            let nodes = fields
                .nth(2)
                .unwrap()
                .split(',')
                .filter(|x| *x != "-")
                .map(|x| x.parse::<u32>().unwrap())
                .collect();
            assert_eq!(replica.nodes, nodes);
            let mut got = vec![];
            for (&(a, b), &v) in &replica.groups {
                let ids = p.ordered((a, b), v);
                assert_eq!(v.count as usize, ids.len());
                assert_eq!(v.sum, ids.iter().map(|x| *x as u64 + 1).sum());
                if v.dashed {
                    got.push(
                        ids.into_iter()
                            .fold(format!("{a},{b},1"), |s, i| format!("{s},{i}")),
                    )
                } else {
                    for i in ids {
                        got.push(format!("{a},{b},0,{i}"))
                    }
                }
            }
            got.sort();
            assert_eq!(got, fields.collect::<Vec<_>>(), "{version} {mask}");
        }
    }
}
