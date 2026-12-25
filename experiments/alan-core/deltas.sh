#!/bin/sh
set -eu
cargo build --release --bin deltas
head -1 data4/cliff.csv >data4/deltas.csv
head -1 data4/cliff-build.csv >data4/deltas-build.csv
run(){ target/release/deltas "$@" >>data4/deltas.csv 2>>data4/deltas-build.csv; }
for mode in active history; do
 run 10000000 42 600 "$mode" uniform mixed 0
 run 100000 73 1200 "$mode" uniform bounded 0
 run 100000 73 600 "$mode" uniform mixed 10
 run 100000 42 60 "$mode" disjoint locality 0
 run 100000 42 300 "$mode" uniform replay 10
done
run 10000000 42 300 active uniform mixed 10
run 10000000 42 300 active software mixed 10
run 10000000 42 300 active software mixed 0
run 10000000 42 300 active service mixed 10
