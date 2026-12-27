I read the hand-written parts of the diff and cross-checked the tree. I skipped the generated protobuf files (Go, C++, Python and TS), which total about 900 KB of the diff, and I ran no code. Line numbers below are in the tree file where I confirmed it there. Otherwise they are `change.diff` lines, marked `diff:N`.

## High severity (breaks existing behavior)

1. **Recommendation service is broken by an unrelated one-line change.**
   - `src/recommendation/recommendation_server.py:84` (diff:21405-21406) replaces `ListProducts(demo_pb2.Empty())` with `GetProduct(demo_pb2.Empty())`.
   - `GetProduct` takes a `GetProductRequest` and returns a single `Product`. The next line reads `cat_response.products`, which a `Product` doesn't have.
   - The cache-miss path will fail with a gRPC or attribute error, so recommendations stop working. Line 95 still uses `ListProducts`, which shows the edit is accidental.
   - Nothing about product reviews needs this change. Revert it.

2. **The Rust shipping unit test no longer compiles.**
   - `shipping_types.rs:48-52` (diff:21437-21442) turns `ShipOrderRequest` from an empty struct into one with required fields `address` and `items`.
   - `src/shipping/src/shipping_service.rs:70` still builds `ShipOrderRequest {}`, so `cargo test` fails with missing-field errors.
   - The same diff makes `Address` require `street_address`, `city`, `state` and `country`, and makes `CartItem` require `product_id`. Previously only `zip_code` and `quantity` were required. Any caller that sends a partial payload to `/get-quote` or `/ship-order` now gets a 400.
   - The change looks tied to the retargeted tracetests, not to this feature.

3. **`docker-compose.minimal.yml` will crash `product-reviews` on startup.**
   - The service block (diff:152-191) doesn't pass `LLM_HOST`, `LLM_PORT`, `FLAGD_HOST` or `FLAGD_PORT`. The full `docker-compose.yml` does pass them (diff:270-273).
   - `product_reviews_server.py` calls `must_map_env('LLM_HOST')` and `must_map_env('LLM_PORT')` (diff:21025-21026), which raise when they are unset. The container exits and restarts in a loop.
   - The same file's `frontend` block has no `PRODUCT_REVIEWS_ADDR`. The frontend would call gRPC with an empty address.
   - The minimal `llm` service also has no `depends_on: flagd`, although the mock calls flagd.

4. **Existing Postgres databases break because accounting tables moved schemas.**
   - `src/accounting/Entities.cs` (diff:401-420) and `src/postgres/init.sql` (diff:17365-17404) move `order`, `shipping` and `orderitem` from `public` to a new `accounting` schema.
   - `init.sql` only runs on a fresh data directory. Anyone with an existing volume keeps the tables in `public`, while accounting now queries `accounting.*`.
   - The `GRANT ... IN SCHEMA public` line was removed. Other consumers of those tables, such as the Kubernetes and Helm manifests and other SQL, aren't covered in this diff. `kubernetes/opentelemetry-demo.yaml` is untouched.
   - This is a behavior change that should be called out in the PR and CHANGELOG, or split into its own PR.

## Medium severity

5. **Average score crashes for products with no reviews.**
   - `database.py:60-63` (diff:19294-19303): `AVG()` always returns one row, with `NULL` when there are no reviews.
   - `records` is therefore truthy and `average_score` is `None`, so `f"{average_score:.1f}"` raises `TypeError`.
   - The `if records ... else None` branch is dead code, and the other fallback would crash the same way. An unknown product ID gives a gRPC UNKNOWN error and a 500 from the frontend. The `coalesce`/None case needs an explicit empty-string or 0.0 return.
   - The seed data covers all 10 catalog products, which is why the happy path works.

6. **The mock LLM runs with the Flask debugger on, bound to all interfaces.**
   - `src/llm/app.py` (diff:17242): `app.run(host='0.0.0.0', port=8000, debug=True)`.
   - This enables the Werkzeug interactive debugger and reloader on a network-reachable port. That is a remote code execution risk if the port is published (`ports: "${LLM_PORT}"`). Use `debug=False`, or a production WSGI server.
   - The 50M memory limit is also tight with the reloader running.

7. **The mock LLM can return 500s on ordinary input.**
   - `generate_response` returns `None` for an unknown product ID, and `build_response` then calls `response_text.split()`, which raises `AttributeError` (diff:17089-17093, 17206).
   - `load_product_review_summaries` returns `None` on `FileNotFoundError` or other errors (diff:17070-17075), which then fails on `.get()`.
   - `parse_product_id` raises `ValueError` if the message has no product ID (diff:17104).
   - `last_message = messages[-1]["content"]` assumes a string. A tool or list-style content would break it.
   - The tool-call response sets `"completion_tokens": "0"` as a string (diff:17176). Newer `openai` SDK versions may reject or coerce this.

