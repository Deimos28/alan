#!/bin/sh
set -eu
cargo build --release --bin locality
head -1 data2/diag.csv | sed 's/$/,prepared,consumed/' >data2/look.csv
head -1 data2/diag-build.csv >data2/look-build.csv
run(){
 target/release/locality "$@" >/tmp/alan-locality-$$ 2>>data2/look-build.csv
 case "$1" in
 cache|ahead) cat /tmp/alan-locality-$$ ;;
 *) sed 's/$/,0,0/' /tmp/alan-locality-$$ ;;
 esac >>data2/look.csv
}
for a in range cache ahead; do
 run "$a" 10000000 uniform mixed 300 42 2
 run "$a" 1000000 software mixed 200 42 1
 for d in uniform hub local; do
  for t in drill repeat adjacent reopen hub; do run "$a" 100000 "$d" "$t" 100 42 1; done
 done
 for r in 1 2 3; do
  for seed in 42 73 101; do run "$a" 100000 uniform mixed 300 "$seed" "$r"; done
 done
done
run range 10000000 software mixed 200 42 1
python3 summary.py data2/look.csv >data2/look-summary.csv
