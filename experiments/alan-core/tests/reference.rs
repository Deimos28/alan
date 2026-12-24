use alan_core::*;
#[test]
fn differential() {
    let out = std::process::Command::new("node")
        .arg("tests/oracle.mjs")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let mut g = Graph::new(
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
        ],
    );
    let data = String::from_utf8(out.stdout).unwrap();
    assert_eq!(data.lines().count(), 512);
    for line in data.lines() {
        let mut parts = line.split_whitespace();
        let mut next = || parts.next().unwrap().parse::<usize>().unwrap();
        let (c, h, f, hidden) = (next(), next(), next(), next());
        let mut closed = vec![false; 10];
        for (i, x) in [0, 1, 5, 6].into_iter().enumerate() {
            closed[x] = c >> i & 1 != 0
        }
        for i in 0..10 {
            g.hidden[i] = h >> i & 1 != 0
        }
        for i in 0..9 {
            g.filtered[i] = f >> i & 1 != 0
        }
        let v = View::new(&g, closed);
        for i in 0..10 {
            assert_eq!(g.hidden[i] || v.proxy[i] != i as u32, hidden >> i & 1 != 0)
        }
        let mut rows = vec![];
        for (&k, &count) in &v.groups {
            let ids = g.ids(&v, k);
            assert_eq!(count as usize, ids.len());
            let prefix = format!("{},{},{}", k.0, k.1, k.2 as u8);
            if k.2 {
                rows.push(ids.iter().fold(prefix, |s, i| format!("{s},{i}")))
            } else {
                for i in ids {
                    rows.push(format!("{prefix},{i}"))
                }
            }
        }
        rows.sort();
        assert_eq!(rows, parts.collect::<Vec<_>>(), "{line}");
    }
}
