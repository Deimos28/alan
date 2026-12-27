I reviewed the PR from `change.diff` and the checked-out tree. I didn't run anything, and I didn't read the cassette bodies line by line. Findings are ordered roughly by severity.

## Likely regressions

**1. The load generator always calls the agent, even when the agent isn't deployed.**
- `src/load-generator/locustfile.py:233-242` adds `ask_agent` as an unconditional `@task(3)` on `WebsiteUser`. That is about 3 of 32 total task weight, or roughly 9% of HTTP-user actions.
- The agent service only exists when the `compose.agent.yaml` overlay is used. The overlay supplies `AGENT_ENDPOINT` and `AGENT_PORT` (`compose.agent.yaml:143-150`).
- In the base `compose.yaml` stack, and in any other deployment of the same load-generator image, the code falls back to `http://agent:8010` (`locustfile.py:133-134`). Those requests fail with DNS or connection errors. They show up as Locust failures and as error spans from `RequestsInstrumentor`, which adds noise to the demo's error rates.
- Compare `browser_traffic_enabled` (`locustfile.py:258`), which gates optional traffic. This task should be gated the same way, for example on `AGENT_ENDPOINT` being set explicitly or on a new env flag.

**2. The load generator now drives the agent continuously, and with a real LLM that costs money.**
- This only matters when `USE_VCR` is false (`llm.py:19` defaults to true). The prompts are chosen to match the cassettes (`locustfile.py:125-132`), but nothing enforces that the agent is in VCR mode.
- With a live LLM, every simulated user hits the paid backend every 1–10 s. With `aiSlowResponse` at 10 s or `aiRunawayAgent` on (see 5), each call can take minutes.
- `self.client.post` in `locustfile.py:239` has no timeout, so one slow agent call blocks that simulated user.
- With `aiRunawayAgent` on, the call returns HTTP 500 by design (see 5). Locust records that as a failure. That may be intended, but it's worth documenting.

**3. Tool-result content is now ignored in VCR matching.**
- `patch_vcr.py:124-133` replaces every `role: tool` message's content with `"<tool-result>"`, and `_unwrap_tool_content` is deleted. The comment says this is because `get_recommendations` can be non-deterministic, but the change applies to all tools.
- Requests that differ only in tool output now score as identical. Examples are `get_cart`, `get_product` and `get_shipping_quote` with different arguments or results.
- That makes `body_similarity` less discriminating for every cassette, not just the new ones. The only remaining signal is message count and the other messages.
- The 0.85 threshold and the 0.4/0.6 weighting were presumably tuned against real tool content. A narrower fix would exclude only `get_recommendations`.
- Related: `best_match` playback (`patch_vcr.py:216-246`) now relies on small score differences. A normal run and a runaway run at the same turn depth have the same message count, and they differ only in the system prompt, which carries 40% of the weight via `full_ratio`.
  - If a normal-prompt entry is missing for some prompt, the runaway entry can silently match it. The replay then returns a tool call instead of a final answer.
  - I didn't verify that every prompt has both variants in both cassettes.

## Correctness and robustness

**4. Feature-flag evaluation blocks the event loop on every LLM call.**
- `get_int_feature_flag` is a synchronous OpenFeature call. `ChatLLM._agenerate` (`llm.py:48-51`) calls it inside the async path, and `run_agent` (`agents.py:87`) also calls it. With the flagd RPC provider this can block the loop on gRPC when the cache misses or flagd is down. It runs on every request and on every turn of the agent loop.
- Consider reading flags with `get_integer_value_async` or caching them. I did not check that the installed OpenFeature SDK exposes the async variant.
- `init_feature_flags()` (`run.py:27`) runs at import time. If flagd isn't up, behavior depends on the provider's init timeout. Compose has `depends_on: flagd: service_started` (`compose.agent.yaml:60`), but that only waits for the container to start, not for flagd to be ready.

