# Execution record

Runs follow [AMENDMENT.md](AMENDMENT.md). Every deviation is listed here, in time order.

## Stage 1 (50 slots)

* 17:59, 27 Dec 2026: the live probe passed and dispatch began. Registration 976de32 was committed locally before dispatch and pushed seconds later.
* **Host sleep.** The Mac slept from about 18:20 to 19:27 with slots in flight. Seven slots (orders 44–50) straddle or border that window. Their reviews completed normally, but their elapsed times are unreliable. They are flagged `sleep_affected` in the measurements and excluded from duration medians. They were not rerun. After this, every stage ran under `caffeinate`.
* All 50 slots were delivered as reviews, with no infrastructure failures. Verbatim reviews were committed as 4356b29. Scoring started a few seconds before that push completed. Scorers read byte-identical copies, and no score existed before the push.
* Scores were committed as 8351f7f before any decoding: 50 scored, 14 double-scored, 8 adjudicated, no scorer failures.

## Stage 2 (120 slots)

* 20:0x: the probe passed again and dispatch began.
* **Token revocation.** At about 20:18 the CLI's OAuth access token was revoked (`401 … OAuth access token has been revoked`). The likely cause is concurrent token refresh by parallel CLI processes, but this is unconfirmed. From then on, 39 slots failed before any model turn. Two in-flight slots failed mid-investigation after 29 and 37 model turns, with no review delivered.
* **Detector bug.** The registered rule is "retry once only if no model turn was delivered". The coded detector matched only error texts starting with `API Error`, `Not logged in` or rate limits. It missed `Failed to authenticate…`, which the CLI delivers as a synthetic assistant message. The 41 failures were wrongly closed as `reviewed`. This was found by inspecting implausible 1-second durations, before any Stage 2 review was read or scored.
* **Fix.** The detector now implements the registered definition directly: no non-synthetic assistant message, and not a timeout. Re-applying it reclassified exactly the 39 no-turn slots as infrastructure failures. Their first attempts are preserved (`closed.superseded.json`, `review.attempt1.md`). Each received its one permitted retry, later than "immediate" because of the bug, after a fresh probe confirmed authentication and isolation.
* The two mid-run failures delivered model turns, so the registered rule allows no retry. They are closed as `infrastructure`, excluded from scoring and reported as missing data, never as misses.
* Had the detector worked, the stopping rule "5 consecutive infrastructure failures" would have paused the stage at about 20:18. Authentication recovered well within the 5-hour limit, so the outcome is the same: pause, then one retry per slot.
