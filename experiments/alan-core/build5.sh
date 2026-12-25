#!/bin/sh
set -eu
cargo build --release --bin lab5
../../node_modules/.bin/vite build web5 --outDir node_modules/.dist --emptyOutDir
if rustup target list --installed | grep -q '^wasm32-unknown-unknown$'; then
 rustc -O --crate-type cdylib --target wasm32-unknown-unknown web5/local.rs -C panic=abort -C strip=symbols -o web5/node_modules/.dist/local.wasm
fi
