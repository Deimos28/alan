# Frozen parameters — Experiment 6

Frozen after calibration (xdyn `4c4db1c1`, mitmproxy `6525b82a2`) and
before any held-out repository was cloned or run. ALAN revision this
branch started from: `12d155d` (main).

The frozen method is the **baseline as given**. No robustness variant was
adopted, and nothing was changed to bring the calibration counts closer to
the known ones.

## Method

| Parameter | Value |
|---|---|
| History | `git log --no-merges --no-renames --name-only HEAD`, full clone. A shallow clone's boundary commits are dropped |
| File identity | Path as it is at HEAD. No rename following |
| Unit | One source file. C/C++: header and source with the same stem in the same container are one unit |
| Source extensions | C/C++ `.h .hpp .hh .c .cc .cpp`; Python `.py`. Other languages: see "Held-out rule" |
| Test code | Excluded: any path with a directory or file name containing `test` (case-insensitive) |
| Container | First directory under the source root. Files directly in the root share the container `(root)` |
| Commits used | Non-merge, touching 1 to 20 units (after exclusions) |
| Quarter | Calendar quarter of the author date, UTC |
| Observed | Number of used commits touching both units |
| Expected | Sum over quarters of n_A · n_B / N, N = used commits in the quarter |
| Test | Poisson upper tail P(X ≥ observed) |
| Multiple testing | Benjamini-Hochberg at 5% over **all** unit pairs (pairs never committed together have p = 1) |
| Import edge | C/C++: `#include`, resolved by file name, same container preferred if ambiguous. Python: `import` / `from … import` anywhere in the file, read with `ast`, resolved to the module file or the package `__init__.py` |
| Import path | A directed chain of import edges from one unit to the other, in either direction |
| Unexplained | Significant, different containers, no import path |
| Ranking | By p-value, ties by more common commits |

## What is verified on a held-out repository

- The top five **unexplained** pairs by p-value. If there are fewer than
  five, only those; the table says how many there were.
- Separately, and labelled as below the significance threshold: the next
  pairs by p-value among those with different containers and no import
  path, up to five pairs in total. They are not counted as findings of
  the method.
- One run per repository. No parameter is changed after seeing a result.
  A repository that yields nothing is reported as yielding nothing.

## Held-out rule (stated before running)

- Revision: default branch HEAD at clone time, recorded in the log.
- Source root, Python: the importable top-level package named after the
  project (`<repo>/<pkg>/` or `<repo>/src/<pkg>/`). If the project ships
  several top-level packages, the one with the most `.py` files; the
  choice is written here before the run.
- Source root, other languages: the single top-level directory holding
  the production source (`src/`, `lib/`, `code/` or the like), written
  here before the run. If the language is not C/C++ or Python, the
  import extractor for it is added to `02_imports.py` and described here
  before the run, with the same definition of an import path.
- Container: first directory under that root. Not changed afterwards.

| Repository | Language | Source root | Container rule | Notes |
|---|---|---|---|---|
| _to be filled before each run_ | | | | |

## Calibration outcome at freeze time (from `logs/calibration.txt`)

| | Units | Commits used | Significant | Unexplained | Top pair |
|---|---:|---:|---:|---:|---|
| xdyn | 195 | 1,488 | 92 (known: 99) | 1 (known: 5) | simulator_api / builders (matches) |
| mitmproxy | 251 | 2,345 | 115 (known: 122) | 4 (known: 5) | options.py / tools/cmdline.py (matches) |

Differences from the known results are reported, not corrected. Likely
contributors, none of them tested: a different test-exclusion or unit
rule in the original run, a narrower notion of import path there, and
(mitmproxy) a later HEAD.
