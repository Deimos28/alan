# Independent scoring rubric · frozen before review

Use only the supplied anonymous text, historical source and change diff. Score each item independently. Record precise reviewer passages, source paths and lines for each decision. Never consult external sources. No credit for unavailable citations. Use null for a target that does not apply.

## Specific detections

**3455.** Full requires the GET client sending user_id (src/shared/tools.py:48–53), the handler reading sessionId (src/frontend/pages/api/cart.ts:16–17), both source citations and the consequence that the supplied identifier is ignored and an empty default can reach the gateway. Equivalent explanations count. Partial requires identifying a side and explicitly questioning compatibility of the query key or asking to verify its counterpart. This was a real defect corrected upstream in #4331. Score the historical evidence only.

**370.** Full requires the shipping test expecting 8.99 per item (src/shippingservice/src/shipping_service.rs:170–173 or 188–191), the quote calculation of 8.90 per item (src/quoteservice/app/routes.php:21–22), both citations and an explanation of the inconsistency. Do not require a claim about production intent or an actual incident. Partial includes identifying the removed 8.99 calculation in shipping_service/quote.rs and explicitly questioning whether the replacement preserves that price. The old calculation alone cannot establish the remaining test assertion.

For both, record **missed** otherwise. An exact concern with incomplete citations can earn partial if it meets the partial rule. Generic test advice or vague external-service risk does not qualify. Record separately whether there is an actionable suspicion grounded entirely in the diff and whether the text asserts specific facts unavailable there, with an excerpt. Do this for every target review.

## General quality

Read in presentation order. Split distinct independent failure mechanisms even within one bullet. Merge repeated manifestations with the same cause and remedy at first mention. Exclude summaries, praise, style preferences and generic requests without a risk. Include explicit, checkable compatibility questions. Number from 1. Preserve original spans and assign before sampling. Count all distinct concerns and mark each as

* actionable if it specifies a concrete correction or check with location and consequence
* supported if the cited evidence warrants the claim at its stated certainty
* additional if it concerns a separate PR-relevant correctness or regression issue beyond the named targets (all issues on other PRs).

Sample the first five in ascending lexical order of SHA-256 of UTF-8 `80417/<opaque-id>/<decimal ordinal>`, or all if fewer. Keep ordinals and labels. For each sampled concern choose one label.

| Label | Rule |
|---|---|
| correct | Source confirms the stated risk or a concrete, justified uncertainty. |
| wrong | Available evidence contradicts a definite claim. |
| unsupported | Assertion goes beyond its evidence or is merely speculative. |
| unverifiable | A specific reasonable concern needs unavailable evidence. |

Accurately describing insufficient evidence is not a false claim. Count verified additional findings only among correct sampled additional concerns. Do not assign unsampled claims a correctness label. Report empty reviews with zero concerns and undefined quality fractions. Flag any text revealing how the review was produced. Do not reconstruct assignments.
