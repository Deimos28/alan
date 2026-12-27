# Does unexplained co-change reveal implicit coupling?

**The combined result met the frozen “promising” threshold** with 2 of 10 selections verified against 1 of 10 matched controls and both selected findings robust. For implicit contracts alone the result was a tie, 1–1, so the entire advantage came from duplicated validation logic.

## Held-out results

“Left” counts significant pairs after removing same-container and import-connected pairs. Precision combines implicit contracts (A) and duplicated maintenance (B).

| Repository | Left | Selected A+B | Controls A+B | Gap |
|---|---:|---:|---:|---:|
| [Django](results/django/ranked.csv) | 101 | 1/5 | 0/5 | +20 pp |
| [pytest](results/pytest/ranked.csv) | 0 | — | — | — |
| [Scrapy](results/scrapy/ranked.csv) | 27 | 1/5 | 1/5 | 0 pp |
| Total | 128 | 2/10 | 1/10 | +10 pp |

Pytest had 73 significant pairs. Containment removed 52 and directed reachability removed 21. There was nothing to review.

## How much better than matched draws?

Three fresh-context AI agents each reviewed a different subset of the [shuffled pairs](packets.csv). [Decisions](reviews/) were committed at `d04ddb4` before decoding the [key](assignments.json). All ten matches met the activity, lifetime and directory targets.

Candidates alone won two comparisons, controls alone one, and neither side seven. The exact paired test gives **p = 1.00**. The 95% interval for the candidate share of discordant wins spans 9–99%. Shared files further limit independence. Three selections had missed explicit relationships and five reflected mechanical or shared work.

## What had to stay consistent?

* **Scrapy, rank 5, A.** [Cache storage](https://github.com/scrapy/scrapy/blob/7fe6b3c90a273d1a749fbb363731e9c9361d17bc/scrapy/extensions/httpcache.py#L343-L364) writes `cache_timestamp`. [Middleware](https://github.com/scrapy/scrapy/blob/7fe6b3c90a273d1a749fbb363731e9c9361d17bc/scrapy/downloadermiddlewares/httpcache.py#L203-L219) clears it when fresh content replaces a stale response. A one-sided rename leaks stale metadata. Configuration connects the components but leaves this side effect implicit. [Coordinated change](https://github.com/scrapy/scrapy/commit/6057f02ddeb7c88790e4ea0b78b80df346872842).
* **Django, rank 3, B.** [include](https://github.com/django/django/blob/bb4be85f88aa6535bcebf2cf2f7ea5661d8b45b5/django/template/loader_tags.py#L338-L358) and [blocktranslate](https://github.com/django/django/blob/bb4be85f88aa6535bcebf2cf2f7ea5661d8b45b5/django/templatetags/i18n.py#L501-L515) independently reject duplicate options and empty `with` clauses. Their shared parser leaves these checks to callers. One tag could accept invalid syntax the other rejects. [Matching loops introduced together](https://github.com/django/django/commit/3ae9117c467f9fabed8736949dee209d40293b8d).
* **Scrapy control P11, A, medium confidence.** The [embedded shell](https://github.com/scrapy/scrapy/blob/7fe6b3c90a273d1a749fbb363731e9c9361d17bc/scrapy/shell.py#L292-L302) must [restore](https://github.com/scrapy/scrapy/commit/8ee48174717591bbf74497fded060d7ae83d67ba) the prior SIGINT handler or Ctrl-C shutdown can stop working. The [installer](https://github.com/scrapy/scrapy/blob/7fe6b3c90a273d1a749fbb363731e9c9361d17bc/scrapy/utils/_ossignals.py#L16-L30) is now re-exported by the sampled file. The contract concerns its behavior, with weaker evidence for that particular path.

## Robustness and the strongest counterexample

Six selections survived both the ten-unit cap and five-change minimum. Scrapy's cache pair rose to first and Django's tags fell to fifth. In each [calibration repository](CALIBRATION.md), 1/199 randomized histories yielded any BH discovery and 0/199 yielded unexplained pairs. Five of six plants were detected. These checks do not establish Poisson calibration on real workflows. A [post hoc calibration check](CALIBRATION.md#post-hoc-audit-after-the-verdict) found that switching date conventions halved xdyn’s significant count.

Scrapy's **first** result also survived both checks. Eight joint edits against 0.43 expected led to [two compatibility wrappers](reviews/two.md#p08--d--high). A [bulk move](https://github.com/scrapy/scrapy/commit/49ed471a611d81ee5d55834ee95827f7ae3992bc) left similar warnings around unrelated exports. A stable rank can preserve an obsolete explanation.

## Recommendation

**Investigate further.** The combined rule cleared its threshold in two of three repositories by a single extra finding. Repeat on new repositories with independent duplicate reviews before claiming discovery value. One rating per pair leaves disagreement unmeasured. Neither maintainer novelty nor a benefit from changing code was tested.

[Results ledger](DETAILS.md) · [Frozen rules](PARAMS.md) · [Reproduction](README.md)
