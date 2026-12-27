# Frozen before counting any held-out pairs

ALAN base 12d155d3ac4cee406eef1ad0d006ec677f845602.
Full history through the following inclusive Git tips, no start cutoff.

| Repository | Revision |
|---|---|
| sirehna/xdyn | 4c4db1c166abe12baf82c928bbaebd502c2b6897 |
| mitmproxy/mitmproxy | 6525b82a29f9a1633953d1e74f95239f48b8053b |
| django/django | bb4be85f88aa6535bcebf2cf2f7ea5661d8b45b5 |
| pytest-dev/pytest | b252dc21da10c669486b2ace7b052a6b049b7e4b |
| scrapy/scrapy | 7fe6b3c90a273d1a749fbb363731e9c9361d17bc |

[Sampling plan](DESIGN.md) and 1_baseline.py at c0d1d2f are incorporated
unchanged. All are full clones. Read blobs and commit metadata only. Omit
outgoing imports from syntactically unparseable files and log the errors.
C++ extensions include .h and .c. Split Python root containers by package.

## Primary endpoint

Retain the original baseline. The known mechanisms led both lists, the
negative controls did not show a large excess, and the alternative empirical
tails cannot resolve the required multiplicity. For UTC committer quarters
with 1–20-unit non-merge commits, sum products of unit frequencies divided
by eligible commit count per quarter. Use inclusive Poisson upper tails.
BH 5% over all n(n−1)/2 present-path unit pairs including inactive and
zero-hit pairs. Exclude same container then either directed reachability.
Rank by ascending unadjusted p then lexical unit pair. No additional support
floor (at least one hit is implicit). Review up to five per repository.

Predefined secondary checks on those same pairs, computed once with the
packets, are top-five survival after full recomputation at cap 10 and
survival of a five-joint-commit support floor on the primary ranking.
Require both for robustness. Also tabulate descriptive excess and ratio
ranks as in CALIBRATION.md. Only calibration uses permutations (seed 631,
199 restarts) and planting. Flag a major failure if over 10% of null runs
in either calibration repository yield any BH discovery.

## Paired samples

In django, pytest, scrapy order, ascending primary rank, randomly draw one
unused distinct pair among the five nearest available in the same repository
(Python Random 6201, shared stream). Exclude all selected pairs and apply
identical structural exclusions. Permit shared endpoints and unselected
discoveries. Both units must be active. Never use joint count or p in distance.

Sort endpoint activities low to high. Minimize sum of absolute natural log
ratios for those two activities and for one plus overlapping lifetime
quarters, plus 0.5 per directory step difference. Lifetime spans first through
last eligible quarter inclusive. Directory distance counts parent hops from
both file directories to their common prefix. Break ties by lexical pair.
Target each activity and smoothed overlap within twofold and distance within
one step. Prefer matches meeting all targets, fall back to the nearest pool
if none, flag deviations. If no pair is available leave unmatched and report.
Shuffle all packet rows together with separate Random 6202, assign sequential
opaque numbers. Do not expose the key until classifications are frozen.

## Review and decision

Fresh-context reviewers see only repository, revision, paths, equal Git
access and [instructions](REVIEW.md). Record one primary label and confidence
per pair. A = implicit contract, B = duplicated maintenance, C = missed
explicit structure, D = mechanical change, E = shared work without contract,
F = none identified, G = insufficient evidence. Count A and B separately
and together with no confidence-based exclusions. Precision uses actual
selected n, no padding. Compare paired A+B rates, discordances and exact
two-sided sign test conditional on discordant pairs. Report zero denominators
as undefined. Pairs can share units so independence is questionable.

Promising requires A/B in at least two held-out repositories, higher A+B
rate than controls, two robust selected A/B findings and no major null failure.
Missing verification, isolated results, sensitivity, a small positive gap
without these conditions or serious calibration doubt are inconclusive.
With adequate evidence, no discoveries, no advantage or mostly C/D are
unpromising. Report conflicts explicitly. This is a decision heuristic only.
