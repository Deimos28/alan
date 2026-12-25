#!/bin/sh
# Export one size and time it in the app code and in the Rust engines.
#   sh run.sh <graph-dir> <out-dir> <name> <target-nodes|full> <repo> <package-root> [steps]
# Appends one line per measurement to <out-dir>/<name>.results.jsonl and
# <out-dir>/<name>.rust.csv. A step that exceeds its limit is recorded as such.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
GRAPH=$1 OUT=$2 NAME=$3 TARGET=$4 REPO=$5 PKG=$6 STEPS=${7:-100}
P="$OUT/$NAME"
REAL="$HERE/../target/release/real"
LIMIT=${LIMIT_S:-900}
mkdir -p "$OUT"
: >"$P.results.jsonl"
echo "engine,nodes,edges,load_ms,build_ms,index_ms,init_us,steps,p50_us,p95_us,max_us,max_groups,final_groups,rss,peak_rss" >"$P.rust.csv"
node "$HERE/export.mjs" "$GRAPH" "$P" "$REPO" "$TARGET" "$PKG" >/dev/null
"$REAL" trace "$P.graph.txt" "$STEPS" 43 >"$P.trace.txt"
"$REAL" stats "$P.graph.txt" >"$P.stats.tsv"
for mode in import toggles cytoscape expanded; do
  timeout "$LIMIT" node ${NODE_FLAGS:-} "$HERE/bench.mjs" "$P" "$mode" "$STEPS" >>"$P.results.jsonl" 2>"$P.$mode.err"
  code=$?
  [ $code -eq 0 ] || echo "{\"prefix\":\"$NAME\",\"mode\":\"$mode\",\"failed\":$code,\"limitS\":$LIMIT,\"stderr\":\"$(tail -c 300 "$P.$mode.err" | tr -d '\"\\' | tr '\n' ' ')\"}" >>"$P.results.jsonl"
done
timeout "$LIMIT" node ${NODE_FLAGS:-} "$HERE/bench.mjs" "$P" review "$PKG" >"$P.review.json" 2>"$P.review.err" || echo "review failed $?" >>"$P.review.err"
for engine in range csr full; do
  timeout "$LIMIT" "$REAL" run "$engine" "$P.graph.txt" "$P.trace.txt" "$P.$engine.steps.csv" >>"$P.rust.csv" 2>"$P.$engine.err"
  code=$?
  [ $code -eq 0 ] || echo "$engine,failed,$code,limit_s,$LIMIT" >>"$P.rust.csv"
done
cat "$P.results.jsonl" "$P.rust.csv"
