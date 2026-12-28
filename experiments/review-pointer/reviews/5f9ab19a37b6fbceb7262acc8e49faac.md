I found one regression that affects every deployment, and one that crashes the proxy for anyone not using the agent overlay. I could not run anything. All findings come from reading the files.

## High severity

**1. `.env` redefines the mock-LLM variables, which breaks `product-reviews` for everyone.**
- `.env:165-166` sets `LLM_BASE_URL=http://${LLM_HOST}:${LLM_PORT}/v1` and `LLM_MODEL=astronomy-llm`. `.env:212` and `.env:214` set the same keys again to `https://local-llm.com` and `azure/gpt-5.5`.
- Compose uses the last definition, and `compose.yaml:566-568` passes these variables straight into `product-reviews`. That service is part of the base stack, with no agent overlay needed.
- `product-reviews` now calls a placeholder host with an Azure model name and the key `dummy` (`.env:167`). It no longer uses the bundled `llm` service, which it still waits on (`compose.yaml:583`).
- The agent needs different values. Give it its own variable names, for example `AGENT_LLM_BASE_URL`, and map them in `compose.agent.yaml:39-40`. Alternatively, move the agent values out of `.env`.
- The duplicate `API_KEY=` at `.env:215` is only needed by the agent overlay.

**2. The Envoy template now needs `CHATBOT_HOST` and `CHATBOT_PORT` in every deployment, but only the agent overlay sets them.**
- `envoy.tmpl.yaml:307-320` adds a `chatbot` cluster with `${CHATBOT_HOST}` and `${CHATBOT_PORT}`. The Dockerfile entrypoint renders the template with `envsubst` (`src/frontend-proxy/Dockerfile:19`).
- The base `frontend-proxy` service (`compose.yaml:324-350`) does not pass either variable. Only `compose.agent.yaml:125-128` does.
- Without the overlay, `envsubst` produces an empty `address:` and an empty `port_value:`. Envoy rejects that config and the proxy fails to start. Since the proxy is the entry point, the whole demo goes down.
- Either pass defaults in `compose.yaml`, or make the chatbot cluster and route conditional.

**3. `get_cart` sends the wrong query parameter.**
- `src/shared/tools.py:53` sends `params={"user_id": user_id}`. `src/frontend/pages/api/cart.ts:16` reads `sessionId`, defaulting to `''`.
- The tool therefore always fetches the cart for the empty session ID, not the requested user's cart. The model gets wrong data and no error.
- It should send `sessionId`. Consider also sending `currencyCode`.

## Medium severity

**4. The `checkout` contract is inconsistent.**
- The docstring at `tools.py:101` tells the model to send `user_id`. The fallback error path reads `checkout_person.get("userId")` (`tools.py:111`), and the other cart tools use `userId`.
- `checkout.ts:17` forwards the body unchanged as a `PlaceOrderRequest`. The model can follow the docstring and send `user_id`, and the order then goes out without a user ID.
- The `checkout_person`, `items`, `address` and `currency_code` parameters have no type annotations (`tools.py:99`, `148`). Both LangChain and FastMCP therefore generate a loose `Any` schema, and the model gets no structure to follow.

**5. With MCP enabled, the startup order is backwards and the agent never reconnects.**
- `compose.agent.yaml:81-83` makes `mcp` depend on `agent`. The agent connects to MCP inside its lifespan (`agents.py:50-54`), and that connection fails if `mcp` isn't up yet. A failed startup then relies on `restart: unless-stopped`.
- The agent should depend on `mcp` when `MCP_ENABLED=True`.
- The session is created once (`mcp_client.py:19-23`). If the `mcp` container restarts, every tool call fails until the agent is restarted.
- `agents.py:50` and `63` compare with `== "True"`, unlike the `.lower()` parsing used elsewhere (`llm.py:16`, `patch_vcr.py:31`). `MCP_ENABLED=true` silently disables MCP.

