#!/bin/sh
set -eu
cargo build --release
echo algo,leaves,edges,distribution,trace,steps,seed,nodes,generate_ms,index_ms,init_ms,rss_bytes,peak_bytes,p50_us,p95_us,p99_us,max_us,mean_examined,mean_changed,max_nodes,max_groups,undo_hits,matrix_us
run() {
 target/release/alan-core "$1" "$2" "$(($2 * 10))" "$3" "$4" "$5" 42
}
for algo in "$@"; do
 run "$algo" 10000 uniform mixed 120
 for spec in 'uniform mixed' 'local random' 'skew drill' 'hub hub' 'uneven adjacent' 'dense repeat'; do
  run "$algo" 100000 $spec 100
 done
 run "$algo" 1000000 uniform mixed 24
 if [ "${TARGET:-0}" = 1 ]; then run "$algo" 10000000 uniform mixed 8; fi
done
