"""Experiment 9 tables. Every number in REPORT.md comes from this output.

  python3 analyse.py > results.json      (after scores are committed and the key is released)
"""
import hashlib
import json
import statistics
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "review-control"
load = lambda p: json.loads(Path(p).read_text())
PRS = (3455, 370, 3934, 2663, 457, 943, 2214, 3568)
LABELS = ("correct", "wrong", "unsupported", "unverifiable")


def rows():
    out = []
    for root, arms in ((OLD, "D"), (HERE, "PT")):
        key, scores, meas = (load(root / f) for f in ("assignments.json", "scores.json", "measurements.json"))
        for s in key:
            if s["arm"] in arms:
                out.append(dict(s, m=meas[s["id"]], score=scores.get(s["id"])))
    return out


def sampled(r):
    c = r["score"]["concerns"]
    pick = sorted(range(1, len(c) + 1), key=lambda i: hashlib.sha256(f"80417/{r['id']}/{i}".encode()).hexdigest())[:5]
    return [c[i - 1] for i in pick]


def med(xs):
    xs = [x for x in xs if x is not None]
    return statistics.median(xs) if xs else None


def pointer_usd(arm, pr, first):
    return first.get(str(pr), {}).get("cost_usd", 0.0) if arm == "T" else 0.0


def summarise(group, arm, first):
    ok = [r for r in group if r["m"]["status"] == "reviewed"]
    out = dict(planned=len(group), reviewed=len(ok), failed=len(group) - len(ok))
    for k in ("input_tokens", "output_tokens", "tool_calls", "cost_usd", "files", "elapsed_ms"):
        out[k] = med(r["m"][k] for r in ok)
    out["total_usd_amortised"] = med(r["m"]["cost_usd"] + pointer_usd(arm, r["pr"], first) / 5 for r in ok)
    out["total_usd_unamortised"] = med(r["m"]["cost_usd"] + pointer_usd(arm, r["pr"], first) for r in ok)
    out["sum_review_usd"] = sum(r["m"]["cost_usd"] for r in ok)
    out["concerns_median"] = med(len(r["score"]["concerns"]) for r in ok)
    s = [c for r in ok for c in sampled(r)]
    out["sampled"] = len(s)
    for label in LABELS:
        out[label] = sum(c["label"] == label for c in s)
    out["exhausted"] = sum(bool(r["m"]["exhausted"]) for r in ok)
    return out


def main():
    data = rows()
    first = load(HERE / "firstpass" / "cost.json")
    ext = load(HERE / "extractor.json")
    res = dict(targets={}, cost={}, by_pr={}, pointer={})
    for pr in (3455, 370):
        for arm in "DPT":
            g = [r for r in data if r["pr"] == pr and r["arm"] == arm]
            ok = [r for r in g if r["m"]["status"] == "reviewed"]
            res["targets"][f"{pr}/{arm}"] = dict(
                reviewed=len(ok), failed=len(g) - len(ok),
                **{lvl: sum(r["score"]["target"] == lvl for r in ok) for lvl in ("full", "partial", "missed")},
                counterpart_lines=sum(bool(r["m"]["counterpart_lines"]) for r in ok),
                full_when_read=[sum(r["score"]["target"] == "full" for r in ok if r["m"]["counterpart_lines"]),
                                sum(bool(r["m"]["counterpart_lines"]) for r in ok)])
    for name, prs in (("all", PRS), ("cart", (3455,)), ("report_prs", PRS[:5]), ("controls", PRS[5:])):
        res["cost"][name] = {arm: summarise([r for r in data if r["pr"] in prs and r["arm"] == arm], arm, first)
                             for arm in "DPT"}
    for pr in PRS:
        res["by_pr"][str(pr)] = {arm: summarise([r for r in data if r["pr"] == pr and r["arm"] == arm], arm, first)
                                 for arm in "DPT"}
    res["pointer"] = dict(
        P={pr: dict(extractor_seconds=ext[pr]["wall_seconds"]) for pr in ext},
        P_total_seconds=round(sum(v["wall_seconds"] for v in ext.values()), 3),
        T=first, T_total_usd=sum(v["cost_usd"] for v in first.values()),
        T_total_input_tokens=sum(v["input_tokens"] for v in first.values()),
        T_total_output_tokens=sum(v["output_tokens"] for v in first.values()))
    d, rule = res["cost"]["all"]["D"]["total_usd_amortised"], {}
    for arm in "PT":
        t = res["targets"][f"3455/{arm}"]
        c = res["cost"]["all"][arm]["total_usd_amortised"]
        rule[arm] = dict(cart_full=t["full"], cart_reviewed=t["reviewed"], detection_ok=t["full"] >= 4,
                         median_total_usd=c, d_median_usd=d, ratio=c / d, cost_ok=c <= 0.75 * d,
                         meets=t["full"] >= 4 and c <= 0.75 * d)
    res["decision"] = dict(arms=rule, case=("T meets the rule: the pointer is worth caching and no extractor is needed"
                                            if rule["T"]["meets"] else
                                            "P meets the rule: the pointer is worth caching, but T does not replace the extractor"
                                            if rule["P"]["meets"] else
                                            "neither meets the rule: the instruction alone is the method"))
    scores = load(HERE / "scores.json")
    res["scoring"] = dict(scored=len(scores), double=sum(bool(v["double"]) for v in scores.values()),
                          adjudicated=sum(bool(v["adjudication"]) for v in scores.values()),
                          scorer_usd=sum(v["scorer_cost_usd"] for v in scores.values()))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
