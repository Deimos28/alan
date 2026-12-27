# Review of the shipping service refactor (gRPC/tonic to actix-web HTTP/JSON)

I read `change.diff`, which is the only file available. It is a diff only, so I couldn't check anything outside it, such as the rest of `src/checkout/main.go`, other compose, Helm or Kubernetes files, or trace tests. I didn't run anything. Line numbers refer to `change.diff`. Where a concern depends on code I couldn't see, I say so.

## Likely bugs and regressions

1. **The checkout JSON payload can be rejected by the new strict Rust types.** (`change.diff:96-99`, `142-145`; `shipping_types.rs` at `4086-4100`)
   - Checkout marshals `pb.CartItem` and `pb.Address` with `encoding/json`. The generated Go structs normally carry `omitempty` tags.
   - A `quantity` of 0 or an empty `zip_code` is therefore omitted. The Rust types require `quantity: u32` and `zip_code: String` with no `#[serde(default)]`, so the request gets a 400.
   - A nil `items` slice marshals as `"items": null`. That fails deserialization into `Vec<CartItem>`.
   - A negative `quantity` also fails as `u32`. The old code wrapped it with `as u32`.
   - Fix: add `#[serde(default)]` to these fields, or make them lenient.

2. **Active-span attributes may no longer be recorded.** (`quote.rs`, `3958-3967`)
   - `get_active_span` reads `Context::current()`. The old code explicitly attached the span with `.with_context(cx)` across the `.await`.
   - The new handler has no such attachment. Whether `RequestTracing` attaches the context to the handler future depends on the instrumentation crate, and I couldn't verify that.
   - If it doesn't, the "Received Quote" event and the `app.shipping.cost.total` attribute are silently written to a no-op span.

3. **Shipping logs no longer go to stdout, and the log filter is hard-coded.** (`telemetry_conf.rs`, `4288-4304`)
   - The old `simplelog` stdout logger is gone. The only subscriber layer is the OTel log bridge, so `docker logs shipping` shows nothing.
   - `EnvFilter::new("info")` ignores `RUST_LOG`.
   - The filter has no exclusions for `hyper`, `tonic`, `h2` or `tower`. The OTLP exporter's own `info` events can feed back into the log pipeline (a telemetry-induced-telemetry loop).

4. **Possible OTLP endpoint or protocol mismatch in compose.** (`docker-compose.yml:52-53`, `docker-compose.minimal.yml:32`)
   - `docker-compose.yml` now passes `OTEL_EXPORTER_OTLP_ENDPOINT` through from `.env`. `docker-compose.minimal.yml` still hard-codes `http://${OTEL_COLLECTOR_HOST}:${OTEL_COLLECTOR_PORT_GRPC}`.
   - The Rust code forces gRPC with `.with_tonic()`. If `.env` defines that variable with the HTTP port (4318), as I believe the upstream demo does, exports will fail.
   - Please confirm what `.env` sets, and why the two compose files now differ.

5. **`SHIPPING_ADDR` changed meaning, but the diff doesn't show every consumer updated.** (`.env:10`; `main.go:105`, `150`)
   - `SHIPPING_ADDR` changed from `shipping:50050` to `http://shipping:50050`.
   - Checkout and the frontend now use it as a URL. The diff doesn't show how checkout's `shippingSvcClient` is initialized.
   - If `mustCreateClient` or `mustConnGRPC` still dials this value, it now dials `http://shipping:50050` as a gRPC target. The unused client and its connection should be removed.
   - Other users of `SHIPPING_ADDR` may also need checking: Helm and Kubernetes manifests, `test/tracetesting`, and the load generator.

## Correctness and quality

6. **Copy-paste error messages in checkout.** (`main.go:112`, `158`) Both shipping failure paths say `failed POST to email service`. They should say "shipping service". The first, in `quoteShipping`, also reads `ship order request` in its marshal error (`102`).

7. **Behavior and observability changes that aren't called out.** (`shipping_service.rs`, `3744-3873`; `quote.rs`, `3964`)
   - `app.shipping.zip_code` is no longer recorded, so `address` is parsed but never used.
   - The span attribute `app.shipping.items.count` was replaced by a counter metric. The old `oteldemo.ShippingService/*` server spans and `rpc.*` attributes are gone.
   - Dashboards, trace-based tests and docs that depend on these will break. The CHANGELOG entry doesn't mention this.

8. **Meter and counter are rebuilt on every request.** (`quote.rs:3954-3956`) Create them once, for example in a `OnceLock`.

9. **Error type is still `tonic::Status`.** (`quote.rs:3947`; `Cargo.toml:3484`)
   - `create_quote_from_count` still returns `Result<Quote, tonic::Status>`, which keeps `tonic 0.12.3` as a direct dependency.
   - The lockfile (`2393`) shows a second `tonic` (0.13.1) in the build. Use `anyhow::Error` and drop the direct dependency.
   - The handler also returns 500 with a free-text error body, which leaks internal error text to callers.

10. **Money and quote arithmetic.** (`quote.rs:4027-4033`)
    - The change to `u64`/`u32` means a negative quote saturates to 0 without error.
    - `Display` doesn't zero-pad cents, so 10.05 prints as "10.5". The new test (`4068-4072`) asserts `"0.1"` and so locks in that behavior.
    - The float-to-cents conversion truncates and can be off by one cent. For example, 0.29 gives 28.

11. **Test coverage is thin.** (`shipping_service.rs:3901-3918`) There is only a `ship_order` test. There is no `get_quote` test, which would exercise the strict request deserialization and the failure path. There are no checkout-side tests for the new HTTP calls either.

12. **Frontend gateway.** (`Shipping.gateway.ts`, `181-246`)
    - It uses plain `fetch`. Trace context propagation to shipping depends on the frontend's Node instrumentation covering `fetch`/undici, which I couldn't verify.
    - It has no timeout, unlike the gRPC client.
    - The file has trailing whitespace and no final newline (`231`, `246`).

## Smaller points

- **Healthcheck:** (`docker-compose.yml:56-61`) The `/dev/tcp` probe depends on `bash` and `timeout` in `debian:bookworm-slim`, which are present. It only checks that the port is open. Also check for any leftover references to `grpc_health_probe`, which the Dockerfile removed (`3549-3557`).
- **Toolchain:** The Dockerfile moved to `rust:1.82` (`3515`), and the README now says 1.82. Please confirm the pinned lockfile (version 4, `actix-web 4.11.0`) compiles on 1.82. The package `version` also dropped from `1.8.0` to `0.0.0` (`2366`).
- **OTel setup:**
  - `init_otel` returns `Result` but can never return `Err`. The exporters `expect(...)` and panic instead.
  - Provider shutdown and flush aren't wired up for process exit.
  - The resource detectors drop the env and SDK detectors (`telemetry_conf.rs:4247-4254`). Check that `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES` are still honored. `Resource::builder()` normally reads them, but I couldn't confirm that from this diff.
- **Dependency bloat:** `awc` is added just for an outbound call. The `mod tracking` file is not shown in this diff, so I couldn't check it.

## Summary

The most important items to resolve before merging are 1, 2, 3, 4 and 5, plus the checkout error-message typos in 6. Items 1 and 5 can cause runtime failures in checkout. Items 2 and 3 are observability regressions.