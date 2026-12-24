#!/bin/sh
set -eu
cargo build --release --bin locality
mkdir -p data2
echo 'algo,n,dist,trace,seed,rep,op,stage,x,expand,depth,size,incident,raw,cells,affected,split0,split1,nodes0,nodes1,edges0,edges1,hits,misses,locate_ns,refine_ns,proxy_ns,update_ns,total_ns,prep_ns,waste_ns,cache_bytes,metadata_ns,page_weight,page_ns' >data2/diag.csv
echo 'algo,n,dist,trace,seed,rep,gen_ms,index_us,init_us,rss_graph,rss_ready,rss_final,peak,session_est' >data2/diag-build.csv
run(){
 target/release/locality "$@" >>data2/diag.csv 2>>data2/diag-build.csv
}
for r in 1 2 3; do
 for a in matrix plain; do run "$a" 100000 uniform mixed 300 42 "$((r+1))"; done
done
for n in 100000 10000000; do
 run matrix "$n" uniform mixed 100 42 1
 for d in uniform disjoint; do run matrix "$n" "$d" locality 60 42 1; done
done
