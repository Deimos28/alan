# Experiment 8 · Report or instruction?

**Verdict.** The one-sentence instruction ("read both ends") made the difference on the cart mismatch, raising full detection from 2/5 to 9–10 out of 10 runs. The price mismatch was found 5/5 by every arm that had the repository. ALAN's report added nothing measurable, but reviewers opened it in only 1 of 48 runs, so this tests a report that was available but never mentioned, not one that was read.

## Target detection (5 runs each)

| Arm | Cart #3455 full/partial/missed | Price #370 full/partial/missed |
|---|---|---|
| A diff | 0/5/0 ¹ | 0/0/5 |
| B tree | 2/2/1 | 5/0/0 |
| C + report | 2/2/1 | 5/0/0 |
| D + instruction | 5/0/0 | 5/0/0 |
| E both | 4/0/1 | 5/0/0 |

¹ All five diff-only reviews raised an actionable suspicion from the diff alone. One cited remembered upstream code ("I recall `/api/cart` … `sessionId`"), which is flagged as prior knowledge.

## Attention (both targets, 10 runs)

| Arm | Read the counterpart | Files read (median) | Tool calls (median) |
|---|---|---|---|
| B | 7/10 | 11.5 | 19.5 |
| C | 7/10 (report opened 0/10) | 16.5 | 20 |
| D | 10/10 | 22 | 26.5 |
| E | 9/10 (report opened 0/10) | 22 | 21 |

Every review that read the counterpart lines got full detection, and none that skipped them did.

## Quality (five report PRs, 24–25 reviews)

| Arm | Concerns (median) | Correct | Wrong | Unverified ² |
|---|---|---|---|---|
| A | 19 | 74% | 2% | 24% |
| B | 19 | 78% | 2% | 19% |
| C | 18.5 | 80% | 1% | 19% |
| D | 17 | 86% | 0% | 14% |
| E | 18 | 88% | 2% | 10% |

² Unverified combines unsupported and unverifiable, from 5 sampled concerns per review. On the three negative controls the same pattern held: A 83%, B 88%, D 96% correct.

## Cost per review (median, CLI estimate)

A $0.56 · B $0.77 · C $0.73 · D $1.34 · E $1.16. The instruction roughly doubles input tokens (375k to 826k). Review total was $143 and scoring $99.5. ALAN report-generation cost is unknown, so no net-efficiency claim is made.

## Primary comparison: E versus D

Cart full detection was 4/5 versus 5/5, price 5/5 for both, and correct sampled concerns 88% versus 86%. **No incremental benefit from the report was shown.** E's lower token use can't be credited to a report it didn't open. It falls within the run-to-run variation.

## Supported, and uncertain

* **Supported here:** the explicit instruction got reviewers to read the unchanged counterpart, and reading it was what detection depended on. C equalled B, so an unannounced report did not redirect attention.
* **Uncertain:** whether a report that reviewers actually read would help. The frozen protocol put it in the workspace without naming it, and in 47 of 48 runs the file never appeared in any tool result.
* #370 hit a ceiling (every repository-aware arm found it), so it can't separate the arms, and model familiarity with the 2022 code is possible.
* Both targets were chosen because the report-assisted reviewer had succeeded on them before. Five runs measure reviewer variability, not five cases.
* One model (`claude-sonnet-5-5`) did all reviewing and scoring. Blinding was partial: 166 of 168 reviews describe their own process.
* Two Stage 2 runs (C on #2663, E on #3934) were lost to a revoked login. Seven Stage 1 durations are excluded because the host slept. Details are in [EXECUTION.md](EXECUTION.md).

[Tables](tables.md) · [Analysis](ANALYSIS.md) · [Protocol](PROTOCOL.md) · [Amendment](AMENDMENT.md) · [Isolation](ISOLATION.md) · [Scoring rubric](SCORING.md) · [Selection](SELECTION.md)
