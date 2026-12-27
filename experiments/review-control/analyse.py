"""Descriptive Experiment 8 summaries. Without a score commit, report availability only."""
import hashlib
import json
from pathlib import Path
import statistics
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
TARGETS = {3455, 370}
METRICS = ("input_tokens", "report_tokens", "output_tokens", "reasoning_tokens",
           "tool_calls", "elapsed_ms", "files", "outside_files", "counterpart_ms",
           "counterpart_call")
FLAGS = ("exhausted", "counterpart_file", "counterpart_lines", "both_ends", "report_read")
LABELS = ("correct", "wrong", "unsupported", "unverifiable")


def read_commit(ref, filename):
    return subprocess.check_output(["git", "show", f"{ref}:experiments/review-control/{filename}"],
                                   cwd=ROOT)


def ratio(k, n):
    return {"k": k, "n": n, "rate": k / n if n else None}


def distribution(numbers):
    values = [x for x in numbers if x is not None]
    if not values:
        return {"n": 0, "median": None}
    return dict(n=len(values), median=statistics.median(values), mean=statistics.mean(values),
                minimum=min(values), maximum=max(values))


def sample(name, concerns):
    def priority(i):
        return hashlib.sha256(f"80417/{name}/{i}".encode()).hexdigest()
    chosen = set(sorted(range(1, len(concerns) + 1), key=priority)[:5])
    for i, c in enumerate(concerns, 1):
        if i in chosen and c["label"] not in LABELS:
            raise ValueError("unscored sample")
        if i not in chosen and c.get("label") is not None:
            raise ValueError("out-of-sample score")
    return [concerns[i-1] for i in sorted(chosen)]


def summarize(group, target, diff_only):
    reviews = [r for r in group if r["status"] == "reviewed"]
    result = {"planned": len(group), "reviewed": len(reviews),
              "infrastructure_failures": sum(r["status"] == "infrastructure" for r in group),
              "not_run": sum(r["status"] == "not_run" for r in group)}
    if not reviews:
        return result
    for metric in METRICS:
        result[metric] = distribution(r[metric] for r in reviews)
    for flag in FLAGS:
        obs = [r[flag] for r in reviews if r[flag] is not None]
        result[flag] = ratio(sum(obs), len(obs))
    outside = [r["outside_files"] for r in reviews if r["outside_files"] is not None]
    result["outside_read"] = ratio(sum(x > 0 for x in outside), len(outside))
    if target:
        if diff_only:
            result["suspicion"] = ratio(sum(r["suspicion"] for r in reviews), len(reviews))
            result["outside_claim_flags"] = sum(r["outside_claim"] for r in reviews)
        else:
            for level in ("full", "partial", "missed"):
                result[level] = ratio(sum(r["target"] == level for r in reviews), len(reviews))
            both = [r for r in reviews if r["both_ends"]]
            result["full_given_both"] = ratio(sum(r["target"] == "full" for r in both), len(both))
    result["concerns"] = distribution(len(r["concerns"]) for r in reviews)
    for prop in ("actionable", "supported", "additional"):
        result[prop] = distribution(sum(c[prop] for c in r["concerns"]) for r in reviews)
    sampled = [c for r in reviews for c in sample(r["id"], r["concerns"])]
    for label in LABELS:
        result[label] = ratio(sum(c["label"] == label for c in sampled), len(sampled))
    result["verified_additional"] = sum(c["additional"] and c["label"] == "correct"
                                        for c in sampled)
    return result


def analyse(key, scores, measurements):
    rows = []
    for slot in key:
        name = slot["id"]
        m = measurements[name]
        r = dict(slot, status=m["status"])
        if m["status"] == "reviewed":
            r.update({k: m[k] for k in METRICS + FLAGS})
            score = scores[name]
            r["concerns"] = score["concerns"]
            if r["pr"] in TARGETS:
                if score["target"] not in ("full", "partial", "missed"):
                    raise ValueError("missing target classification")
                for k in ("target", "suspicion", "outside_claim"):
                    r[k] = score[k]
        elif m["status"] not in ("not_run", "infrastructure") or name in scores:
            raise ValueError("invalid run status")
        rows.append(r)

    strata = {str(n): {n} for n in sorted({r["pr"] for r in rows})}
    strata.update(targets=TARGETS, additional={3934, 2663, 457}, controls={943, 2214, 3568})
    output = {}
    for group, prs in strata.items():
        stats = {}
        for arm in "ABCDE":
            runs = [r for r in rows if r["pr"] in prs and r["arm"] == arm]
            if runs:
                stats[arm] = summarize(runs, prs <= TARGETS, arm == "A")
        contrasts = {}
        for left, right in ("ED", "CB", "DB", "EC", "EB"):
            if not all(a in stats and stats[a]["reviewed"] == 5 * len(prs) for a in (left, right)):
                continue  # no comparison on unequal or incomplete populations
            differences = {}
            for metric in ("full", "partial", "both_ends", "outside_read", "correct",
                           "wrong", "unsupported", "unverifiable", "concerns", *METRICS):
                x, y = (stats[a].get(metric, {}) for a in (left, right))
                field = "median" if metric in METRICS + ("concerns",) else "rate"
                if x.get(field) is not None and y.get(field) is not None:
                    differences[metric] = x[field] - y[field]
            contrasts[left + "-" + right] = differences
        output[group] = dict(arms=stats, differences=contrasts)
    return output


if __name__ == "__main__":
    status = json.loads((ROOT / "status.json").read_bytes())
    if len(sys.argv) == 1:
        print(json.dumps({k: v for k, v in status.items() if k != "prepared_ids"}, indent=2))
    elif len(sys.argv) == 2:
        # Only decode the published file after a distinct, earlier scoring commit.
        ref = sys.argv[1]
        subprocess.run(["git", "merge-base", "--is-ancestor", ref, "HEAD^"], cwd=ROOT, check=True)
        scores = json.loads(read_commit(ref, "scores.json"))
        raw = read_commit("HEAD", "assignments.json")
        if hashlib.sha256(raw).hexdigest() != status["assignment_sha256"]:
            raise ValueError("unregistered key")
        measurements = json.loads(read_commit("HEAD", "measurements.json"))
        print(json.dumps(analyse(json.loads(raw), scores, measurements), indent=2))
    else:
        sys.exit("usage: python3 analyse.py [earlier-score-commit]")
