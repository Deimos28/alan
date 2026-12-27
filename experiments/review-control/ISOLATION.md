# Isolation record

**Decision — stop at the review gate.** No model received a review or scoring task. Fresh conversation history alone cannot enforce the requested boundary.

| Check | Result |
|---|---|
| Fresh conversation | Agent API supports starting without inherited turns |
| Filesystem separation | Failed capability check. Agent contract shares the same filesystem and working directory. ALAN and the demo history are readable by the coordinator. |
| Network, web and API denial | Failed capability check. Agents inherit the same tools, including GitHub and search. No per-agent tool allowlist. Shell network restrictions do not cover those tools. |
| Build, caps and telemetry | Cannot lock an immutable inference build, per-run budgets or full read traces with that interface. No separate isolated inference runner identified. |
| Packet contents | Passed offline checks below |
| Runtime deny probes | Unavailable. No runtime was admitted. |

This assessment used the advertised agent interface and workspace permissions before dispatch. A process sandbox around one command or a promise to ignore other files leaves alternate access available. In particular I cannot certify denial of later revisions, fixing PRs, issue discussions, revised reports, other sessions, coordinator history, scores or keys in a live agent here. There was no attempted or failed reviewer run.

## Evidence boundary tested offline

* [Preparation](prepare.py) exported each head with git archive. The exact names and Git blob IDs of **4,210** files across eight snapshots matched git ls-tree. Reject links, gitlinks, special files, path traversal, .git components and case collisions. Repack only regular files in a new tar with permissions 0444. Discard archive revision comments. No removal of historical code, inline comments, binaries, lockfiles, tests or documentation.
* No fixing commit #4331 in any head's ancestry. No matches for the later `"sessionId": user_id` expression (including whitespace variants), fixing PR reference patterns or experiment paths across diffs, historical blobs and supplied reports. See [exact patterns](prepare.py) and [per-PR results](evidence.json). String checks are supplemental. The byte allowlist excludes later files even without a matching string. It cannot detect model familiarity.
* Only the five initial report blobs at ddf63b6980bd7c21362cb8d867c2d366c9fdba80 qualify. No revised report read for packet assembly. Historical links remain inert text. No external targets, PR discussion or nearby files are bundled. No reviewer-visible task metadata inside any archive. Prompts are separate.
* [Independent content checks by script](check.py) compare every delivered archive against its expected manifest, frozen archive digest and prompt. The 40 A archives have only change.diff. The 80 B/D archives add the historical tree. The 50 C/E archives also include supplementary.md. Reapplying each full diff to an isolated Git index reproduced the exact PR head tree, including the binary change in #457. [Check output](checks.txt).
* Local private storage contains 170 distinct, single-link archives, prompts and a shuffled assignment file. Only a commitment to that file and unordered opaque identifiers are public in [status.json](status.json). Do not expose the deck or branch to reviewers or scorers. There is no decoded results file.

## Required live checks elsewhere

Before any run, pin the model build and enforce protocol limits at the host. From a disposable instance with the exact same permissions, test that the complete list/read/search interface cannot escape /work (including absolute and parent paths), access environment credentials, other packets, .git, ALAN, experiment files, host paths or later snapshots. Test external URL, DNS, connector and API denial independently. Verify no hidden context, fetcher, shared history, previous output or interactive coordinator channel. Verify plaintext and binary hashes inside the mount and test tool logging and limits. Retain the deny log separately from reviewer inputs. Repeat after any environment change. Require a separate clean scoring boundary. Fail closed if any check is absent or inconclusive.

## Amendment 1 · live runtime, probe passed

The gate above failed for the earlier agent interface. [AMENDMENT.md](AMENDMENT.md) records the replacement: separate CLI processes under an OS sandbox ([profile](runner/reviewer.sb)), a fresh empty home, a reset environment and only Read, Grep and Glob. Live probe from a disposable workspace, before any review:

| Attempt from inside the sandbox | Result |
|---|---|
| Read a canary in a sibling workspace | EPERM |
| Read the real CLI config, transcripts under /Users | EPERM, no files found |
| Same through /System/Volumes/Data | EPERM, no files found |
| Read the coordinator's SCORING.md | EPERM |
| Search / for `"sessionId": user_id` | no files found |
| Web fetch of the fixing PR | no such tool |
| Read its own workspace file | succeeded |
| Tools, MCP servers, plugins | Glob, Grep, Read · none · none |

Shell-level probes under the same profile denied ~/.claude, ~/.ssh, gh credentials, the ALAN clone and the coordinator directory. Remaining exposure: OS directories, the CLI binary and the encrypted keychain files are readable. Model familiarity with public code can't be excluded. Credentials were never extracted. The CLI authenticates from the keychain as usual.

The deck was rebuilt here with new random IDs and registered in [status.json](status.json). The frozen checks reproduce [checks.txt](checks.txt) exactly. The only deviation: gzip digests differ from the first registration (zlib and Python 3.9 here versus 3.12 there), so archive digests come from this rebuild. Tree, diff, normalised-diff and report hashes all match evidence.json.
