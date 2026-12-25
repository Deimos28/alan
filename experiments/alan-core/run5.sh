#!/bin/sh
# Run from experiments/alan-core. No upstream source generation.
set -eu
mkdir -p data5a
sh build5.sh
case "${1:-demo}" in
  demo) exec target/release/lab5 "${2:-small}" ;;
  test) cargo test --release; node web5/runner.mjs; ALAN_OUTPUT=target node web5/extra.mjs ;;
  short) node web5/bench.mjs short target/short.jsonl ;;
  gallery) node web5/gallery.mjs ;;
  all)
    node web5/runner.mjs
    for suite in target network filters history hybrid controls; do node web5/bench.mjs "$suite"; done
    node web5/extra.mjs
    python3 summary5.py
    node web5/gallery.mjs ;;
  *) echo "demo [small|wide|typical|software|uniform] | test | short | gallery | all"; exit 1 ;;
esac