**6. VCR patches HTTP clients globally and records unrelated traffic.**
- `ChatLLM._agenerate` wraps the call in `VCR.use_cassette` (`llm.py:42-46`). vcrpy patches `httpx` for the whole process while the context is open, so a concurrent `/prompt` request's tool calls through `httpx` can be captured or replayed by another request's cassette.
- The committed cassettes show this. They contain Traceloop's PostHog telemetry posts (`azure_gpt-5.5_cassette.yaml:490`, `690`, `822`).
- Matching is on the body only, and those bodies vary per run. With `record_mode="new_episodes"` (`patch_vcr.py:85`), every run appends more entries to a file that is bind-mounted from the repo (`compose.agent.yaml:30`).
- Consider setting `TRACELOOP_TELEMETRY=false`, and use `record_mode="none"` or `once` for the demo.

**7. `USE_VCR` defaults disagree.**
- `llm.py:16` defaults to `"True"`. `patch_vcr.py:31` defaults to `"False"`.
- If the variable is unset, such as outside compose, VCR is used without the serialization patch at `patch_vcr.py:33`. The `httpx` stub then breaks.
- The two defaults should match.

**8. An unclosed HTTP client is created on every request.**
- `run_agent` builds a new `ChatLLM` per request (`agents.py:83`). `llm.py:22` creates an `httpx.AsyncClient` each time and never closes it.
- This leaks connection pools under a 500M memory limit (`compose.agent.yaml:22-25`). One shared instance would avoid it.
- `LLM_TLS_VERIFY` only applies to the async client. The sync path (`_generate`) ignores it.

**9. Chat history handling may fail with Gradio 6.0.1.**
- `chat_interface.py:79-82` passes Gradio's `history` through to the agent. `agents.py:91-92` forwards it to the LLM as-is.
- Gradio's message dicts can carry extra keys, and content may be a list of blocks rather than a string. That could cause 500 errors or malformed prompts.
- Conversely, `chat_interface.py:42-48` returns `messages[-1]["content"]`. For some providers, such as the Anthropic model named in `.env:213`, this is a list of blocks, not a string.
- Please verify against the pinned Gradio version, and normalize both directions.

**10. The MCP and chatbot images use a different Python version than their lockfiles.**
- `src/mcp/requirements.txt` and `src/chatbot/requirements.txt` were compiled with Python 3.12. Both Dockerfiles use `python:3.11-slim` (`src/mcp/Dockerfile:4`, `src/chatbot/Dockerfile:4`). The agent lockfile uses 3.11.
- With hash-pinned installs, any dependency that requires Python 3.12 or newer fails the build. Please confirm the build, or align the versions.

## Low severity

**11. The `COPY` destination has no trailing slash.**
- `src/agent/Dockerfile:19` and `src/mcp/Dockerfile:19` run `COPY src/shared/tools.py src/agents` and `COPY src/shared/tools.py src/mcp_server`.
- This works only because those directories already exist from the earlier `COPY`. A trailing slash or an explicit `tools.py` filename would make it robust.
- `src/shared/tools.py` is also not importable in a local checkout, because the code imports it as `src.agents.tools` and `src.mcp_server.tools`.

**12. Privacy and exposure.**
- Traceloop traces prompts and responses by default. Tool arguments and results, including checkout payloads with card data, would go to the collector.
- `/chatbot` is routed publicly with no timeout (`envoy.tmpl.yaml:82-90`). It can drive cart and checkout actions for any `user_id`. Treat this as acceptable only for a demo and document it.

**13. Minor inconsistencies.**
- `chat_interface.py:134` reads `CHATBOT_ENDPOINT`, which is not defined anywhere. The `.env` and compose files use `CHATBOT_HOST`. The default `0.0.0.0` works, but the name is confusing.
- `AGENT_CHAT_INTERFACE_TIMEOUT` (`chat_interface.py:137`) is undocumented and not in `.env`.
- The `.env:213` comment has a typo ("resposes").
- `.env:223` defines `AGENT_ADDR`, which nothing I read uses.
- `agent_data.get` at `chat_interface.py:42` assumes the response is a dict. A non-dict response is caught only by the broad `except`.

## What I could not check
- The `Glob` tool was unreliable on this tree, so I used `Grep` and direct `Read` to confirm files exist. The `fixtures/vcr_cassettes` files are present.
- I did not check the Kubernetes or Helm manifests.
- I did not check `src/agent/README.md`.