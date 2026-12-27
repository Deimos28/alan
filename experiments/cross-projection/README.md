# Experiment 7 · Cross-projection questions

Read [the short report](REPORT.md), [all real pairs](results/A-pairs.md),
[one complete historical review](results/370.md), [synthetic controls](CONTROLS.md)
and [independent verification](VERIFICATION.md) without running anything.

## Reproduce

ALAN started at [12d155d](https://github.com/Deimos28/alan/commit/12d155d3ac4cee406eef1ad0d006ec677f845602).
Use the **[frozen schema and extractors at 4860d2c90d0b58c81912b2b7bc00d4b5598efdb8](https://github.com/Deimos28/alan/tree/4860d2c90d0b58c81912b2b7bc00d4b5598efdb8/experiments/cross-projection)**.
The [tip](https://github.com/open-telemetry/opentelemetry-demo/tree/312df1f4dd3e8e32800bf1be195d85057e0daf20)
is pinned in tip.txt. Full clone without checkout. No demo dependencies,
tests, code generation or services run. Tested with Python 3.12.14,
DuckDB 2.0.1 and Git 2.56.1 on Linux. Only DuckDB is required beyond
Python's standard library and Git.

From this directory use an isolated Python environment and a disposable
working copy. extract.py rebuilds the experiment tables in facts.duckdb.
The database stays local. The histories must include the original PR refs.

```sh
set -eu
python -m pip install duckdb==2.0.1
export DEMO="$(mktemp -d)/demo"
git clone --no-checkout https://github.com/open-telemetry/opentelemetry-demo.git "$DEMO"
test "$(git -C "$DEMO" rev-parse --is-shallow-repository)" = false
git -C "$DEMO" cat-file -e "$(cat tip.txt)^{commit}"
for n in 3934 3455 2663 457 370; do
  git -C "$DEMO" fetch origin "refs/pull/$n/head:refs/heads/p$n"
done
python screen.py >results/screen.txt
git diff --exit-code -- results/revisions.csv
python extract.py
python synthetic.py
python results.py >results/checks.txt
python reports.py
git diff --exit-code -- results ':!results/timing.csv'
```

The check on [revisions.csv](results/revisions.csv) prevents silently
using changed heads. To inspect either query directly after extraction:

```sh
python - <<'PY'
import duckdb
from pathlib import Path
with duckdb.connect('facts.duckdb', read_only=True) as db:
    for file in ('question1.sql','question2.sql'):
        db.sql(Path(file).read_text()).show()
PY
```

[Checks](results/checks.txt) include all seven scenarios for each question,
multiplicity, missing evidence, objective separation and the same new
service pairs under three comparisons. [Timing](results/timing.csv)
is one wall-clock run of each extractor including interpreter start, Git
reads and inserts. Physical lines include comments and whitespace. The
timing excludes clone, PR discovery, manual annotation, synthetic loading,
SQL and review. Elapsed development effort was not separately measured.

## Inputs and outputs

* [Method](METHOD.md) gives exact coverage, historical screening and exclusions.
  [PLAN.md](PLAN.md) and [fixture answers](fixtures/expected.json) were
  committed at 3d36ec6 before historical screening. The later NULL display
  correction leaves thresholds unchanged.
* [Schema](schema.sql) · [Q1](question1.sql) · [Q2](question2.sql).
  Both queries use the same local database. A means repository only,
  B means fictional teams and objectives over repository evidence, C means
  wholly synthetic. A/B prefixes followed by a number identify PRs.
  C revisions start with C:. The two supplementary parent comparisons
  are stored in [integration-parent.json](results/integration-parent.json).
* [Source index](results/evidence.json) includes raw revision, file and line
  or a tree path for a service. Synthetic owner and objective rows are tagged.
  [Commit evidence](results/touches.csv) omits identity keys. Rebuild to
  reproduce intersections. Do not distribute the database as anonymized
  data. Hashed emails can be guessed. Use Git show at the exact revision,
  e.g. `git -C "$DEMO" show "$(cat tip.txt):pb/demo.proto" | nl -ba`.
* [Real Q1](results/A-question1.json) · [real Q2](results/A-question2.json)
  · [condition counts](results/summary.json). The latter uses True, False
  and None (unresolved). Q2 returns changed pairs still present at head.
  The Markdown renderer selects only new pairs, with five hand-written
  question prompts and a generic prompt for the rest. No LLM is needed
  to reproduce the reports.
* [Initial reports](https://github.com/Deimos28/alan/tree/ddf63b6980bd7c21362cb8d867c2d366c9fdba80/experiments/cross-projection/results)
  are preserved for the independent review's line numbers. The final reports
  incorporate additional pinned source evidence. Review discussion is
  confined to VERIFICATION.md. A manual audit is a judgment, not a
  deterministic step of the scripts.
