mod support;
use alan_core::{coverage::*, reuse::*, synthetic::Random};
use std::{hint::black_box, sync::atomic::Ordering::Relaxed, time::Instant};
use support::*;
fn main() {
    use Method::*;
    println!("distribution,method,query,step,build_ns,live,query_ns,raw,count");
    for name in ["mixed", "broad"] {
        let mut r = Random(73);
        let broad = name == "broad";
        let rows: Vec<_> = (0..1_000_000)
            .map(|_| Fact {
                kind: if broad || r.pick(2) == 0 { CO } else { CALL },
                score: if broad {
                    700 + r.pick(301) as u16
                } else {
                    500 + r.pick(501) as u16
                },
                age: r.pick(30) as u16,
                src_repo: 0,
                dst_repo: 1,
                src_team: r.pick(5) as u8,
                dst_team: if broad { 5 } else { r.pick(5) as u8 },
            })
            .collect();
        for method in [Independent, Exact, Broader, Common, Tails] {
            let base = LIVE.load(Relaxed);
            let t = Instant::now();
            let plan = Reuse::build(&rows, 200, V, method);
            let build = t.elapsed().as_nanos();
            let live = LIVE.load(Relaxed) - base;
            for step in 0..100 {
                for (i, s) in [Q1, Q2, Q3].into_iter().enumerate() {
                    let scope = if step % 2 == 0 {
                        PREFIX.and(s)
                    } else {
                        s.and(PREFIX)
                    };
                    let t = Instant::now();
                    let (v, raw) = plan
                        .run(black_box(Query {
                            ctx: V,
                            scope,
                            need: Need::Count,
                        }))
                        .unwrap();
                    black_box(&v);
                    let ns = t.elapsed().as_nanos();
                    let count: u32 = v.iter().sum();
                    println!(
                        "{name},{method:?},Q{},{step},{build},{live},{ns},{raw},{count}",
                        i + 1
                    );
                }
            }
        }
    }
    black_box((mem("VmRSS"), cpu()));
}
