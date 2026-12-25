#!/bin/sh
set -eu
cargo build --release --bin cliff
echo mode,dist,n,seed,trace,percent,op,stage,x,groups,kept,added,removed,modified,computations,revisited,rectangles,cells,raw,nav_ns,ns,cpu_ns,allocs,allocated,freed,wire_bytes,encode_ns,total,added_nodes,removed_nodes,hits,nodes >data4/cliff.csv
echo mode,dist,n,seed,trace,percent,index_ms,weights_ms,rss,peak,session,history,final_rss >data4/cliff-build.csv
for m in clear fresh; do
 target/release/cliff 10000000 42 300 "$m" >>data4/cliff.csv 2>>data4/cliff-build.csv
done
