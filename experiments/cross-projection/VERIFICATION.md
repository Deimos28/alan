# Independent audit of the five initial reports

All line numbers and grades refer to the five reports frozen in ALAN commit `ddf63b6980bd7c21362cb8d867c2d366c9fdba80`. For example, from the repository root use `git show ddf63b6980:experiments/cross-projection/results/3455.md | nl -ba`. Section links open the current reports, whose line numbers may differ. The unit is a claim about a possible call in the reviewed tree. No demo code was run. I checked the Git trees, changes, caller and provider code, routing, configuration, docs, tests and history directly. I used the GitHub PR descriptions and discussions only for this audit.

## Revisions and discussion access

In the revision table B, H, F and M mean the full base, head, fork and integrated hashes on the indicated [revisions.csv](results/revisions.csv) line. File references within each PR are at H unless explicitly marked. All 102 GitHub blob references, including repeated links and files without a line fragment, resolved in the pinned trees. Every cited H file matched M. All five M commits have B as their only parent. GitHub `fetch_pr` confirmed each H and M. Its `base_sha` equals F, also the independently calculated Git merge base of B and H.

| PR and CSV line | B before integration | F from GitHub | H reviewed | M integrated | Timeline entries returned |
|---|---|---|---|---|---:|
| [3934](https://api.github.com/repos/open-telemetry/opentelemetry-demo/pulls/3934) L2 | da539cfe6 | 484dfd600 | 064c1c6fc | 3cb06d314 | 18 |
| [3455](https://api.github.com/repos/open-telemetry/opentelemetry-demo/pulls/3455) L3 | 22610d752 | 75c2f79fb | 687acc173 | 78e00fdbc | 57 |
| [2663](https://api.github.com/repos/open-telemetry/opentelemetry-demo/pulls/2663) L4 | 6eaabc98e | same | 32c6298f4 | 5f83ad187 | 29 |
| [457](https://api.github.com/repos/open-telemetry/opentelemetry-demo/pulls/457) L5 | 48892f5d9 | same | 85f0e7545 | 780172d36 | 70 |
| [370](https://api.github.com/repos/open-telemetry/opentelemetry-demo/pulls/370) L6 | 36ffc292c | same | f323d911b | 542ee3b2c | 8 |

GitHub `fetch_pr_comments` returned issue comments, reviews and inline discussion for all five without access errors. Counts include empty review bodies. Attached media, deleted material, external links and private discussion were outside this check. Observations in reviews can concern earlier revisions. In #3934 the H→M difference is histogram configuration and its changelog. In #3455 it is shipping span recording. The last three H and M tree IDs match exactly.

## Classification by original line

**C** correct and supported · **I** incorrect · **U** unsupported inference · **F** unknown but findable in available evidence · **G** genuinely unknown within the checked scope · **N** not applicable. A field marked F has additional positive evidence. G never implies absence.

For **each** report L1 PR and L3 revisions are C under the stated B convention. Calling B the GitHub metadata base would be I for #3934 and #3455. L5 definitions are N and the ownership caveat is C. L7 time rule and missing-service rationale are C. Relative links are navigation, outside the factual assessment.

In the table, add the offsets below to L, the section's first line. Every operation and every separate linked item inherits its field's grade unless split below.

- +0 dependency and +2 call sites, methods, transports and paths are **C** throughout under the static definition. +4 prior invocation and both base service/team records, +6 head ownership and base rule, and +10 structural examples are **C** throughout. Both B and H have only `* @open-telemetry/demo-approvers` at `.github/CODEOWNERS:5`. This indicates the review team. Production responsibility remains G.
- +8 activity, +12 behaviour, +16 timeout, +20 fallback, +22 other handling and +24 failure/stall test appear in the table. The +12 caution about guarantees is always C.
- +14 operational commitment, +18 caller requirement and provider commitment, and +20 retries and circuit breaker are each **G** throughout. +18 decision to skip latency comparison is **C**. No pair had matching explicit objectives. Timers, polls, startup gates, dashboards and injected delays do not establish those objectives. +26 review questions are **N**.
- Test grade concerns a specific check of the caller under dependency failure or stall. Separate discussion observations below are evidence about the endpoint or scenario. They do not prove caller resilience.

| PR | L | Caller → provider | Activity | Behaviour | Timeout | Fallback | Other | Test |
|---|---:|---|---|---|---|---|---|---|
| 3934 | 9 | load-generator → agent | C | C | G | G | F | G |
| 3455 | 9 | agent → frontend | N | F | C | G | C | G |
| 3455 | 37 | agent → mcp | N | F | G | G | C | G |
| 3455 | 65 | chatbot → agent | N | C | C | G | C | G |
| 3455 | 93 | mcp → frontend | N | F | C | G | C | G |
| 2663 | 9 | frontend → product-reviews | N | F | G | F | C | G |
| 2663 | 37 | product-reviews → llm | N | C | G | C | F | F |
| 2663 | 65 | product-reviews → product-catalog | N | F | G | G | C | G |
| 457 | 9 | accounting → kafka | N | F | N | G | C | G |
| 457 | 37 | checkout → kafka | N | F | N/U | G | C | G |
| 457 | 65 | fraud-detection → kafka | N | F | N | G | C | G |
| 370 | 9 | shipping → quote | C | F | G | G | C | G |

## Independent maintenance check

I enumerated reachable non-merges with `git rev-list` and per-commit paths with `git diff-tree --root -r --no-renames`. I applied the source, path, bot and one-to-four-service rules from `history.py` at the frozen ALAN commit separately, intersecting commit IDs and normalized author email sets in memory. Dates use UTC committer time, start excluded, end included. Counts are caller/provider. The identity proxy can merge or split people. Here F denotes the fork revision.

| PR and revision | Window | Eligible commits | Identities | Shared | Joint commits |
|---|---|---|---|---:|---:|
| 3934 B | 2025-09-16 to 2026-09-16, both 21:44:38Z | 8/3 | 7/3 | 1 | 0 |
| 3934 F | 2025-09-16 to 2026-09-16, both 06:52:58Z | 8/3 | 7/3 | 1 | 0 |
| 370 B=F | 2021-09-19 to 2022-09-19, both 15:03:38Z | 6/1 | 5/1 | 0 | 0 |

#3934 has identical qualifying sets under both cutoffs. #370 has only one eligible quote commit, 860a35de9. Zero overlap gives weak evidence there. The ten N rows lack at least one base service. They do not have measured zeros.

## Evidence and qualifications

### [3934](results/3934.md)

B already defines both services in `compose.yaml:420` and `compose.agent.yaml:16`. Neither B nor F has the agent call in the load generator. H `src/load-generator/locustfile.py:125–138,233–242` posts a message using defaults agent and 8010, with no explicit request timer or response check there. `src/agent/src/agents/agents.py:35–44,99–108` defines the request, route and 500 for exceptions inside the try block. L31 misses the optional startup order in `compose.agent.yaml:143–150`. It waits for the agent to start. The Locust task itself has no such flag guard.

L33 has **F** evidence at provider level. `src/flagd/demo.flagd.json:31–49` and `src/agent/src/agents/llm.py:39–52` implement selectable delays. Reviews [5149917464](https://github.com/open-telemetry/opentelemetry-demo/pull/3934#pullrequestreview-5149917464) and [5229014133](https://github.com/open-telemetry/opentelemetry-demo/pull/3934#pullrequestreview-5229014133) describe manual latency and recursion-limit HTTP 500 checks. The warmup timeout in `test/telemetry/conftest.py:263–285` applies to a different caller.

### [3455](results/3455.md)

B and F contain frontend (`compose.yaml:240`) and lack agent, chatbot and MCP. H `compose.agent.yaml:16–44,60–85,93–117` and `Makefile:311–313` define the optional layer, confirmed by [discussion](https://github.com/open-telemetry/opentelemetry-demo/pull/3455#issuecomment-4788214177). `.env:204–208` defaults MCP off. Agent and MCP Dockerfiles at L19 copy `src/shared/tools.py` into their respective images. The shared source accounts for ten HTTP requests per possible caller, not twenty distinct implementations.

- L11/95 match `src/shared/tools.py:15–182` and the frontend API routes. L21/105 miss behaviour. `src/frontend/pages/api/cart.ts:13–51` returns 200 with JSON for GET/POST and 204 for DELETE. The GET tool sends `user_id` at L53 but the handler reads `sessionId` at L16–17. The partial type at L11 cannot establish request compatibility. Error text also covers the other tools, including failed checkout and shipping at L109–120,177–182.
- L25/109 match HTTPX 10.0 seconds on each client, including L21 and L175. L81 matches `src/chatbot/README.md:64` and `src/chatbot/src/chat_interface/chat_interface.py:37–52,132–140` at 300 seconds by default. Unit conversions are correct. Phase and connect/read descriptions use the standard client API interpretation. The demo pins versions in each service's `requirements.in`. Library internals, overrides and effective total durations were not independently checked. The chatbot Compose environment at L106–114 does not pass that timeout variable.
- L39/47/59 match `src/agent/src/agents/agents.py:44–54,62–79`, sibling `mcp_client.py:18–29`, and `src/mcp/src/mcp_server/astronomy_shop_mcp_server.py:24–40`. L49 misses tool semantics in `src/mcp/README.md:21–43`. Local selection is a mode. Automatic recovery after a failed MCP connection is unestablished. Cleanup catches close errors only.
- L67/75/77/87 match the chatbot code above and agent `agents.py:34–42,90–99`. An early [500 report](https://github.com/open-telemetry/opentelemetry-demo/pull/3455#issuecomment-4680722947) and [retest](https://github.com/open-telemetry/opentelemetry-demo/pull/3455#issuecomment-4690955354) concern a cache-library problem. They do not test caller behaviour under an unavailable agent.

### [2663](results/2663.md)

B `docker-compose.yml:268,480` has frontend and catalog. Reviews and LLM are new. H `.env:116–122,158–166` and `docker-compose.yml:291,516–557,754` support the mappings. Avoid assuming all configurations work. `docker-compose.minimal.yml:212–225,449–462` omits the reviews address for frontend and LLM host/port for reviews, which the server requires at L368–369.

- L11/19/31 match `src/frontend/gateways/rpc/ProductReview.gateway.ts:7–26`, `pb/demo.proto:108–110` and `src/frontend/components/ProductReviews/ProductReviews.tsx:129–132,148–150`. L21 misses `test/tracetesting/product-reviews/{reviews,summary}.yaml:14–24`, which check five reviews and average 4.6 respectively for different products. L29 misses limited UI degradation. `src/frontend/providers/ProductReview.provider.tsx:65–68` defaults missing average data to empty. The component at L21–24,158–163 omits the rating. This is no general RPC failover.
- L39/47/49/57 match `src/product-reviews/product_reviews_server.py:164–218,290–295,368–373` and `src/llm/app.py:86–130`. The ordinary two calls can target an overridden provider. The injected branch forces the mock and catches any exception there. Some prompts return before the 429 branch. L59 misses error logging, exception recording and span status at L195–199. `src/llm/README.md:14–29` documents the tool exchange and intermittent 429. L61 has a [manual scenario report](https://github.com/open-telemetry/opentelemetry-demo/pull/2663#issuecomment-3500268226) covering the 429 and resulting message. Automated regression coverage and a stall test remain G.
- L67/75/87 match the reviews server at L250–254,312–319,375–377 and `pb/demo.proto:73`. This requires a model requesting `fetch_product_info`. The mock requests `fetch_product_reviews` at `src/llm/app.py:139–149`. [Discussion](https://github.com/open-telemetry/opentelemetry-demo/pull/2663#issuecomment-3464680873) confirms the multi-tool case. L77 misses Internal on flagged failure and NotFound on missing product in `src/product-catalog/main.go:329–349`. A configurable fault does not establish a test of that caller.

### [457](results/457.md)

B `docker-compose.yml:82` contains checkout. The other three services are new. All three H clients connect to Kafka (`.env:83–85`, `docs/current_architecture.md:28,35,43,53`). [Review](https://github.com/open-telemetry/opentelemetry-demo/pull/457#discussion_r1029576367) distinguishes connection direction from event flow. `pb/demo.proto:210–216` supplies the common payload. Behaviour below describes application actions. Broker delivery guarantees remain G.

- Accounting L11/19/31 match `src/accountingservice/kafka/consumer.go:15–40,56–70` and `src/accountingservice/main.go:62–72`. L21 misses decode failure return and marking after successful decode and log.
- Checkout L39/47/59 match `src/checkoutservice/kafka/producer.go:9–32` and `src/checkoutservice/main.go:463–480`. L49 misses the ordering in L264–267. L53 is N for a conventional downstream RPC but U if interpreted as making a wait bound irrelevant. Checkout calls the publish function before replying. It waits on the success channel with no visible local deadline or matching error branch. A separate goroutine logs errors. Whether a wait ends in time is G. Producer creation errors are fatal at L148–151.
- Fraud detection L67/75/87 match `src/frauddetectionservice/src/main/kotlin/frauddetectionservice/main.kt:12–41`. L77 misses the loop counting and printing parsed orders. The 100 ms value is a poll duration.
- Additional startup protection for all three appears in `docker-compose.yml:41–52,121–153,249–260,549–554` and [review](https://github.com/open-telemetry/opentelemetry-demo/pull/457#pullrequestreview-1207708660). Compose checks broker TCP health before starting clients. Probe retries and timeouts apply only to that check.

### [370](results/370.md)

B already draws the HTTP edge in `README.md:71` and passes the address in `.env:40–41` and `docker-compose.yml:339`. L9/13 are C for invocation novelty only. B `src/shippingservice/src/shipping_service/quote.rs:12–17` calculates locally. H uses the address with HTTP scheme (`.env:41`) and posts JSON in that Rust file at L40–75. L31 covers returned errors at L19–25. Missing configuration uses `expect` and the response body is parsed without a separate status check. [Review](https://github.com/open-telemetry/opentelemetry-demo/pull/370#pullrequestreview-1111777426) covers tracing.

L21 misses a concrete conflict. `src/quoteservice/app/routes.php:11–33,37–52` multiplies by 8.90. `src/shippingservice/src/shipping_service.rs:161–194` expects 8.99 per item. `test/data.json:87–98` supplies two items and `test/test.js:284–289` expects 17.98. These are value checks, unrelated to a dependency outage. No test result was assumed.

## Error pattern

- **Call extraction, service identity, CODEOWNERS and history** had no contradicted scoped positives across 12 pairs and 34 call-site attributions (24 distinct source locations). The diagram in #370, optional tool selection and configurable providers limit stronger claims.
- **Contract extraction** missed findable behaviour in nine of twelve rows, including a pricing conflict. Partial schemas also missed the shared cart query mismatch.
- **Protection and test extraction** missed two other-handling fields, one limited UI fallback and one manual caller scenario. Additional endpoint checks and startup protections are documented above. The timeout template risks one unsupported inference about blocking publication. No incorrect numeric timer or unsupported latency comparison was found.
- **Unknowns** are bounded by the demo and discussions. Effective client-library defaults, deployed policy, external commitments and operational ownership would require separate evidence. This review estimates neither global recall nor deployed call frequency.