8. **The mock matches on exact prompt strings.**
   - The mock only works if `product_reviews_server.py` keeps its prompt wording (`product ID:`, `Based on the tool results, answer the original question about product ID`) and the frontend keeps its quick-prompt strings (diff:17120-17128, 15683-15702).
   - The coupling isn't documented or tested.
   - Free-form questions get "Sorry, I'm not able to answer that question" from the mock, even when the user asks about the right product.

9. **The rate-limit path can leak through to the real LLM.**
   - In `get_ai_assistant_response` (diff:20821-20860), when `llmRateLimitError` is on and the random draw is below 0.5, the code calls the mock with the `-rate-limit` model.
   - If that call succeeds instead of raising (for example, if the mock returned something other than 429), execution falls through to the normal path. This is probably intentional, but the exception handler is the only thing that ends the request early.
   - On the error path the AI-assistant counter is skipped, so the metric undercounts requests.
   - Other failures on the normal path, such as `client.chat.completions.create` errors, `json.loads` of tool arguments, or an unknown tool name raising `Exception`, are unhandled. They surface as raw gRPC errors, with only the rate-limit branch being graceful.

10. **Prompt injection and a data-exposure surface.**
    - User `question` and `product_id` are interpolated into the prompt, and the question is also set as a span attribute and logged at INFO (diff:20761, 20819, 20837).
    - `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=true` additionally records full prompts and tool results.
    - There is no length limit, rate limit or authentication on `/api/product-ask-ai-assistant/[productId]`. With a real LLM (`.env.override`) that means unbounded cost from anonymous callers.
    - The SQL itself is parameterized, so there is no SQL injection. The tool description says "Executes a SQL query", which is misleading.

11. **Resource limits look inconsistent and tight.**
    - `product-reviews` gets 100M in `docker-compose.yml` (diff:252) but 500M in the minimal file (diff:165).
    - A Python process with `openai`, `grpcio`, `psycopg2` and the OTel auto-instrumentation will probably exceed 100M and be OOM-killed. This is my estimate from the dependencies, not something I measured.

12. **`ide-gen-proto.sh` generates Go for a Python service.**
    - `gen_proto_go product-reviews` (diff:339) creates Go output under `src/product-reviews`, but the service is Python.
    - `docker-gen-proto.sh` correctly uses `gen_proto_python` (diff:327), so the two scripts disagree. The IDE script should use `gen_proto_python`.

## Low severity and hygiene

13. **Cypress tests re-enabled.** `Checkout.cy.ts` and `ProductDetail.cy.ts` drop `describe.skip` (diff:15814-15815, 15845-15846).
    - They had been skipped for some reason. Re-enabling them could make CI flaky or red, and the PR doesn't say why they are safe now.
    - The imports were moved to `utils/enums/CypressFields`. `utils/Cypress.ts` re-exports `CypressFields`, so the old import path would also have worked.

14. **Tracetests changed beyond this feature.**
    - The checkout test's credit-card year goes from 2025 to 2030, and the shipping tests move from gRPC to HTTP.
    - The `product-reviews/reviews.yaml` test hard-codes `app.product_reviews.count = 5`, and `summary.yaml` hard-codes an average of `4.6`. Both depend on the seed data staying as-is.
    - `reviews.yaml` posts `"product_id"` in snake_case JSON. That may work depending on how Tracetest maps the field, but it differs from the camelCase used in the checkout tests.

15. **Unrelated whitespace edits.** `.github/workflows/checks.yml` and `src/frontend-proxy/envoy.tmpl.yaml` only change comment spacing (diff:60-61, 15306-15307). They are noise, and they could interact with yamllint rules.

16. **Fragile globals.**
    - `tracer`, `logger`, `product_review_svc_metrics` and `product_catalog_stub` are defined only under `if __name__ == "__main__"`, but used by module-level functions.
    - It works when run as a script, but any import or test of the module gets `NameError`.
    - `ProductReviewService.Watch` returns a response instead of yielding one, as in other services here, which is incorrect for a streaming RPC.

17. **Frontend nits.**
    - The `product-ask-ai-assistant` handler imports unused `AddItemRequest`.
    - It destructures `body.question` with no validation. A missing body throws a 500.
    - The frontend `depends_on` list doesn't include `product-reviews`, so the first requests after startup can fail.
    - `average` stays `null` when the average-score fetch fails. That hides the summary card without any error being shown.

18. **Docs and licensing.**
    - `.licenserc.json` excludes the generated `demo_pb2*.py`. The README mentions `opentelemetry-instrumentation-openai-v2`, but it isn't pinned in `requirements.txt`. The service relies on `opentelemetry-bootstrap -a install` to pull it in, which isn't guaranteed.
    - `genproto/Dockerfile` pins `grpcio-tools==1.59.2`, while the runtime uses `grpcio-health-checking==1.71.0`. A version skew between generated code and the runtime can cause problems.

## Suggested actions before merge

- Revert or fix items 1 and 2.
- Fix the minimal compose file (item 3).
- Handle empty reviews and unknown products gracefully (item 5).
- Turn off Flask debug mode (item 6).
- Either split out or document the accounting-schema migration (item 4).