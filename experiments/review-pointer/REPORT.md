# Experiment 9 · Does a cached pointer match "read both ends" for less?

**P meets the rule and T does not: the pointer is worth caching, and on this evidence it still needs the extractor.** P found the cart mismatch 5/5 at a median total of $0.48 per review, 44% below D's $0.85; T found it 4/5 but at $0.66, 23% below D, short of the 25% bar ($0.64).

**Read this before acting on it.** P missed the price mismatch in all 5 runs, where D, T and even Experiment 8's no-instruction arm found it 5/5. The P reviews read the pointed-at quote handler and stopped: the 8.99 expectation sits in a shipping test that is not an end of the interface, and no P run was shown those lines. The decision rule looks only at the cart target, so the verdict stands as written, but a narrow pointer made the reviewer narrow.

## Detection (5 runs each, full / partial / missed)

| Arm | Cart #3455 | Price #370 | Read counterpart lines (cart · price) |
|---|---|---|---|
| D instruction | 5/0/0 | 5/0/0 | 5/5 · 5/5 |
| P extractor pointer | 5/0/0 | 0/0/5 | 5/5 · 5/5 |
| T agent pointer | 4/1/0 | 5/0/0 | 4/5 · 5/5 |

All 80 new runs completed; none failed. D is Experiment 8's existing runs, not rerun.

## Cost per review (median over 40 runs per arm, CLI estimate)

| Arm | Review | Pointer | Total | Total, pointer not spread |
|---|---|---|---|---|
| D | $0.85 | none | $0.85 | $0.85 |
| P | $0.48 | 14.6 s of extractor for 5 PRs, $0 | $0.48 | $0.48 |
| T | $0.62 | $3.19 for 5 PRs (1716k in, 41k out) | $0.66 | $0.95 |

| Arm | Input tokens | Output tokens | Tool calls | Concerns | Sampled concerns wrong |
|---|---|---|---|---|---|
| D | 421k | 14k | 27 | 15 | 0/197 (0%) |
| P | 188k | 7k | 21 | 10.5 | 5/190 (3%) |
| T | 283k | 10k | 27.5 | 13 | 4/193 (2%) |

"Total" spreads each pointer's cost over its 5 repeats. On the cart PR alone the totals are D $1.34, P $0.62, T $1.02. P reviews also raised fewer concerns than D.

## Pointer accuracy against the Experiment 7 record

| Arm · PR | Lines | Verified call sites listed | Pairs with a callee location in the callee's service | Lines outside the record |
|---|---|---|---|---|
| P · #3455 | 3 | 12/12 | 4/4 | 0 |
| P · #370 | 1 | 1/1 | 1/1 | 0 |
| P · #3934 | 1 | 1/1 | 1/1 | 0 |
| P · #2663 | 3 | 7/7 | 1/3 | 0 |
| P · #457 | 3 | 3/3 | 0/3 | 0 |
| T · #3455 | 37 | 10/12 | 4/4 | 26 |
| T · #370 | 7 | 1/1 | 1/1 | 4 |
| T · #3934 | 11 | 1/1 | 1/1 | 9 |
| T · #2663 | 16 | 7/7 | 3/3 | 11 |
| T · #457 | 18 | 3/3 | 0/3 | 14 |

The record verified 24 call sites in 12 new service pairs. P lists all of them in 11 lines but locates the callee for only 7 pairs, and for the ten shop routes of #3455 it has one callee location, the cart handler. T lists 22 of them in 89 lines (the other 2 are cited at the function's URL line, more than 5 lines from the call) and adds 64 lines the record does not cover: configuration, libraries, flags and build wiring. Those were not graded. For the cart call, T named the handler's GET branch directly.

## Limits

* One target with confirmed ground truth, five runs per cell. T's 4/5 against P's 5/5 is within run-to-run variation, and T missed the cost bar by $0.02.
* A small repository, so the cost gap may understate or overstate what a large one shows. One reviewer model.
* P is a favourable extractor: its callee locations come from anchors hand-written in Experiment 7. I excluded the ones sitting on the defect lines, but the rest were still chosen by someone who knew the code.
* T's block is the agent's free-form answer reduced to locations by hand. The raw answers are committed beside the blocks.
* The three control PRs got "None identified." in both arms, as specified, so no first pass was run or charged for them.
* D ran a day earlier on the same CLI build and model name. Scoring cost $41.92, new reviews $46.64.

[Protocol](PROTOCOL.md) · [Pointer blocks](pointers/) · [Reviews](reviews/) · [Scores](scores.json) · [Results](results.json) · [Key](assignments.json)
