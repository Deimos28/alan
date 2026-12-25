mod support;
use alan_core::{
    attributes::attr,
    range::{weights::Sums, Index, Partition},
    workloads::graph,
};
use std::sync::atomic::Ordering::Relaxed;
use support::*;
fn main() {
    println!("leaves,nodes,edges,hierarchy_bytes,bit_bytes,rank_bytes,offset_bytes,id_bytes,index_live_bytes,weights_live_bytes,rss,cpu_ns");
    for n in [10000, 100000, 1000000, 10000000] {
        let t = cpu();
        let g = graph(n, "uniform", 42);
        let b = LIVE.load(Relaxed);
        let idx = Index::new(&g, Partition::Exact);
        let i = LIVE.load(Relaxed) - b;
        let [bits, rank, offset, ids] = idx.payload();
        let w = Sums::new(&idx, |j| attr(j).traffic);
        let extra = LIVE.load(Relaxed) - b - i;
        std::hint::black_box(&w);
        let elapsed = cpu() - t;
        let rss = mem("VmRSS");
        println!(
            "{n},{},{},{},{bits},{rank},{offset},{ids},{i},{extra},{rss},{elapsed}",
            g.parent.len(),
            g.edges.len(),
            8 * g.parent.len()
        );
    }
}