**5. `aiRunawayAgent` can only end in a recursion error with the default settings.**
- `demo.flagd.json` sets the `on` variant to 20 and the prompt asks for "at least 20" `get_recommendations` calls. `GRAPH_RECURSION_LIMIT` defaults to 25 (`agents.py:44`). Each loop uses two graph steps, so the run ends in `GraphRecursionError`.
- `run_agent` turns that into HTTP 500 (`agents.py:107-108`). That matches the flag description, but the agent log will have errors.
- If an operator raises `GRAPH_RECURSION_LIMIT` to 50 or more, the flag silently stops producing a runaway. The loop would complete after about 20 calls and return a normal answer.
- The flag value is also an untrusted-style prompt injection: the integer is formatted straight into the system prompt (`agents.py:89-93`). That's fine for a demo flag, but it's worth a comment.
- The `f` prefixes on the first two string fragments (`agents.py:90-91`) have no placeholders in the first. This is cosmetic.

**6. `aiSlowResponse` sleeps before the VCR cassette.**
- In `llm.py:40-42` the sleep runs on every `_generate` call, and agent turns call it repeatedly. At 10 s per LLM call, one agent request with several tool turns takes a minute or more.
- The sync `_generate` branch uses `time.sleep`, which blocks the thread. That's only a concern if the sync path is ever used.
- The delay is added outside the OpenAI/httpx span, so the extra latency shows up in the LangChain span rather than the HTTP client span. That's a design choice, but the flag description says "slow LLM responses".

**7. The OpenAI instrumentation may duplicate telemetry.**
- `run.py:33-34` explicitly instruments OpenAI after `Traceloop.init(...)`, and `opentelemetry-instrumentation-openai==0.62.3` is added to `requirements.in`. `requirements.txt` already contained it transitively (around line 1836), so this PR just pins it directly.
- Traceloop typically auto-enables its installed instrumentations. The `is_instrumented_by_opentelemetry` guard prevents a double patch.
- The combination of LangChain and OpenAI instrumentors can still produce nested gen-AI spans and duplicate token metrics for the same call. Verify this against a trace, since both `opentelemetry-instrumentation-langchain` and the OpenAI one are present.

## Smaller points and hygiene

- **Cassette churn.** Both cassettes were rewritten, not appended to. The body lines are now unwrapped, and the first file's hunk goes from about 504 to 91 lines (`change.diff:68`). That makes the diff nearly unreviewable and hides which recordings are new.
  - Each cassette has about 29 recorded requests, and about 13–14 of them contain the runaway system prompt ("at least 20 times"). That fits one runaway chain cut off at the 25-step limit.
  - Please confirm that all the original normal-flow entries are still present and unchanged apart from formatting.
  - The README claim (`src/agent/README.md:216-218`) that the cassettes hold "real looping interactions" can't be verified from the diff.
- **Telemetry schema.** `gen_ai.input.messages` is added to the load-generator attribute group (`telemetry-schema/services/load_generator.yaml:19`) as a `ref`. The only definition in the repo is the reference itself, so it must come from an imported semconv registry. Check that `weaver` live-check passes.
  - The load generator emits it as a JSON string (`locustfile.py:236`). Semconv defines it as a structured value, so this may trigger a type violation.
- **Dependency lock.** The `requirements.txt` hunk adds many hashed transitive packages, including `cachebox`, `openfeature-*` and flagd-core. That looks like normal `pip-compile` output, but please confirm it was regenerated from `requirements.in` and not hand-edited.
- **Flag documentation.** `aiSlowResponse` and `aiRunawayAgent` appear only in `demo.flagd.json` and the changelog. The repo's other flags are handled in the same two places (for example `loadGeneratorFloodHomepage`), so this matches convention. Docs or the flag UI may still want an entry.
- **Compose overlay.** I found no dependency cycle in the new `depends_on` edges. The chain is `frontend-proxy → load-generator → agent → mcp → frontend`. It does make the load generator, and therefore the proxy, wait on the agent whenever the overlay is used.

## Summary

The most important problems are:
1. The unconditional `ask_agent` task, which creates failing traffic in non-agent deployments.
2. The blanket tool-result normalization, which weakens VCR matching globally.
3. The synchronous flag lookups on the async path.

The runaway flag also depends on the recursion limit staying below the flag value.