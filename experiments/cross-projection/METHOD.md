# What was measured

## Evidence and scope

The whole-repository question covers every **recognized** directed business
pair in the pinned demo, including optional Compose profiles, load traffic
to agent and Kafka. It does not imply a census of network traffic.
Agents may choose local tools or MCP. A registered call site can be dormant.

* [services.py](services.py) matches reviewed component names to unique
  src/ roots after lowercasing and ignoring hyphens and an optional
  service suffix. For example shippingservice and shipping have one ID.
  Names were checked against Compose, .env, service documentation and
  client wiring. Language is a manually supplied primary implementation
  label with accounting Go/C# and recommendation Python/Java selected by
  source extensions. Kafka is labelled broker. The service record points
  to a Dockerfile or representative tree entry. Historical product-reviews
  and llm are included when present. No attempt to identify arbitrary
  renamed services. Shared tools have callers but no independent service.
* [owners.py](owners.py) supports one effective wildcard with one or more
  review teams at the GitHub CODEOWNERS locations in priority order.
  Other rule sets are unsupported. No team inference from commits. On the
  [current tree](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/.github/CODEOWNERS#L5)
  and all five PR bases and heads the rule is the same. It assigns review,
  not on-call duties. Newly created services acquire rows, even with no
  change in the wildcard itself.
* [history.py](history.py) reads all reachable non-merges, over the previous
  calendar year ending at the UTC committer instant, start exclusive.
  Author emails are stripped, lowercased and hashed, with no alias merging.
  Missing emails and matches for [bot], dependabot, renovate and
  github-actions are omitted. Bots can escape this rule and humans can
  be split across identities. Only paths under a retained root in that
  snapshot count. No rename following. Deleted files under that root
  still count. Changes to src/shared are not charged to individual services.
  Extensions are go, py, rb, ts, tsx, js, rs, java, cs, php, cc, cpp, h
  and kt. Skip tests, test, __tests__, gen, generated, proto, protos,
  vendor and node_modules directories, plus _pb2, .pb., .gen., _test.,
  .test. and .spec. markers. Other generated files and tests can slip
  through. Retain one to four distinct touched services. Squashes count
  once. Small automated migrations remain. Shared commits count once
  regardless of how many files changed. Activity measures shared editing
  history and cannot establish knowledge.
* [calls.py](calls.py) requires a source invocation pattern on a known
  caller path. See its method map. Match TS gateway RPC clients, Go
  client/context calls, Python catalog stubs and Java listProducts.
  HTTP recognizers cover named Go, TS and Rust routes, Python prompt,
  shared HTTPX tool verbs, MCP connection and OpenAI calls with the
  demo mock configuration. The ten shared tool requests are attributed
  to each image copying tools.py. The Dockerfile check alone cannot prove
  registration. The two registrations were checked manually. The mock
  branch retains its dependency even when the ordinary LLM URL is ambiguous.
  No general parsing of dynamic URLs or dependency injection. Generated
  definitions, server handlers and address declarations alone do not add
  edges. Known generated and test patterns are excluded in calls.py.
  Checkout sends to Kafka, accounting and fraud detection subscribe to
  or consume from Kafka. The operation is the default orders topic.
  A resubscription or load-simulation send is another site on the same pair.
  A broker dependency points from client to broker regardless of message
  flow. There is no inferred checkout RPC to either consumer.
* [evidence.py](evidence.py) matches named RPC signatures in
  [pb/demo.proto](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/pb/demo.proto)
  only on observed gRPC operations. The file declares ten services,
  including definitions that are insufficient to establish the HTTP wire
  contract. [anchors.tsv](anchors.tsv) is a manual list of case-sensitive
  literals, labels and interpretations. Each match records the first
  matching line in that snapshot. Check the surrounding code. Service
  pairs are required except for specifically checked pre-existing
  shipping and agent endpoint evidence. HTTP fields, handlers, payload
  decoders, tool descriptions and tests can supply partial evidence.
  No OpenAPI parser, exhaustive type comparison, default SDK policy lookup
  or automatic discovery of guarantees. A handler's error branch describes
  implementation behaviour. Documentation and tests can state expectations.
  Neither alone establishes an operational guarantee. An injected delay,
  startup probe or successful stub with a deadline is distinct from a
  caller test under provider failure.
* [synthetic.py](synthetic.py) loads only the declared controls, generating
  B review overrides and objective bounds, plus two wholly fictional C
  snapshots. [Control details](CONTROLS.md). It is outside measured real
  extraction. No genuine objective rows were justified. The real search
  is manual, including service READMEs, handlers, configs and tests.
  The following checks at the tip give ten services and no matching
  objective terms in these documents. This is a bounded search, not
  proof of absence. No latency observations were collected.

```sh
rev=$(cat tip.txt)
git -C "$DEMO" grep -n '^service ' "$rev" -- pb/demo.proto
git -C "$DEMO" grep -inE '\bSLOs?\b|service.level.objective|latency (budget|objective)|p(95|99)\b' "$rev" -- '*.md' '*.proto' '*compose*y*ml' || test "$?" = 1
```

## Current diagram check

[Official Mermaid diagram, lines 41–96](https://github.com/open-telemetry/opentelemetry.io/blob/28fe08f7691c74ba6d36ff0c8046a19ee84596f6/content/en/docs/demo/architecture.md#L41-L96),
blob 0cd96d080a6a46b9661063fede07680047e1254d. The [line-numbered
arrows](architecture.csv) were transcribed from this separately versioned
source for validation only. The optional dotted links are included.
[Comparison](results/diagram.csv) normalizes queue TCP arrows to client
publish/consume dependencies. This last mapping is an interpretation
of the arrows checked against the three clients.

22 typed edges agree, zero in-scope diagram edges lack a source match,
one is source only. The [Locust task](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/load-generator/locustfile.py#L227-L235)
posts directly to agent and the [optional layer](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/compose.agent.yaml#L145-L152)
wires it. The diagram shows load traffic to the proxy and flagd. It omits
this direct route. Of 44 diagram arrows, 22 fall outside the service set,
including storage, frontend proxy routes, clients and feature flags.
For instance [cart to Valkey](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/compose.yaml#L96-L101)
is configured but omitted. These are unsupported, not absent.
[Agent mode selection](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/agent/src/agents/agents.py#L62-L79)
explains why both possible agent links need not operate together.
No contradicted in-scope pair surfaced here. The documentation helped
choose identities and is not an independent ground truth. These counts
measure agreement only. Historical misses are in [the audit](VERIFICATION.md).

## PR sampling and time

[Screen](screen.py) · [counts](results/screen.txt) · [hits](results/screen.csv)
· [dispositions](selection.csv) · [exact revisions](results/revisions.csv)

From 2,712 first-parent commits, 2,708 had recognizable PR-number
patterns, 2,698 distinct numbers. These are commit-title proxies, not
2,698 independently confirmed merges. In descending integration order,
screen patches to Compose, service Dockerfiles and Cargo manifests for
added endpoint wiring, new Dockerfiles or added reqwest. The exact
recognizers were written during inspection. This is a purposive screen,
not a preregistered random sample. It stops at #370 after 2,520 numbered
commits. Inspect 44 hits, retain the first five with a new supported pair.
The other 39 cover already wired services, renames, packaging, generation,
tests and excluded infrastructure. Source-only changes without such
wiring, and interactions with services outside the inventory, can be missed.
This discovery pass uses deployment changes independently of the call
regexes. Confirmation still requires reading the implementation.
The PR bodies and discussions were reserved for independent verification.

The revision CSV retains the original labels. **fork** is the merge base
of the original PR head and integration parent and agrees with GitHub's PR
base SHA. **base** is the integration parent. The initial reports used
the latter. The revised primary reports use fork → head. For #3934 and
#3455 these differ. Both comparisons, and parent → integrated, agree
on all new pairs. The [extra parent results](results/integration-parent.json)
are a sensitivity check only. No integrated or tip facts supply earlier
history, ownership or contract claims. Existing services with no eligible
activity yield unknown overlap. A service missing at base makes prior
experience with that pair inapplicable. Declarations can predate execution.

## What was shared

Q1 and Q2 both read calls, review teams, history, contracts and objectives.
Service mapping feeds all of them. Q1 joins one row per directed pair
to separately reduced activity and documentation, preventing multiplication
by sites or owners. Only it uses Jaccard, minimum support and the combined
screen. All three evidence categories must be represented to clear the
documentation screen. This generous partial-evidence definition can
overstate coverage. No row means the extraction found a gap, not that
there is no agreement. A known false condition rules out the conjunction
even when another condition is unknown.

Only Q2 needs timeouts and protections. It compares sorted sets of methods,
transports, teams and evidence, comparing positions last. Head pairs only.
It flags a transport change before an operation addition. Changes to
evidence labels or trigger coverage can resemble contract changes.
Location-only means unchanged extracted semantics. It cannot certify
identical execution. Pair-level summaries lose operation-specific detail.
One bound per role and pair, with equal scope, metric, unit, percentile
and period, is the supported case. A provider ceiling within a requirement
says nothing about actual performance or the composition of percentiles.

SQL handled reduction, joins, NULLs and set differences. Python handled
Git, source matching, fixtures, cross-checks and Markdown. The repeated
SQL grouping is small compared with the manual work needed to reconcile
identities, shared sources, optional routes and historical contracts.
A single store avoided extracting these twice. It did not automate their
interpretation or establish whether the next question will fit unchanged.
