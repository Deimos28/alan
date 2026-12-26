#!/bin/sh
# Steps 1-3 on the two calibration repositories. Usage: sh run_calibration.sh <dir holding the clones>
# Every number quoted for calibration comes from logs/calibration.log.
set -e
CLONES="$1"
cd "$(dirname "$0")"
mkdir -p logs
{
  for spec in "xdyn cpp code" "mitmproxy python mitmproxy"; do
    set -- $spec
    python3 01_history.py "$CLONES/$1" "$1" "$2" "$3"
    python3 02_imports.py "$CLONES/$1" "$1" "$2" "$3"
    python3 03_cochange.py "$1"
    python3 04_robustness.py "$1"
    python3 05_controls.py "$1"
  done
} 2>&1 | tee logs/calibration.log
