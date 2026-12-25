#!/bin/sh
set -eu
cargo build --release --bin filters
echo dist,n,f,seed,mode,phase,op,ns,cpu_ns,query_ns,cache_ns,filter_ns,inspect_ns,scan_ns,rectangles,empty,cells,raw,groups,allocations,bytes,members,visible,heavy,misses,total >data3/filters.csv
echo n,mode,seed,selected,select_us,index_us,weights_us,init_us,weight_bytes,base_rss,weighted_rss,peak,session,cache_est,final_rss >data3/filters-build.csv
run(){ target/release/filters "$@" >>data3/filters.csv 2>>data3/filters-build.csv; }
for seed in 42 73; do
 for mode in s1 s10 s100 s500 all calls union confident recent directed entities; do
  run 100000 "$mode" "$seed" 150
 done
done
for mode in s1 s10 s100 s500 all; do run 10000000 "$mode" 42 100; done
python3 summary3.py filters
