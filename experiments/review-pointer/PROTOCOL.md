# Experiment 9 · protocol, fixed before any review

Question: can a pointer to the new interfaces, placed in the reviewer's prompt, match "read both ends" (Experiment 8, arm D) on the cart mismatch at lower total cost, and can an agent produce that pointer once instead of an extractor?

## Reused from Experiment 8 without change

Recorded commit: `1de9e19` (branch `research/review-control`).

| Item | Source |
|---|---|
| Packets | The tree + diff archive Experiment 8 gave arms B and D for each PR, byte for byte. SHA-256 per PR is in [packets.json](packets.json) and equals the Experiment 8 deck's own record. |
| Sandbox profile | `../review-control/runner/reviewer.sb` |
| Runner, scorer, measurement code | `../review-control/runner/{run,score,measure}.py`, imported by [drive.py](drive.py), which only redirects paths |
| Model and settings | `claude-sonnet-5-5`, effort high, Read/Grep/Glob, 40 turns, USD 5, 900 s, 4 workers, the uniform system prompt |
| Task sentence | "Review this pull request for correctness and potential regressions. List each concern with the files and lines that support it." |
| Rubric and blind scoring | [SCORING.md](SCORING.md) (identical copy) and the Amendment 1 procedure: redaction, two passes, double scoring for IDs starting 0–3, adjudication |
| Retry rule | One fresh retry only if no model turn was delivered. Anything else is kept as it is. |
| Arm D | The existing 40 runs (5 per PR), their scores and measurements. Not rerun, not rescored. |

One host fact changed: the `claude` symlink now points at CLI 2.1.358. Experiment 8 ran on 2.1.80, which is still installed, so `drive.py` calls that binary directly. The sandbox profile already allows it.

## Arms

* **P**: task sentence, blank line, then the block in [pointers/P/](pointers/P/).
* **T**: task sentence, blank line, then the block in [pointers/T/](pointers/T/).

Neither arm gets the "read both ends" sentence. Five runs per arm per PR, 80 in all, one stage, shuffled with `random.Random(81109)`, random 128-bit IDs. For #943, #2214 and #3568 both blocks are the header and "None identified.", as specified. No first pass is run for those three.

### How the P block is produced

[extract_pointer.py](extract_pointer.py) runs the unmodified `services.py`, `calls.py` and `evidence.py` from `4860d2c` on each PR's base and head and times them. [blocks.py](blocks.py) prints one line per new directed service pair, the unit Experiment 7 uses:

* caller: every call-site file and line the extractor recorded for that pair at head
* callee: the pair's `structural` contract locations inside the callee's service directory. If there are none, those outside both services (shared definitions such as the proto). If there are none, "not located".

Only locations are printed. Operation names, descriptions and evidence labels are left out.

Two things to know when reading P's result:

1. The extractor has no per-route callee. For the ten shop routes in #3455 it knows one callee location for the whole pair, `cart.ts:11`. The block says so as one line, not ten.
2. Callee locations come from Experiment 7's hand-written `anchors.tsv`. `behavioural` anchors were excluded because they sit on the defect lines and were written with the defects known. The `structural` ones are still hand-chosen, and for #370 the structural anchor is line 21, next to the 8.90 line. P is therefore a favourable case for an extractor, not a neutral one.

### How the T block is produced

One sandboxed agent run per report PR, same packet, model and settings, with this user prompt and nothing else: "List every interface this change introduces or starts using, with the file and line of both ends. Do not review the change." The answer is saved verbatim as `pointers/T/<pr>.firstpass.md`. The block `pointers/T/<pr>.txt` is that answer reduced by hand to the P format, with these rules, written after seeing that the answers were free-form and before any review:

* A table row is one line. A table whose rows are the roles of one interface (caller, callee, listener) is one line. A numbered or bulleted item without a table is one line.
* Each line carries every file and line the agent gave for that item: the using, sending or reading end as caller, the serving, defining or setting end as callee. An end with no location is "not located". An item with no file and line at all is dropped.
* Dropped: bullets that follow a table inside an item, heading-level locations above a table, and sections the agent itself marked as unchanged, not changed, mismatches, unmatched wiring or caveats.
* A leading `tree/` is removed. A bare file name is expanded to the full path only where the same answer gives that path. Nothing else is added, corrected or reordered. Names, values, descriptions and remarks are left out.

The reduction is a judgement step by the coordinator. Both files are committed so it can be audited line by line.

## Decision rule, as given, with the two readings it needs

* "4 of 5 full on the cart target" means at least four of the arm's five #3455 runs scored full. A failed run is not a miss, but it is not a full either.
* "Median total cost" is the median over all of the arm's reviewed runs across the eight PRs of: that review's CLI-estimated dollars, plus the dollars of producing its PR's pointer divided by 5. D's figure is the median of its 40 Experiment 8 runs. "At least 25% below" means arm median ≤ 0.75 × D median.
* P's pointer costs seconds of extractor runtime and no model dollars. The runtime is reported next to the dollars.

Also reported, without changing the verdict: the same comparison on #3455 alone, on input tokens, and with the pointer cost unamortised.

## Order of commits

1. This protocol, the scripts and all sixteen blocks, after the hand check for `user_id`, `sessionId`, 8.99, 8.90 and any statement about correctness.
2. Verbatim reviews, before scoring.
3. Blind scores, before the arm key is released.
4. Key, measurements, traces, report.

## Known weaknesses, stated in advance

* D ran on 27 December and P/T on 28 December. Same CLI build and model name, but the model build cannot be pinned.
* Scorers can tell P/T reviews from D reviews in principle, since D is not rescored. P and T are scored blind to each other.
* A review may mention the list it was given. The Experiment 8 redaction patterns do not cover that, and are kept as they are.
