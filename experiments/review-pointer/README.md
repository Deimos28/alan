# Experiment 9 · coordinator materials

[Report](REPORT.md) · [Protocol](PROTOCOL.md) · [Results](results.json) · [Rubric](SCORING.md)

Do not point reviewers or scorers at this repository.

## Commit trail

| Commit | Step |
|---|---|
| ffb646c | Protocol, P and T blocks, deck commitment ([status.json](status.json)), before any review |
| 5a436f4 | 80 verbatim reviews, analysis scripts, before scoring |
| 9299c11 | Blind scores, before the key was released |
| this commit | Key, measurements, traces, scorer records, report |

Reused from Experiment 8 at `1de9e19`: packets, sandbox profile, runner, scorer, rubric, settings and the 40 arm D runs.

## Contents

* [pointers/](pointers/): the sixteen blocks as given to reviewers, plus T's raw first-pass answers. [extractor.json](extractor.json) is the frozen extractors' output and runtime. [firstpass/](firstpass/) holds the first-pass cost and traces.
* [reviews/](reviews/) and [blinded/](blinded/): verbatim and redacted reviews by opaque ID. [scores.json](scores.json) and [scoring-raw/](scoring-raw/): blind scores and every scorer exchange.
* [assignments.json](assignments.json): the arm key. Its SHA-256 equals `assignment_sha256` in status.json.
* [measurements.json](measurements.json), [traces/](traces/), [probes/](probes/): cost, attention and the isolation probes.
* [accuracy.json](accuracy.json): pointer accuracy against the Experiment 7 record.

## Reproduce the tables

```sh
python3 accuracy.py > accuracy.json
python3 analyse.py > results.json
python3 report.py
```

## Reproduce the runs

Needs macOS `sandbox-exec`, Claude Code CLI 2.1.80, the Experiment 8 private deck and a demo clone. Paths in [drive.py](drive.py) are specific to this host.

```sh
DEMO=<clone> python extract_pointer.py <4860d2c cross-projection dir> > extractor.json && python3 blocks.py
python3 drive.py firstpass && python3 drive.py deck
python3 drive.py review && python3 drive.py score && python3 drive.py compile && python3 drive.py measure
```
