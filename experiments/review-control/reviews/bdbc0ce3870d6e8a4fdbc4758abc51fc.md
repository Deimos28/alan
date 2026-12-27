# Review: Agent, MCP and Chatbot services (PR #3455)

I read the non-generated code in `change.diff` and the other end of each interface in the repo tree. I skipped the lockfiles, READMEs and cassette bodies except for targeted checks. Nothing was executed, so these are static findings.

## High severity

**1. `frontend-proxy` will probably fail to start in the default deployment, with or without the agent stack.**
- `src/frontend-proxy/envoy.tmpl.yaml` (diff lines 8169–8182) adds a `chatbot` cluster with `address: ${CHATBOT_HOST}` and `port_value: ${CHATBOT_PORT}`.
- The route and cluster are in the shared template, so every deployment gets them.
- `src/frontend-proxy/Dockerfile:19` renders the template with a bare `envsubst`. Any variable missing from the container becomes an empty string.
- `CHATBOT_HOST` and `CHATBOT_PORT` are only passed to `frontend-proxy` in the new `compose.agent.yaml` (lines 125–128 of the new file). The base `compose.yaml` environment list (lines 324–350) does not include them.
- With plain `make start`, the rendered config has empty `address:` and `port_value:`. I'm fairly sure Envoy rejects an empty `SocketAddress.address`, though I didn't run it. If so, the whole demo's entry point breaks for people who never enable the agent.
- Any other deployment of the `frontend-proxy` image that doesn't set these variables would break the same way.
- **Fix:** add `CHATBOT_HOST` and `CHATBOT_PORT` to the base `compose.yaml` `frontend-proxy` environment. Alternatively, generate the chatbot route only when the agent overlay is used.

## Medium severity (broken interface contracts)

**2. `get_cart` never returns the user's cart.** `src/shared/tools.py:11652-11661` sends `params={"user_id": user_id}`. The handler at `src/frontend/pages/api/cart.ts:16-17` reads `sessionId` from the query and defaults it to `''`. So `getCart('')` runs and the user's items are never returned. The agent will then tell users their cart is empty after a successful `add_to_cart`, because that POST does use `userId` from the body (cart.ts:35). Use `sessionId` as the query key.

**3. The `checkout` docstring documents the wrong field name.**
- The docstring (tools.py:11705) says `{string user_id, string userCurrency, ...}`. The body is passed straight through `checkout.ts:17` to `CheckoutGateway.placeOrder`, and ts-proto encodes `message.userId` (`protos/demo.ts`).
- A model that follows the docstring and sends `user_id` has that field silently dropped, so the order goes out with an empty user ID.
- The error text the tool returns (tools.py:11719-11720) then blames an empty cart, which is misleading.
- The tool's own error path reads `userId` (line 11715), so the file contradicts itself.
- The docstring is also part of the request body recorded in both cassettes (`claude-opus-4-7_cassette.yaml` line 14 and following). Fixing it will invalidate cached responses unless the cassettes are re-recorded. See item 5.

**4. The tool descriptions are what the LLM sees, and they are fragile.**
- `checkout(checkout_person)`, `get_shipping_quote(items, currency_code, address)` and similar tools have untyped parameters. The generated schemas therefore carry no structure beyond the docstring text.
- Nothing validates the payload before it goes to `/api/checkout` or `/api/shipping`.

**5. The VCR cache is brittle, and the defaults are inconsistent.**
- `patch_vcr.py:6358` matches on request body only. The body includes the full tool schema text and the model name, so any docstring or tool edit (including fixing items 2 and 3) causes a cache miss.
- `record_mode="new_episodes"` (line 6354) means a miss tries a real call to `LLM_BASE_URL`. `.env` sets that to the placeholder `https://local-llm.com` with an empty `API_KEY`, which becomes `sk-dummy` (llm.py:6208-6211). The user gets an opaque 500.
- Each miss writes into `./src/agent/fixtures`, which `compose.agent.yaml:214` mounts read-write from the repo. A normal run can leave modified tracked files behind.
- MCP mode exposes different tool schemas, so it will never hit the recorded cassettes.
- `USE_VCR` defaults differ across three places. `llm.py:6198` defaults to `"True"`. `patch_vcr.py:6300` defaults to `"False"`, and only then applies the serializer patch. `src/agent/README.md:74` documents `False`. If the variable is unset, VCR is active without the patched `_to_serialized_response`. Compose always sets it, so this mainly affects local `python run.py` runs.

