#!/bin/sh
set -eu
cargo build --release --bin locality
head -1 data2/diag.csv >data2/ranges.csv
head -1 data2/diag-build.csv >data2/ranges-build.csv
run(){
 target/release/locality "$@" >>data2/ranges.csv 2>>data2/ranges-build.csv
}
for d in uniform disjoint; do run range 10000000 "$d" locality 60 42 1; done
for a in range volume width; do
 run "$a" 10000000 uniform mixed 100 42 1
 for d in uniform local hub skew uneven dense; do
  for t in mixed drill reopen; do run "$a" 100000 "$d" "$t" 100 42 1; done
 done
done
for n in 10000 100000 1000000; do run range "$n" uniform locality 60 42 1; done
python3 summary.py data2/ranges.csv >data2/ranges-summary.csv
