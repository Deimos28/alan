# Frozen selection

The sampling frame is the first-parent history of [the demo](https://github.com/open-telemetry/opentelemetry-demo) at 312df1f4dd3e8e32800bf1be195d85057e0daf20. The five specified PRs were fixed in advance. For controls I screened merged changes before #4331 (exclusive), using the first parent of fc7f2a68dcf925178773243aefe9904ab711c178 as the log tip. No reviewer was run during selection.

I used `git log --first-parent --format='@@%h %s' --numstat`, keeping squash titles containing `(#<digits>)`, 5–90 files, more than 450 and fewer than 21,000 added plus deleted text lines and at least one src/ path. I excluded titles matching `deps|bump|update|release|upgrade|renovate|docs|dependabot|chore|helm|k8s` case insensitively. This is purposive matching. I chose small, medium and large implementation changes close in size to #370, #3934 and #3455 respectively, favouring existing integrations that changed shape or disappeared. I inspected the diffs for introduced service pairs. No defect ranking or review outcomes entered the choice.

| PR | Files | + and − lines | src roots | Change |
|---|---:|---:|---:|---|
| 3455 | 31 | 11,516 | 5 | Agent, MCP and chatbot |
| 370 | 6 | 652 | 1 | Shipping quotes |
| 3934 | 15 | 2,497 | 3 | AI incident scenarios |
| 2663 | 74 | 16,157 | 13 | Product reviews |
| 457 | 33 | 1,703 | 4 | Messaging |
| **943** | 7 | 719 | 1 | Cart cleanup |
| **2214** | 22 | 2,921 | 3 | Transport migration |
| **3568** | 35 | 15,198 | 7 | Remove product reviews |

Roots are distinct first directories under src/ touched by the diff, a proxy that includes shared code, generated bindings and configuration. The controls do not match every PR. Lockfiles in #2214 and generated code in #3568 inflate size. Novel services and maintenance work differ in complexity.

## Why controls qualify

A dependency means a directed pair of application services. A protocol change on the same pair does not qualify as a new pair.

* [943](https://github.com/open-telemetry/opentelemetry-demo/pull/943/files) edits only cart. Program.cs already constructs RedisCartStore and registers FeatureFlagHelper at base. The store, handler and tests change internally.
* [2214](https://github.com/open-telemetry/opentelemetry-demo/pull/2214/files) migrates existing checkout → shipping and frontend → shipping calls from gRPC to HTTP. Compare src/checkout/main.go and the old rpc and new http Shipping.gateway.ts. Shipping still uses QUOTE_ADDR in src/shipping/src/shipping_service/quote.rs. The local health check creates no service pair.
* [3568](https://github.com/open-telemetry/opentelemetry-demo/pull/3568/files) removes frontend ProductReview.gateway.ts, its API routes and review UI. Changes elsewhere include schema deletions, regenerated bindings, flags and telemetry checks. I found no new application caller/provider pair.

These are scoped source judgements, not guarantees of defect-free code.

## Revision checks

[revisions.json](revisions.json) records GitHub fetch_pr metadata and get_pr_diff comparisons for all eight. Each historical GitHub base equals the merge base of the integrated commit's first parent and original pull head. #3455 and #3934 have a later pre-integration parent than their GitHub base. The original reports use that parent for their historical scan. Keep the reports verbatim and use the actual merge base for the diff.

I compared the complete GitHub unified diff text with Git's default three lines of context and ten-digit object prefixes. Four matched exactly. For #943, #2663, #3568 and #3934 equality required stripping only function descriptions after the second @@ on hunk headers. Hunk ranges, changed lines and context all matched. The packets use the local diff with full object IDs and binary patches to include the Gradle wrapper in #457, which GitHub displays as a binary marker. No code was executed.
