mod support;
use alan_core::{evidence::*, synthetic::Random};
use std::{hint::black_box, sync::atomic::Ordering::Relaxed, time::Instant};
use support::*;
const GROUPS: u32 = 5000;
fn members(i: u32) -> std::ops::Range<u32> {
    i * 200..(i + 1) * 200
}
fn main() {
    println!("distribution,form,threshold,step,build_ns,payload,live,query_ns,merge_ns,raw,refine,all,none,count");
    for name in ["uniform", "skew", "cluster", "boundary"] {
        let mut r = Random(42);
        let mut scores = Vec::new();
        for _ in 0..GROUPS {
            let center = r.pick(1001) as i32;
            for _ in 0..200 {
                scores.push(match name {
                    "uniform" => r.pick(1001) as u16,
                    "skew" => {
                        if r.pick(1000) == 0 {
                            999
                        } else {
                            r.pick(600) as u16
                        }
                    }
                    "cluster" => (center + r.pick(41) as i32 - 20).clamp(0, 1000) as u16,
                    _ => 880 + r.pick(41) as u16,
                })
            }
        }
        for form in FORMS {
            let base = LIVE.load(Relaxed);
            let t = Instant::now();
            let index: Vec<_> = (0..GROUPS)
                .map(|i| Evidence::build(form, &scores, members(i)))
                .collect();
            let build = t.elapsed().as_nanos();
            let live = LIVE.load(Relaxed) - base;
            let payload: usize = index.iter().map(Evidence::bytes).sum();
            for threshold in [900, 913] {
                let mut result = vec![0; GROUPS as usize];
                for step in 0..100 {
                    let mut raw = 0;
                    let mut refine = 0;
                    let t = Instant::now();
                    for (i, g) in index.iter().enumerate() {
                        let (n, w) = g.resolve(black_box(threshold), &scores, members(i as u32));
                        result[i] = n;
                        raw += w;
                        refine += usize::from(w != 0);
                    }
                    black_box(&result);
                    let query = t.elapsed().as_nanos();
                    let t = Instant::now();
                    let start = step * 97 % 4900;
                    let merged: Vec<_> = index[start..start + 100]
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|[a, b]| a.merge(b))
                        .collect();
                    black_box(&merged);
                    let merge = t.elapsed().as_nanos();
                    if step == 0 {
                        for (i, &n) in result.iter().enumerate() {
                            assert_eq!(
                                n,
                                scores[200 * i..200 * i + 200]
                                    .iter()
                                    .filter(|&&s| s >= threshold)
                                    .count() as u32
                            )
                        }
                    }
                    let all = result.iter().filter(|&&x| x == 200).count();
                    let none = result.iter().filter(|&&x| x == 0).count();
                    let count: u32 = result.iter().sum();
                    println!("{name},{form:?},{threshold},{step},{build},{payload},{live},{query},{merge},{raw},{refine},{all},{none},{count}");
                }
            }
        }
    }
    black_box((mem("VmRSS"), cpu()));
}
