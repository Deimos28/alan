//! Edge-list loader and shape statistics for graphs extracted from real code.
//! File format: "n m", then n parent indices in DFS preorder (a root is its
//! own parent), then m "a b" pairs. Loading never runs the shadow pass.
use super::*;

pub fn parse(text: &str) -> (Vec<u32>, Vec<Pair>) {
    let mut it = text.split_ascii_whitespace().map(|s| s.parse::<u32>().unwrap());
    let n = it.next().unwrap() as usize;
    let m = it.next().unwrap() as usize;
    let parent: Vec<u32> = it.by_ref().take(n).collect();
    let mut edges = Vec::with_capacity(m);
    while let (Some(a), Some(b)) = (it.next(), it.next()) {
        edges.push((a, b))
    }
    assert_eq!((parent.len(), edges.len()), (n, m));
    for (i, &p) in parent.iter().enumerate() {
        assert!(p as usize <= i, "parents must precede children")
    }
    for &(a, b) in &edges {
        assert!(a != b && (a as usize) < n && (b as usize) < n)
    }
    (parent, edges)
}
pub fn load(path: &str) -> (Vec<u32>, Vec<Pair>) {
    parse(&std::fs::read_to_string(path).unwrap())
}
/// Graph without edges. Enough for trace planning and interval tests.
pub fn forest(parent: &[u32]) -> Graph {
    Graph::new(parent.to_vec(), vec![])
}
fn quantiles(mut v: Vec<usize>) -> String {
    if v.is_empty() {
        return "none".into();
    }
    v.sort_unstable();
    let q = |p: usize| v[(v.len() * p).div_ceil(100).max(1) - 1];
    let mean = v.iter().sum::<usize>() as f64 / v.len() as f64;
    format!(
        "n={} mean={mean:.2} p50={} p90={} p99={} max={}",
        v.len(),
        q(50),
        q(90),
        q(99),
        q(100)
    )
}
fn histogram(v: impl Iterator<Item = usize>) -> String {
    let mut h = vec![];
    for x in v {
        if h.len() <= x {
            h.resize(x + 1, 0usize)
        }
        h[x] += 1
    }
    let parts: Vec<_> = h.iter().enumerate().map(|(i, c)| format!("{i}:{c}")).collect();
    parts.join(" ")
}
/// Shape of a hierarchy and its relationships, as `name value` lines.
pub fn stats(parent: &[u32], edges: &[Pair]) -> Vec<(String, String)> {
    let g = forest(parent);
    let n = parent.len();
    let m = edges.len().max(1) as f64;
    let mut depth = vec![0usize; n];
    let mut fanout = vec![0usize; n];
    for i in 0..n {
        let p = parent[i] as usize;
        if p != i {
            depth[i] = depth[p] + 1;
            fanout[p] += 1
        }
    }
    let leaf = |x: usize| g.leaf(x as u32);
    let mut degree = vec![0usize; n];
    let (mut ll, mut lc, mut cc) = (0, 0, 0);
    let mut lca = vec![];
    let mut cross = 0;
    let mut same_parent = 0;
    // Distinct collapsed pairs when the cut sits at depth d.
    let mut cuts: Vec<std::collections::HashSet<Pair>> = vec![Default::default(); 4];
    for &(a, b) in edges {
        let (a, b) = (a as usize, b as usize);
        degree[a] += 1;
        degree[b] += 1;
        match (leaf(a), leaf(b)) {
            (true, true) => ll += 1,
            (false, false) => cc += 1,
            _ => lc += 1,
        }
        if parent[a] == parent[b] && parent[a] as usize != a {
            same_parent += 1
        }
        let up = |mut z: usize| {
            let mut c = vec![z];
            while parent[z] as usize != z {
                z = parent[z] as usize;
                c.push(z)
            }
            c.reverse();
            c
        };
        let chain = [up(a), up(b)];
        let shared = chain[0].iter().zip(&chain[1]).take_while(|(p, q)| p == q).count();
        if shared == 0 {
            cross += 1
        } else {
            lca.push(shared - 1)
        }
        for (d, set) in cuts.iter_mut().enumerate() {
            let at = |c: &Vec<usize>| c[d.min(c.len() - 1)] as u32;
            let (u, v) = pair(at(&chain[0]), at(&chain[1]));
            if u != v && shared <= d {
                set.insert((u, v));
            }
        }
    }
    let per_depth = |d: usize| depth.iter().filter(|&&x| x == d).count();
    let leaves: Vec<_> = (0..n).filter(|&i| leaf(i)).collect();
    let mut out = vec![];
    let mut put = |k: &str, v: String| out.push((k.to_string(), v));
    put("nodes", n.to_string());
    put("leaves", leaves.len().to_string());
    put("containers", (n - leaves.len()).to_string());
    put("edges", edges.len().to_string());
    put("edges_per_leaf", format!("{:.2}", edges.len() as f64 / leaves.len() as f64));
    put("nodes_by_depth", histogram(depth.iter().copied()));
    put("leaf_depth", histogram(leaves.iter().map(|&i| depth[i])));
    put("leaf_depth_summary", quantiles(leaves.iter().map(|&i| depth[i]).collect()));
    put("fanout", quantiles((0..n).filter(|&i| !leaf(i)).map(|i| fanout[i]).collect()));
    put("leaf_degree", quantiles(leaves.iter().map(|&i| degree[i]).collect()));
    put(
        "leaf_degree_zero_share",
        format!("{:.4}", leaves.iter().filter(|&&i| degree[i] == 0).count() as f64 / leaves.len() as f64),
    );
    put(
        "container_degree",
        quantiles((0..n).filter(|&i| !leaf(i) && degree[i] > 0).map(|i| degree[i]).collect()),
    );
    put("degree_all", quantiles(degree.clone()));
    put("leaf_leaf_share", format!("{:.4}", ll as f64 / m));
    put("leaf_container_share", format!("{:.4}", lc as f64 / m));
    put("container_container_share", format!("{:.4}", cc as f64 / m));
    put("same_parent_share", format!("{:.4}", same_parent as f64 / m));
    put("cross_root_share", format!("{:.4}", cross as f64 / m));
    put("lca_depth", histogram(lca.iter().copied()));
    for (d, set) in cuts.iter().enumerate() {
        let k = per_depth(d);
        let possible = (k * k.saturating_sub(1) / 2).max(1);
        put(
            &format!("cut_depth_{d}"),
            format!("containers={k} pairs={} density={:.4}", set.len(), set.len() as f64 / possible as f64),
        );
    }
    out
}
#[test]
fn loads_and_measures() {
    // 0 root, 1 dir {2 leaf, 3 leaf}, 4 dir {5 leaf}
    let (p, e) = parse("6 4\n0 0 1 1 0 4\n2 3\n2 5\n5 1\n3 5\n");
    assert_eq!(p, [0, 0, 1, 1, 0, 4]);
    assert_eq!(e, [(2, 3), (2, 5), (5, 1), (3, 5)]);
    let s: std::collections::HashMap<_, _> = stats(&p, &e).into_iter().collect();
    assert_eq!(s["leaves"], "3");
    assert_eq!(s["nodes_by_depth"], "0:1 1:2 2:3");
    assert_eq!(s["same_parent_share"], "0.2500");
    assert_eq!(s["leaf_container_share"], "0.2500");
    assert_eq!(s["lca_depth"], "0:3 1:1");
    assert_eq!(s["cut_depth_1"], "containers=2 pairs=1 density=1.0000");
    // The loader skips the quadratic shadow pass, the engines agree anyway.
    let g = Graph::new(p.clone(), e.clone());
    let closed: Vec<_> = (0..6).map(|i| !g.leaf(i)).collect();
    let mut full = View::new(&g, closed);
    let ends = endpoints::Endpoints::build(p, e);
    let mut cut = ends.initial();
    let mut out = Groups::new();
    for x in [0, 1, 4, 1, 0, 0] {
        full.closed[x] = !full.closed[x];
        full.rebuild(&g);
        ends.toggle(&mut cut, x, &mut Metrics::default());
        ends.render(&cut, &mut out, &mut Metrics::default());
        assert_eq!(out, full.groups);
    }
}
#[test]
#[should_panic]
fn rejects_self_edges() {
    parse("2 1\n0 0\n1 1\n");
}
