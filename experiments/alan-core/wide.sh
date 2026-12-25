#!/bin/sh
set -eu
cargo build --release --bin express
echo dist,n,f,seed,mode,phase,op,ns,cpu_ns,locate_ns,refine_ns,update_ns,rectangles,empty,cells,raw,emitted,groups,allocations,bytes,freed >data3/wide.csv
echo dist,n,f,seed,mode,gen_us,index_us,init_us,index_bytes,rss,peak,session,final_rss,final_peak >data3/wide-build.csv
run(){ target/release/express "$@" >>data3/wide.csv 2>>data3/wide-build.csv; }
for d in chain empty random star cluster dense external disjoint; do
 for f in 16 32 64 128 256 512 1000 2000 5000; do
  if [ "$d" = dense ] && [ "$f" -gt 1000 ]; then continue; fi
  k=30
  if [ "$f" -ge 512 ]; then k=10; fi
  if [ "$f" -ge 2000 ] || { [ "$d" = dense ] && [ "$f" -ge 512 ]; }; then k=3; fi
  for a in base split; do run "$d" 1000000 "$f" "$k" 42 "$a"; done
 done
done
for a in base split auto; do
 run uniform 100000 0 300 73 "$a"
 run software 1000000 0 200 42 "$a"
done
run uniform 10000000 0 100 42 auto
