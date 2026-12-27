# Fictional inputs only

## B · Synthetic metadata over repository facts

[b.json](b.json) assigns four fictional teams and hypothetical p99 ceilings
in milliseconds measured at the provider boundary for successful requests
over a rolling 30 days. These assumptions are applied only to matching
services or pairs, never copied into the real owner records. The same
fiction is used on both sides of PR comparisons.

[All 23 pairs](results/B-pairs.md) · [Q1 rows](results/B-question1.json)
· [Q2 rows](results/B-question2.json)

Of 15 cross-team pairs, **recommendation → product-catalog** alone passes.
Three Kafka relationships remain unresolved because there are no eligible
broker source touches. The positive has two shared identities in a union
of 17 and two joint commits. Both are telemetry renames
([3374](https://github.com/open-telemetry/opentelemetry-demo/commit/530dc5b7218c93d203f833f898b0ebd26af745a4),
[3376](https://github.com/open-telemetry/opentelemetry-demo/commit/ac2ce62957b432ff9886bcedb31c141cfd9f50d4)).
This is a warning about the historical signal even under fictional ownership.

For #3455 the fictional chatbot requires ≤3,000 ms and agent offers
≤3,500 ms. The latter is weaker. Chatbot's actual 300 s configuration
default has no role in this comparison. For #370 the fictional quote
offer of 150 ms is within the 180 ms requirement. Neither statement
establishes achieved performance, end-to-end feasibility or a real pledge.

## C · Synthetic discrepancies

[Inputs](fixtures/scenarios.json) · [precommitted expectations](fixtures/expected.json)
· [Q1](results/C-question1.json) · [Q2](results/C-question2.json)

| Target of store | Q1 | Q2 |
|---|---|---|
| new | yes | New pair. Structural evidence, no recorded operational contract. p99 180 ms offered versus 100 required. Fallback unknown. |
| dark | unknown | New pair. Missing ownership, history and limits. |
| moved | no | Only location changed. |
| extended | no | New operation. p95 and p99 incomparable. |
| switched | no | Transport changed. |
| removed | no | Operational record removed. Actual availability unknown. |
| protected | no | New pair. 80 ms offered versus 100 required. Fictional fallback, retry, breaker and failure test. |

All seven expectations passed for each question. The new pair has two
locations, two target owners and two joint commits. Duplication does not
inflate the count. Fixture touch rows are authored examples, not Git
commits. Virtual fixture file names and positions refer to the scenarios
by key. The separate operational-record field tracks the contract entry,
while compatibility tracks explicit objective rows. A timer never supplies
a missing requirement. A weaker offer alone cannot prove a violation.
