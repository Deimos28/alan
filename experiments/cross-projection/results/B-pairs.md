# Synthetic teams and objectives over real calls

Each pair links to one static site. S, B and O mark some structural, behavioural or operational evidence. Partial shapes and observed code branches do not establish completeness. A dash in activity means insufficient support. Click a joint count for one example commit.

[All pair facts and joint IDs](B-question1.json) · [Sources](evidence.json) · [Breakdown](summary.json)

|Caller → target|Cross-team|Shared / union|Joint|S B O|Result|
|---|---|---|---|---|---|
|[accounting → kafka](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/accounting/Consumer.cs#L46)|yes|—|—|S · ·|unknown|
|[agent → frontend](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/shared/tools.py#L93)|yes|2/18|0|S B ·|no|
|[agent → mcp](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/agent/src/agents/agents.py#L55)|no|2/6|[2](https://github.com/open-telemetry/opentelemetry-demo/commit/78e00fdbcc818b87238782e371f225a064223c42)|S B ·|no|
|[chatbot → agent](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/chatbot/src/chat_interface/chat_interface.py#L52)|no|3/8|[2](https://github.com/open-telemetry/opentelemetry-demo/commit/78e00fdbcc818b87238782e371f225a064223c42)|S B O|no|
|[checkout → cart](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L466)|yes|6/21|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/392ed508e441334aef682aed5d0d659473cd2b54)|S · ·|no|
|[checkout → currency](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L493)|yes|4/17|0|S · ·|no|
|[checkout → email](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L534)|no|3/17|[2](https://github.com/open-telemetry/opentelemetry-demo/commit/392ed508e441334aef682aed5d0d659473cd2b54)|S · O|no|
|[checkout → kafka](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L617)|yes|—|—|S · ·|unknown|
|[checkout → payment](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L512)|no|7/22|[3](https://github.com/open-telemetry/opentelemetry-demo/commit/484dfd600a923897a9d8ded00c853c22022f53f4)|S · ·|no|
|[checkout → product-catalog](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L476)|yes|6/21|[3](https://github.com/open-telemetry/opentelemetry-demo/commit/4a81bcc9cac698254e6a4a4b0711e1315eee5f10)|S · ·|no|
|[checkout → shipping](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/checkout/main.go#L424)|yes|6/18|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/a780fbd110978eae2e0f032fdc9709d9703ffee7)|S · ·|no|
|[fraud-detection → kafka](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/fraud-detection/src/main/kotlin/frauddetection/main.kt#L70)|yes|—|—|S · ·|unknown|
|[frontend → ad](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/Ad.gateway.ts#L14)|no|2/15|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/c144654ed5ba96515a24f692d7dc7919ebac17b0)|S · ·|no|
|[frontend → cart](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/Cart.gateway.ts#L19)|no|3/22|0|S · ·|no|
|[frontend → checkout](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/Checkout.gateway.ts#L14)|yes|7/23|0|S B O|no|
|[frontend → currency](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/Currency.gateway.ts#L14)|yes|3/16|0|S · ·|no|
|[frontend → product-catalog](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/ProductCatalog.gateway.ts#L19)|yes|5/20|0|S · ·|no|
|[frontend → recommendation](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/rpc/Recommendations.gateway.ts#L14)|no|3/19|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/449b6a4a4761e71848a6e70230a30022c48c7d09)|S · ·|no|
|[frontend → shipping](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/frontend/gateways/http/Shipping.gateway.ts#L31)|yes|5/17|0|S · ·|no|
|[load-generator → agent](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/load-generator/locustfile.py#L233)|yes|2/12|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/3cb06d3142c727c1f565cdd5a0122ca8ed283ffd)|S B ·|no|
|[mcp → frontend](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/shared/tools.py#L93)|yes|1/15|0|S B ·|no|
|[recommendation → product-catalog](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/recommendation/src/main/java/oteldemo/recommendation/RecommendationService.java#L151)|yes|2/17|[2](https://github.com/open-telemetry/opentelemetry-demo/commit/530dc5b7218c93d203f833f898b0ebd26af745a4)|S · ·|yes|
|[shipping → quote](https://github.com/open-telemetry/opentelemetry-demo/blob/312df1f4dd3e8e32800bf1be195d85057e0daf20/src/shipping/src/shipping_service/quote.rs#L69)|no|—|[1](https://github.com/open-telemetry/opentelemetry-demo/commit/a780fbd110978eae2e0f032fdc9709d9703ffee7)|S · O|no|