**6. MCP mode has a startup ordering problem and inconsistent flag parsing.**
- `agents.py:6116-6120` connects to MCP in the FastAPI lifespan. In `compose.agent.yaml`, `mcp` depends on `agent` (lines 265–267) and `agent` does not depend on `mcp`.
- With `MCP_ENABLED=True`, the agent starts first, fails to connect, and exits. It then relies on `restart: unless-stopped` to recover. Default is `False`, so it's latent.
- `MCP_ENABLED` is compared with `== "True"` (agents.py:6116, 6129), while `USE_VCR` and `LLM_TLS_VERIFY` use `.lower() == "true"`. `MCP_ENABLED=true` silently disables MCP.

## Lower severity

**7. Concurrency in `ChatLLM`.**
- `VCR.use_cassette(...)` is a synchronous context manager that globally patches httpx. `llm.py:6224-6228` holds it across an `await`.
- Overlapping requests, from the Gradio UI or concurrent users, interleave patch and unpatch. That can leave the patch active, or restore the wrong originals. I haven't confirmed this against vcrpy 7.0.0.
- `run_agent` builds a new `ChatLLM()` per request (agents.py:6149), and each one creates an `httpx.AsyncClient` (llm.py:6204) that is never closed. That leaks connection pools. Create one client or model at startup instead. This matters given the 500M memory limit in compose.

**8. Chat history shape.** The chatbot forwards Gradio's `history` verbatim (chat_interface.py:7991-7995), and the agent hands it to LangChain as message dicts (agents.py:6157-6158). Gradio 6.0.1 (pinned) may deliver `content` as a list of content blocks and may include extra keys such as `metadata` or `options`. I haven't confirmed that. If so, it works only because the LangChain and OpenAI path tolerates it. Please verify it with a multi-turn test.

**9. `chat_with_agent` can show tool output as the answer.** It returns `messages[-1]["content"]` (chat_interface.py:8005). Any non-assistant last message would be shown as the answer. It also assumes `content` is a string.

**10. Docker `COPY` and image details.**
- `COPY src/shared/tools.py src/agents` (agent Dockerfile) and `COPY src/shared/tools.py src/mcp_server` (mcp Dockerfile) have no trailing slash. They work only because the destination directory already exists. Use `.../` to be explicit.
- `src/mcp/requirements.in` pulls in langchain, traceloop and opentelemetry-instrumentation-langchain, which the MCP server code doesn't use. It also pins `langchain==1.0.3` while the agent pins `1.0.5`.
- The `mcp` lockfile has `# via fastmcp-slim` annotations (diff lines 8587 and 8931), but `fastmcp-slim` itself doesn't appear to be pinned. The lock may have been generated against a different resolver state. Re-run the compile.
- `src/agent/requirements.in` has `fastmcp>=2.13.1` unpinned, but both locks resolve to 2.13.3.

**11. Observability and telemetry.**
- The lock includes `posthog` (diff line 8591). The Traceloop SDK sends anonymous usage telemetry unless `TRACELOOP_TELEMETRY=false`. The compose file doesn't set that. For a vendor-neutral demo, consider disabling it.
- There is no server-side HTTP instrumentation on the MCP service. Agent→MCP traces will have client spans only.
- The new images aren't referenced in `.github/workflows/*` (a grep found no `agent`, `chatbot` or `mcp` there). If these are meant to ship with releases, CI doesn't build or publish them.

**12. Security posture.**
- `/chatbot/` is exposed through the public proxy with no authentication. An LLM can call `checkout` and `empty_cart` through it. `LLM_TLS_VERIFY=False` is also exposed as a switch. For a demo this is probably acceptable, but it deserves a note in the README.

**13. Noise.** `envoy.tmpl.yaml` reformats several unrelated routes (diff lines 8115–8145). The behavior looks identical, but it makes the diff harder to review and adds merge-conflict risk.

## Interfaces I checked and found consistent

- **`/api/data`, `/api/products`, `/api/products/{id}`, `/api/currency`, `/api/recommendations`:** parameter names match (`contextKeys`, `productIds`).
- **`POST /api/cart`:** body `{userId, item}` matches.
- **`DELETE /api/cart`:** body `{userId}` and the 204 response match, and `empty_cart` handles the 204.
- **`GET /api/shipping`:** `itemList`, `currencyCode` and `address` are JSON-parsed as the tool sends them.
- **Chatbot → agent:** `POST /prompt` with `{message, history}`, and the `response.messages[-1].content` shape match `agents.py`.
- **Agent → MCP:** the `/mcp` path matches FastMCP's default for `transport="http"`.
- **Ports and hosts:** `AGENT_*`, `MCP_*` and `CHATBOT_*` match between `.env`, compose and code.

## Suggested priorities

Fix item 1 before merge. Items 2 and 3 are one-line fixes, but they require re-recording the cassettes (item 5), so do them together. Items 6 and 7 are worth fixing or documenting before MCP mode is advertised.