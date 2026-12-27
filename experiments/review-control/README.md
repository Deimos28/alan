# Experiment 8 · coordinator materials

[Status report](REPORT.md) · [Protocol](PROTOCOL.md) · [Selection](SELECTION.md) · [Scoring](SCORING.md) · [Isolation checks](ISOLATION.md)

**Packet-only fallback.** Do not point reviewers or scorers at this repository. An archive establishes an evidence boundary on disk. A separate runner must establish the live boundary. The original freeze is 11a400fdbc9c787c44333dc0003d6dbcbf9ea98a.

## Reproduce the evidence

From experiments/review-control/ in a full ALAN clone with the frozen report commit available. Use a fresh coordinator directory with no existing private/delivery/. The reference build used Git 2.56.1, CPython 3.12.14 and zlib 1.3.2 on Linux. Only standard library modules are needed. Allow several GB of temporary space. The subject clone is data only.

```sh
mkdir -p private
git clone --no-checkout https://github.com/open-telemetry/opentelemetry-demo.git private/demo
for n in 3455 370 3934 2663 457 943 2214 3568
do
  git -C private/demo fetch origin "refs/pull/$n/head:refs/heads/p$n"
done
python3 prepare.py private/demo
python3 check.py private/demo
diff -u checks.txt <(python3 check.py private/demo)
python3 analyse.py
```

Use Bash for the process substitution. Never check out, build or execute the subject. If upstream refs change, stop and inspect [revisions.json](revisions.json). Reproduce the verified base/head pins, never substitute new revisions. Git and compression versions can affect archive digests. Investigate any disagreement before use.

For each historical GitHub comparison request the PR metadata and full unified diff (GitHub get_pr_diff, format diff). Compare the diff with `git diff --no-color --abbrev=10 --no-ext-diff --no-textconv --find-renames=50% --unified=3 BASE HEAD`. Remove only trailing hunk captions via `re.sub(rb"^(@@ .*? @@).*$", rb"\1", data, flags=re.M)` before comparing SHA-256 with normalized_text_sha256 in [evidence.json](evidence.json). The packet diff hash separately covers the full-index binary-capable version.

## Private custody

The run deck was materialised locally. The repository stores reproducible inputs and hashes instead of 170 duplicate trees. Rebuilding reproduces the evidence and schedule, with **new random IDs**. Never reuse IDs across registrations. [status.json](status.json) commits to the original private mapping without publishing it. If that local deck is unavailable, register the newly generated private/delivery/status.json in a separate commit before dispatch. Retain the original registration in history. Do not mix registrations.

The coordinator alone holds private/delivery/assignments.json. For one scheduled ID send the contents of prompts/ID and mount only the validated contents of packets/ID.tar.gz as /work, using the frozen system instruction. Neither the host directory, archive metadata, ID, assignment file nor public study materials belong in the reviewer context. Record the preflight described in ISOLATION.md before considering dispatch. The scripts do not run agents.

## Deferred analysis

No reviewed output exists. Running analyse.py without an argument prints the availability record only. These are the handoff conventions for a future admitted run.

1. Preserve original responses verbatim, separate blinded copies, edit log, redaction failures, per-attempt failure records, raw read traces and aggregate usage (never reasoning text). Keep these outside scoring contexts. Save blinded decisions and disagreements, adjudication and supporting citations. Commit scores.json keyed by opaque ID **before** releasing assignments. Exclude unrun and infrastructure slots from scores.
2. Each scored item has concerns in original ordinal order, with boolean actionable, supported and additional, technical evidence, and label on sampled concerns only per SCORING.md. Include target (full/partial/missed), suspicion and outside_claim booleans as applicable. Preserve evidence-scope annotations for checking diff-only claims. For those claims count support only in the diff, flag other precise assertions and report source correctness separately from evidential access.
3. Only after scores are committed, release the exact registered assignments.json and measurements.json in a later commit. Key measurements by all IDs. Use status reviewed, infrastructure or not_run. For reviews use the numeric METRICS and boolean FLAGS named at the top of analyse.py. Include every field, using JSON null for unavailable data. Tokens are provider counts. Files count distinct paths returning content, outside_files counts those outside the diff. Times are milliseconds since prompt delivery, calls one-based. Keep the underlying timestamps, both endpoint reads, supplementary exposure and costs separately for audit. Publish a distinct execution record, leaving the packet registration as a historical baseline.
4. Run `python3 analyse.py SCORE_COMMIT > results.json`. This checks the earlier score commit and key commitment. It reports review-level counts and variation, sample-level fractions and descriptive contrasts (left minus right). Contrasts require complete review populations. Check denominators for missing telemetry. Never infer a cost saving from review costs alone.

No application tests apply. Validation covered compilation, arithmetic and empty-data handling, unsafe path rejection, archive regeneration and [packet and diff checks](checks.txt). Post-score joins and live telemetry remain untested on actual reviews.
