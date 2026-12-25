#!/bin/sh
set -eu
cargo build --release --bin intermediate
echo dist,n,f,seed,mode,phase,op,ns,cpu_ns,refine_ns,update_ns,inspect_ns,rectangles,empty,cells,latent,groups,allocations,bytes,members >data3/atoms.csv
echo n,percent,seed,intermediate,gen_us,build_us,init_us,rss,peak,session,final_rss >data3/atoms-build.csv
echo records,rep,legacy_ns,atoms_ns >data3/shadow.csv
for m in 1000 2000 4000 8000 16000; do target/release/intermediate 0 100 42 "$m" >>data3/shadow.csv; done
run(){ target/release/intermediate "$@" >>data3/atoms.csv 2>>data3/atoms-build.csv; }
for ratio in 0 1 10 50 100; do
 for seed in 42 73; do run 100000 "$ratio" "$seed" 300; done
done
for ratio in 0 1 10 50 100; do run 10000000 "$ratio" 42 100; done
python3 summary3.py atoms
