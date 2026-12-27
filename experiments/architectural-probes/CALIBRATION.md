# Calibration before holdout

| Measure | xdyn historical → here | mitmproxy historical → here |
|---|---:|---:|
| Units | 219 → 193 | 251 → 229 |
| Eligible commits | 2,087 → 1,487 | unknown → 2,323 |
| BH discoveries | 99 → 181 | 122 → 98 |
| Unexplained | 5 → 4 | 5 → 8 |
| Leader, observed / expected | 26 / ~2 → 9 / 0.63 | 38 / ~11 → 38 / 11.20 |

Both known leaders rank first, with neither direction reachable. In xdyn
[registration](https://github.com/sirehna/xdyn/blob/4c4db1c166abe12baf82c928bbaebd502c2b6897/code/observers_and_api/src/simulator_api.cpp#L51)
selects Airy. The [generic template](https://github.com/sirehna/xdyn/blob/4c4db1c166abe12baf82c928bbaebd502c2b6897/code/core/inc/SimulatorBuilder.hpp#L93)
constructs a builder. The [specialization](https://github.com/sirehna/xdyn/blob/4c4db1c166abe12baf82c928bbaebd502c2b6897/code/parser_extensions/inc/builders.hpp#L65)
and [implementation](https://github.com/sirehna/xdyn/blob/4c4db1c166abe12baf82c928bbaebd502c2b6897/code/parser_extensions/src/builders.cpp#L35)
must agree with that registration. Link behavior was not tested.
In mitmproxy [two option keys](https://github.com/mitmproxy/mitmproxy/blob/6525b82a29f9a1633953d1e74f95239f48b8053b/mitmproxy/options.py#L95-L101)
reappear as [CLI literals](https://github.com/mitmproxy/mitmproxy/blob/6525b82a29f9a1633953d1e74f95239f48b8053b/mitmproxy/tools/cmdline.py#L62-L63)
used for [dictionary lookup](https://github.com/mitmproxy/mitmproxy/blob/6525b82a29f9a1633953d1e74f95239f48b8053b/mitmproxy/optmanager.py#L420).

Path sensitivity is large. As a calibration diagnostic only, count the two
basenames anywhere in non-merges without size filtering. This gives 27.
Old simulator_api locations include code/simulator and code/core. This
explains why following identity could matter. It does not reconstruct the
previous protocol. The unfiltered mitmproxy package contains 254 Python
files, including three under test and 20 under contrib. Prior revisions,
exclusion lists and denominators are unknown. Neither the xdyn commit gap
nor the discrepancy in BH totals can be uniquely attributed.

```sh
git -C "$PROBES/xdyn" log --no-merges --no-renames --format=@%H --name-only 4c4db1c166abe12baf82c928bbaebd502c2b6897 |
awk '/^@/{n+=a*b;a=b=0} /\/simulator_api\.(cpp|hpp)$/{a=1;seen[$0]++} /\/builders\.(cpp|hpp)$/{b=1} END{print n+a*b;for(i in seen)print i,seen[i]}'
git -C "$PROBES/mitmproxy" ls-tree -r --name-only 6525b82a29f9a1633953d1e74f95239f48b8053b mitmproxy | grep '\.py$' | cut -d/ -f2 | sort | uniq -c
```

## Null and sensitivity

Each restart starts at actual incidence. In each quarter try ten swaps
per incidence, drawing two slots independently with replacement. Reject if
either cross-edge exists, otherwise exchange unit endpoints. Check every
row size and all column totals. Seed 631 per repository. Mean accepted
18,830 of 22,350 and 35,464 of 46,410 attempts per run. Symmetric proposals
preserve a uniform stationary law, finite mixing is unproven, small strata
may barely move and no author or feature clusters are preserved.
199 histories took 4.7 and 9.4 seconds respectively on this machine.

For **each** repository 198 runs gave zero BH hits, one run one hit
(1/199, 0.50% with any), zero unexplained in all 199. No obvious excess
of family-wide false discoveries here. Individual means differ. The top
pairs had randomized means 1.01 and 12.34 and maxima 5 and 21 versus
Poisson means 0.63 and 11.20. Both empirical tails hit the floor 1/200,
far above first BH cutoffs 0.05/18,528 and 0.05/26,106. No empirical FDR
claim. Negative controls use the full family and unchanged expectations.

See each results directory for negative.csv, positive.csv, timing.json
and robustness.csv. For each top baseline row, cap10 recomputes all
margins and BH, blank if absent. Excess and ratio rank all structurally
eligible observed pairs, ratio needs five shared changes. Randomized
and inverse-size (1/k per pair, exact integer scale) rankings use inclusive
plus-one tails over the same histories, ties broken by larger standardized
excess with SD floored at 0.5 in integer units. These are exploratory
ranks, no significance calls on fractional counts.

Only xdyn ranks 1–2 and mitmproxy rank 1 survive cap10. Both leaders
stay first and within five by inverse size. Ratio moves mitmproxy's
leader to 14. Secondary findings look sensitive. In separate trials plant
15 two-unit commits in the busiest quarter for the minimum, median and
maximum activity-product zero-hit eligible pairs with positive activity.
Recompute the quarter and whole family. Five rank first. Mitmproxy's
high-activity pair misses (adjusted 0.0825). This artificial challenge
can predate a path's first use. Zero previous joint changes does not
guarantee genuine independence.

## Post hoc audit after the verdict

The first push revealed a separate calibration on the remote branch.
Its [parameters and results](prior-calibration/PARAMS.md) had not been fetched
during sampling, freezing or review. Those runs use author
dates. Their xdyn inventory adds base91x/base91 and base91x/sample. Their
mitmproxy inventory adds 20 contrib units and the two generated files.
That accounts for 195 versus 193 and 251 versus 229 units respectively.

[Date audit](date-audit.csv) holds this study's units, commit cap, observed
counts and graph fixed. It uses archived touch records restricted to our
inventory, checks every observed pair and marginal activity against our
extraction, and checks all committer-clock expectations before reporting
both clocks. Rerun with `python 6_date_audit.py` after baseline extraction.

| Repository | Changed quarter | BH committer → author | Left committer → author |
|---|---:|---:|---:|
| xdyn | 363/1,487 | 181 → 90 | 4 → 1 |
| mitmproxy | 51/2,323 | 98 → 96 | 8 → 6 |

The clock alone accounts for much of the xdyn discrepancy with the
separate remote calibration (92 BH discoveries). It cannot explain the
difference between nine and 26 joint changes, since the total observed
count is unchanged. The earlier remote calibration also records nine.
These two comparisons are distinct from the original historical claims.
This sensitivity makes extrapolation risky. No held-out clock comparison
was run and no ranking or decision was revised.
