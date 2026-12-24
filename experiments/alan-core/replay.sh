#!/bin/sh
set -eu
cargo build --release --bin locality
head -1 data2/look.csv >data2/replay.csv
head -1 data2/look-build.csv >data2/replay-build.csv
for seed in 42 73; do
 for a in range cache ahead; do
  target/release/locality "$a" 10000000 uniform replay 300 "$seed" 1 >target/replay.tmp 2>>data2/replay-build.csv
  if [ "$a" = range ]; then sed 's/$/,0,0/' target/replay.tmp; else cat target/replay.tmp; fi >>data2/replay.csv
 done
done
python3 summary.py data2/replay.csv >data2/replay-summary.csv
