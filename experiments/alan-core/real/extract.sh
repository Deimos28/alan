#!/bin/sh
# Index microsoft/vscode with scip-typescript and turn it into a definition graph.
#   sh extract.sh <work-dir>
# Needs git, pnpm, Node 22+, about 12 GiB of free memory and 6 GiB of disk.
# One process for the whole src project was killed at 13.2 GB, hence the
# three file-list chunks. Each chunk is a separate process.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${1:?work directory}
COMMIT=f5b2b95fc58245ca7c5f0b3f99eca15ae33e18fe
mkdir -p "$WORK" && cd "$WORK"
[ -d "$HERE/node_modules" ] || (cd "$HERE" && npm install)
if [ ! -d vscode ]; then
  git init -q vscode
  git -C vscode fetch -q --depth 1 https://github.com/microsoft/vscode.git "$COMMIT"
  git -C vscode checkout -q FETCH_HEAD
fi
cd vscode
# Types only. Install scripts build native modules the indexer does not need.
pnpm install --ignore-scripts --frozen-lockfile
node "$HERE/split_tsconfig.mjs" src/tsconfig.json 3
for i in 0 1 2; do
  NODE_OPTIONS=--max-old-space-size=11000 "$HERE/node_modules/.bin/scip-typescript" index \
    "src/tsconfig.scip-$i.json" --no-global-caches --output "$WORK/vscode-chunk-$i.scip"
done
node --max-old-space-size=8000 "$HERE/scip_to_graph.mjs" \
  "$WORK/vscode-chunk-0.scip,$WORK/vscode-chunk-1.scip,$WORK/vscode-chunk-2.scip" . "$WORK/vscode-graph"
