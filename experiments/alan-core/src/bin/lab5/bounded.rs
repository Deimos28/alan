use alan_core::{workloads::*, Graph};
// Same local wiring and setup trace as Experiment 4 deltas.
pub fn bounded(g: &mut Graph, steps: usize) -> Vec<(usize, i32)> {
    let r = roots(g);
    let mut blocks = vec![];
    let mut seq = vec![];
    for &x in &r {
        seq.push((x, -1));
        for y in children(g, x) {
            seq.push((y, -1));
            blocks.extend(children(g, y))
        }
    }
    assert_eq!(blocks.len(), 1024);
    let leaves: Vec<Vec<u32>> = blocks
        .iter()
        .map(|&x| (x as u32..g.end[x]).filter(|&i| g.leaf(i)).collect())
        .collect();
    let mut i = 0;
    for (j, row) in leaves.iter().enumerate() {
        for (k, &a) in row.iter().enumerate() {
            for d in 1..=9 {
                g.edges[i] = (a, row[(k + d) % row.len()]);
                i += 1
            }
            let other = &leaves[(j + 1 + 53 * (k % 5)) % 1024];
            g.edges[i] = (a, other[k % other.len()]);
            i += 1;
        }
    }
    let mut j = 0;
    while seq.len() < steps {
        let b = (j * 37) % 1024;
        let x = blocks[b];
        let y = blocks[(b + 1) % 1024];
        let z = blocks[(b + 503) % 1024];
        let c = x + 1;
        for u in [x, c, c, y, z, y, x, z] {
            seq.push((u, 0))
        }
        j += 1
    }
    seq.truncate(steps);
    seq
}
