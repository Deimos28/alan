mod support;
use alan_core::{attributes::attr, endpoints::replace, explore::*, workloads::*, *};
use std::{sync::atomic::Ordering::Relaxed, time::Instant};
use support::*;

fn bounded(g: &mut Graph, steps: usize) -> Vec<(usize, i32)> {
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
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [n, seed, len, mode, dist, trace, pct] = args.as_slice() else {
        panic!()
    };
    let n = n.parse().unwrap();
    let seed = seed.parse().unwrap();
    let steps = len.parse().unwrap();
    let percent = pct.parse().unwrap();
    let mut g = graph(n, if dist == "service" { "software" } else { dist }, seed);
    let seq = if trace == "bounded" {
        bounded(&mut g, steps)
    } else {
        ops(&g, trace, steps, seed)
    };
    if dist == "service" {
        assert_eq!(percent, 10);
        for row in g.edges.as_chunks_mut::<10>().0 {
            row[0].1 = g.parent[row[0].1 as usize];
        }
    } else if percent > 0 {
        replace(&mut g, percent, seed + 7)
    }
    let t = Instant::now();
    let p = Projection::all(
        1,
        std::mem::take(&mut g.parent),
        std::mem::take(&mut g.edges),
    );
    drop(g);
    let build = t.elapsed().as_millis();
    let t = Instant::now();
    let w = p.weights(|j| attr(j).traffic);
    let weights = t.elapsed().as_millis();
    let peak = mem("VmHWM");
    let rss = mem("VmRSS");
    let mut s = Session::new(&w, if mode == "history" { 65536 } else { 0 });
    let mut replica = s.display().clone();
    let mut total: u64 = replica.groups.values().map(|w| w.sum).sum();
    let mut maxbytes = 0;
    for (i, (x, stage)) in seq.into_iter().enumerate() {
        let mut m = Metrics::default();
        let a = ALLOCS.load(Relaxed);
        let b = BYTES.load(Relaxed);
        let live = LIVE.load(Relaxed);
        let c = cpu();
        let t = Instant::now();
        let delta = s.toggle(x as u32, &mut m);
        let ns = t.elapsed().as_nanos();
        let cpu_ns = cpu() - c;
        let alloc = ALLOCS.load(Relaxed) - a;
        let bytes = BYTES.load(Relaxed) - b;
        let freed = bytes + live - LIVE.load(Relaxed);
        let t = Instant::now();
        let wire = std::hint::black_box(delta.encode());
        let encode = t.elapsed().as_nanos();
        for k in &delta.removed {
            total -= replica.groups[k].sum
        }
        for (k, v) in &delta.modified {
            total = total - replica.groups[k].sum + v.sum
        }
        for (_, v) in &delta.added {
            total += v.sum
        }
        delta.apply(&mut replica);
        let groups = replica.groups.len();
        assert_eq!(s.display().groups.len(), groups);
        let kept = groups - delta.added.len() - delta.modified.len();
        maxbytes = maxbytes.max(s.bytes().0);
        println!("{mode},{dist},{n},{seed},{trace},{percent},{i},{stage},{x},{groups},{kept},{},{},{},{},{},{},{},{},{},{ns},{cpu_ns},{alloc},{bytes},{freed},{},{encode},{total},{},{},{},{}",delta.added.len(),delta.removed.len(),delta.modified.len(),m.misses,s.revisited,m.rectangles,m.cells,m.raw,m.locate+m.refine+m.update,wire.len(),delta.added_nodes.len(),delta.removed_nodes.len(),m.hits,replica.nodes.len());
    }
    assert_eq!(&replica, s.display());
    eprintln!("{mode},{dist},{n},{seed},{trace},{percent},{build},{weights},{rss},{peak},{maxbytes},{},{}",s.bytes().1,mem("VmRSS"));
}
