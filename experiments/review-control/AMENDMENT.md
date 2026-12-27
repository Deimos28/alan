# Amendment 1 · runtime registration, before any review

Committed before the first review or scoring run. It replaces only the runtime parts of [PROTOCOL.md](PROTOCOL.md) that the earlier environment could not provide. Selection, prompts, arms, schedule seeds, rubric and analysis rules are unchanged.

## Why

The first registration stopped at the isolation gate. This machine can enforce the boundary at the OS level. Every reviewer and scorer runs as a separate headless Claude Code process, under a macOS `sandbox-exec` profile ([runner/reviewer.sb](runner/reviewer.sb)), from a fresh empty home directory.

## Settings, fixed for every run

| Setting | Value |
|---|---|
| Runtime | Claude Code CLI 2.1.80, `-p`, stream-json traces |
| Model | `claude-sonnet-5-5` (the CLI reports no finer build ID) |
| Effort | high |
| Context window | CLI default for the model, not configurable here |
| Tools | Read, Grep, Glob. No shell, web, MCP, plugins, skills or subagents |
| System prompt | the frozen uniform instruction in PROTOCOL.md |
| User prompt | the packet's prompt file, unchanged |
| Budget | 40 model turns, USD 5 CLI estimate, 900 s wall clock |
| Parallelism | 4 workers taking slots in registered shuffled order |

Large diffs are never truncated. They stay whole in `change.diff`, and the Read tool serves them in line-range chunks (at most 2,000 lines or about 25,000 tokens per call), the same way in every arm. The CLI appends a fixed malware-safety note to each file read in every arm.

The token caps in PROTOCOL.md (24,000 tool-result tokens, 12,000 generated) can't be enforced by this CLI and are withdrawn. The turn, cost and wall-clock caps replace them. Reasoning tokens are not reported separately, so they're recorded as unavailable. Opus 5.5 would need CLI 2.1.280, and the installed CLI is 2.1.80. Upgrading system software mid-study was ruled out.

## Isolation

* Reads are denied everywhere except the OS, the CLI binary, the keychain and the run's own directory. The `/System/Volumes/Data` firmlink is denied explicitly. Writes are denied under user, temp and volume trees outside the run.
* The run directory is `/private/var/tmp/rc/<random>/`. It holds `w/` (the extracted packet, which is the working directory), an empty `home/` with only the keychain linked, and `t/` (temp). It's deleted after the run.
* The environment is reset (`env -i`). User settings, hooks, plugins, memory, CLAUDE.md, MCP servers and coordinator history are unreachable.
* `run.py review` runs a live probe before each stage and refuses to start on failure. The probe tries a sibling workspace canary, the real config, user transcripts, the firmlink, the coordinator's SCORING.md, a filesystem-wide search for the later cart fix and a web fetch. Records are kept under private/probes and published after scoring.

## Retries and stopping

* One immediate fresh retry happens only if no model turn was delivered: a crash with no result, an API error, a login error or a rate-limit error on the first turn. Both attempts are kept. Timeouts, budget exhaustion, refusals and empty answers are kept without retry.
* Stage 1 is completed and scored before Stage 2 starts. Stage 2 starts only if every Stage 1 slot is closed and the probe passes again.
* Stop (and report as incomplete) if a usage limit doesn't clear within 5 hours, if 5 consecutive slots end as infrastructure failures, or if the model or CLI version changes. Results never enter this decision.

## Scoring procedure

Scorers use the same sandbox, model and effort, with 60 turns and 1,500 s. Each scorer workspace holds only SCORING.md, the PR's historical `tree/`, `change.diff` and `review.md`.

1. **Blinding.** Every review gets the same mechanical redaction, case-insensitive, with each edit logged. The redacted forms are `supplementary` with an optional `.md` suffix or a following material, report, note, file or document word, a provided, accompanying, attached, supplied or included report, analysis or notes phrase, and any read-both-ends phrasing. All become `[source]`. Technical content is untouched. Residual unblinding is flagged by the scorer.
2. **Pass 1.** A fresh scorer extracts numbered concerns with actionable, supported and additional flags, plus target, suspicion and outside-claim fields where they apply. The output is JSON.
3. **Sampling.** The coordinator computes the SCORING.md sample (the first five by SHA-256 of `80417/<id>/<ordinal>`).
4. **Pass 2.** The same scorer session, resumed, labels only the sampled ordinals.
5. **Double scoring.** For IDs whose first hex digit is 0–3, a second fresh scorer independently scores the target and labels the same sampled concern texts without seeing the first labels.
6. **Adjudication.** Any target or label disagreement goes to a third fresh scorer, who sees both decisions but no arm information. The adjudicated value is final.
7. **Commit order.** Scores are committed before the assignment key and measurements are released.

## Measurements from traces

Files count distinct packet paths that returned content through Read or content-mode Grep. Outside files are those not named in the diff. The counterpart is `src/frontend/pages/api/cart.ts:16-17` for #3455 and `src/quoteservice/app/routes.php:21-22` for #370. The changed side is any read of change.diff or of the changed file. Report use means any returned content of supplementary.md. Tokens and cost are the CLI's own counts. Report-generation and manual preparation costs remain unknown, so no net efficiency claim is made.
