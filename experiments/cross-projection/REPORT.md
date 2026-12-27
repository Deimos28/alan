# Can one set of facts answer both questions?

**Yes for finding and inspecting dependencies, only partly for judging risk.** The same DuckDB facts supported a repository screen and five historical reviews, but the demo established neither independent operational responsibility nor comparable latency objectives.

## What the repository says

[All 23 pairs with evidence](results/A-pairs.md) · [Complete PR example](results/370.md)

At [312df1f](https://github.com/open-telemetry/opentelemetry-demo/tree/312df1f4dd3e8e32800bf1be195d85057e0daf20),
49 call-site attributions across 18 components yield 23 directed pairs.
The [architecture comparison](results/diagram.csv) matches 22. Load generator
→ agent is source only. Another 22 diagram links are outside extraction
scope. These are possible calls, with no runtime observations.

| Current pair | Shared authors / union | Joint commits | Evidence |
|---|---:|---:|---|
| Recommendation → catalog | 2/17 | 2 | [2 s default deadline](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/recommendation/src/main/java/oteldemo/recommendation/RecommendationService.java#L61) and [stall test](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/recommendation/src/test/java/oteldemo/recommendation/RecommendationServiceTests.java#L118-L125) |
| Checkout → email | 3/17 | 2 | [1 s timer](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L63) and [warn then continue](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L326-L337) |
| Frontend → checkout | 7/23 | 0 | [Payment error string](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/pages/api/checkout.ts#L14-L16) |

**Q1 returned zero.** All 23 pairs share [one formal review team](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/.github/CODEOWNERS#L5).
None remained undecided on this definition. Operational ownership is unknown
for all 23. In twelve months, 11 pairs had little overlap, four lacked
support, six had at least two joint commits and three lacked activity for
that comparison. All 23 lacked some contract evidence under the [fixed rules](question1.sql).

With **[fictional teams and objectives](CONTROLS.md)**, one of 15 cross-team
pairs passed and three were unresolved. Both recommendation/catalog
commits renamed telemetry attributes. The screen cannot distinguish those
edits from coordinated changes to a service contract.

## What changed in five PRs?

[44 screened candidates](results/screen.csv) yielded 12 new directed
dependencies. Ten involved a service missing at base. Only two allowed
a prior contributor comparison.

| PR | New pairs | What to inspect |
|---|---:|---|
| [3934](results/3934.md) | 1 | Load generator calls agent. One shared identity. Injected delay is possible. |
| [3455](results/3455.md) | 4 | Agent and MCP share a tool that sends `user_id`. Cart reads `sessionId`. |
| [2663](results/2663.md) | 3 | Reviews can call the catalog conditionally. The mock LLM has a 429 scenario. |
| [457](results/457.md) | 3 | Two consumers and a publisher. Checkout waits for producer success before returning. |
| [370](results/370.md) | 1 | Shipping starts calling quote. Zero shared identities, with just one eligible provider commit. |

**The strongest example was already drawn in the base diagram.** In
[#370](results/370.md), local calculation became an HTTP request.
[Shipping's test](https://github.com/open-telemetry/opentelemetry-demo/blob/f323d911be59d4310cda4ac726ce01a34623d5d8/src/shippingservice/src/shipping_service.rs#L170-L173)
expects 8.99 per item. [Quote](https://github.com/open-telemetry/opentelemetry-demo/blob/f323d911be59d4310cda4ac726ce01a34623d5d8/src/quoteservice/app/routes.php#L21-L22)
computes 8.90. Which price should the caller expect, and how long can it
wait? No test was executed.

## What the common representation bought

A [fresh-context review](VERIFICATION.md) supported all 12 initial
dependency identifications but found missing behavioural evidence in **9/12**.
The price and cart discrepancies came from review. Revised reports include
source corrections. Discussion-only findings stay in the audit.

[Measured extraction](results/timing.csv) took 317 Python lines plus manual
anchors. Calls and evidence took 7.32 and 3.60 seconds across 18 snapshots.
Services, ownership and history took another 2.94 seconds, with history
needed at eight cutoffs. Human review time was not measured.

The [two queries](METHOD.md) reused pair identity, teams, activity and
contract evidence. SQL could count and compare those facts without
duplicating commits. Recognizing shared clients, interpreting failures and
checking old configurations still required manual work. Whether another
question fits the [frozen representation](README.md) remains unproven.
