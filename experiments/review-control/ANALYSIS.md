# Supplementary analysis

Numbers come from [results.json](results.json) (the frozen `analyse.py`, run against score commit 957355c) and [tables.md](tables.md) (`tables.py`). Both read only the committed key, scores and measurements.

## Run accounting

170 slots were planned and 168 reviewed. Two are infrastructure failures with no review: C on #2663 and E on #3934, both from a revoked login mid-run. 39 slots needed their one permitted retry, which succeeded. No run hit the turn, cost or wall-clock budget. Every run reported `claude-sonnet-5-5`. Seven Stage 1 durations are nulled because the host slept ([EXECUTION.md](EXECUTION.md)).

The frozen `analyse.py` computes contrasts only on complete populations. In the "additional" stratum, C and E have 14 of 15 reviews, so it reports only D−B there. The quality table in REPORT.md pools the five report PRs (24–25 reviews per arm) and states its denominators instead.

## Mechanism questions

* **Did the report send reviewers outside the diff?** No. They opened supplementary.md in 1 of 48 C/E runs (an E run on #457) and never on a target. In the other 47 runs the file never appeared in any tool result. All repository-aware arms read outside the diff on the targets (10/10 each), so the report wasn't needed for that.
* **Did reviewers read both ends more often?** Only with the instruction. Counterpart lines were read in B 7/10, C 7/10, D 10/10 and E 9/10. On #3455 alone: B 2/5, C 2/5, D 5/5, E 4/5.
* **Did reading both ends lead to detection?** Every time. Full detection given counterpart lines read was 7/7, 7/7, 10/10 and 9/9. No review got full detection without reading them, and the partials and misses are exactly the runs that didn't read them.
* **Did they reach the files faster?** No consistent difference. The median first counterpart call on #3455 was 17.5 (B), 16 (C), 20 (D) and 22 (E), and on #370 it was 11–14 in every arm. Instructed reviewers did more work overall: on the report PRs, median calls were 38 (D) and 34.5 (E) against 22 (B).
* **Did the report distract from other concerns?** No sign of it. Concern counts and verified additional findings are similar across B, C, D and E. The report was barely opened anyway.
* **Did the instruction alone achieve the effect?** Yes, on #3455. D matched or beat E on every target measure.
* **Did the combination add anything?** Not demonstrated. E versus D is 9/10 versus 10/10 full detection on the targets, and 88% versus 86% correct sampled concerns.

## Diff-only arm (A)

On #3455 all five A reviews raised an actionable suspicion about the cart query key. Four were grounded in the diff. One relied on recall ("I recall `/api/cart` GET and DELETE using a `sessionId` parameter"), which is flagged as possible prior knowledge. None could cite the handler, since it wasn't available, so all score as partial. On #370 no A review raised the pricing concern. Its five outside-claim flags concern general crate knowledge (prost-build, opentelemetry re-exports, reqwest timeouts), not the target. A reviews produced the most concerns and the highest unsupported share (14% on report PRs).

## Reviewer instability

Concern counts vary widely within a cell: on #457, A ranged from 14 to 30 and D from 17 to 33, and on #2663, C ranged from 17 to 32. Target outcomes vary only where the counterpart read varies (#3455 in B, C and E). The token difference between E and D (627k versus 826k median) is smaller than the within-cell spread, and E didn't open the report, so it isn't attributed to the report.

## Scoring reliability

45 reviews were double-scored by independent fresh scorers. Target scores agreed 14/14, so no target adjudication was needed. Sampled labels agreed 205/224, and a third scorer settled the 19 disagreements before decoding. Blinding was weak: 166 of 168 reviews describe their own process, for example "I could only read change.diff" or "both ends of each interface". The mechanical redaction changed 13 reviews. Reviewers and scorers are the same model, so shared blind spots aren't excluded.

## Costs

CLI-estimated: reviews USD 143.0, scoring USD 99.5. Median per review on the report PRs: A 0.56, B 0.77, C 0.73, D 1.34, E 1.16. ALAN's report-generation and manual preparation costs are unknown, and the report was rarely read, so there is no basis for an efficiency claim about the report.
