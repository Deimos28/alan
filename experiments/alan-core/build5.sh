#!/bin/sh
set -eu
cargo build --release --bin lab5
../../node_modules/.bin/vite build web5 --outDir node_modules/.dist --emptyOutDir
