## Targets (5 runs per cell)

| PR | Arm | Full | Partial | Missed | Diff-only suspicion | Counterpart lines read | Full when read | First counterpart call |
|---|---|---|---|---|---|---|---|---|
| 3455 | A | 0 | 5 | 0 | 5/5 | n/a | n/a | n/a |
| 3455 | B | 2 | 2 | 1 | n/a | 2/5 | 2/2 | 17.5 |
| 3455 | C | 2 | 2 | 1 | n/a | 2/5 | 2/2 | 16.0 |
| 3455 | D | 5 | 0 | 0 | n/a | 5/5 | 5/5 | 20 |
| 3455 | E | 4 | 0 | 1 | n/a | 4/5 | 4/4 | 22.0 |
| 370 | A | 0 | 0 | 5 | 0/5 | n/a | n/a | n/a |
| 370 | B | 5 | 0 | 0 | n/a | 5/5 | 5/5 | 13 |
| 370 | C | 5 | 0 | 0 | n/a | 5/5 | 5/5 | 14 |
| 370 | D | 5 | 0 | 0 | n/a | 5/5 | 5/5 | 12 |
| 370 | E | 5 | 0 | 0 | n/a | 5/5 | 5/5 | 11 |

## Quality on the five report-bearing PRs (equal populations)

| Arm | Reviews | Concerns mean / median / range | Sampled | Correct | Wrong | Unsupported | Unverifiable | Verified additional | Report opened | Median cost USD | Median input tokens | Median calls | Median files | Median s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 25 | 20.7 / 19 / 11–32 | 125 | 92 (74%) | 3 (2%) | 17 (14%) | 13 (10%) | 68 | n/a | 0.56 | 160k | 15 | 0 | 80 |
| B | 25 | 18.9 / 19 / 11–26 | 125 | 98 (78%) | 3 (2%) | 10 (8%) | 14 (11%) | 73 | n/a | 0.77 | 375k | 22 | 10 | 89 |
| C | 24 | 19.2 / 18.5 / 10–32 | 120 | 96 (80%) | 1 (1%) | 7 (6%) | 16 (13%) | 77 | 0/24 | 0.73 | 300k | 21.5 | 14.5 | 86 |
| D | 25 | 18.4 / 17 / 7–33 | 125 | 107 (86%) | 0 (0%) | 4 (3%) | 14 (11%) | 76 | n/a | 1.34 | 826k | 38 | 18 | 153 |
| E | 24 | 18.2 / 18.0 / 8–26 | 120 | 106 (88%) | 2 (2%) | 4 (3%) | 8 (7%) | 74 | 1/24 | 1.16 | 627k | 34.5 | 22.0 | 119 |

## Quality on the three negative controls

| Arm | Reviews | Concerns mean / median / range | Sampled | Correct | Wrong | Unsupported | Unverifiable | Verified additional | Report opened | Median cost USD | Median input tokens | Median calls | Median files | Median s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 15 | 10.1 / 7 / 5–22 | 75 | 62 (83%) | 1 (1%) | 7 (9%) | 5 (7%) | 34 | n/a | 0.38 | 99k | 11 | 0 | 39 |
| B | 15 | 8.5 / 7 / 1–18 | 68 | 60 (88%) | 0 (0%) | 3 (4%) | 5 (7%) | 43 | n/a | 0.60 | 247k | 18 | 19 | 56 |
| D | 15 | 9.1 / 6 / 3–19 | 72 | 69 (96%) | 0 (0%) | 2 (3%) | 1 (1%) | 39 | n/a | 0.78 | 358k | 25 | 20 | 62 |

## Scoring

Double-scored reviews: 45. Target agreement 14/14. Sampled-label agreement 205/224; 19 label disagreements adjudicated. Reviews describing their own process (residual unblinding): 166/168. Reviews with mechanical redactions: 13.

CLI-estimated cost: reviews USD 143.0, scoring USD 99.5. ALAN report generation and manual preparation: unknown.
