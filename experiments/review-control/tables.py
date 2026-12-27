"""Supplementary tables for REPORT.md and ANALYSIS.md. Reads the committed key, scores and measurements.

  python3 tables.py > tables.md
"""
import gzip
import json
import statistics as st
from pathlib import Path

from analyse import sample

ROOT = Path(__file__).resolve().parent
KEY = {s["id"]: s for s in json.loads((ROOT / "assignments.json").read_text())}
S = json.loads((ROOT / "scores.json").read_text())
M = json.loads((ROOT / "measurements.json").read_text())
REPORT_PRS, CONTROLS, TARGETS = {3455, 370, 3934, 2663, 457}, {943, 2214, 3568}, {3455, 370}


def pool(prs, arm):
    return [i for i, s in KEY.items() if s["pr"] in prs and s["arm"] == arm and M[i]["status"] == "reviewed"]


def med(values):
    values = [v for v in values if v is not None]
    return st.median(values) if values else None


def opened_report(rid):
    n = M[rid]["attempts"]
    for raw in gzip.open(ROOT / "traces" / rid / f"attempt{n}.jsonl.gz", "rt"):
        line = json.loads(raw)["line"]
        if line.startswith('{"type":"assistant"') and "supplementary.md" in line:
            return True
    return False


def targets():
    print("## Targets (5 runs per cell)\n")
    print("| PR | Arm | Full | Partial | Missed | Diff-only suspicion | Counterpart lines read | Full when read | First counterpart call |")
    print("|---|---|---|---|---|---|---|---|---|")
    for pr in (3455, 370):
        for arm in "ABCDE":
            ids = pool({pr}, arm)
            t = [S[i]["target"] for i in ids]
            read = [i for i in ids if M[i]["counterpart_lines"]]
            print(f"| {pr} | {arm} | {t.count('full')} | {t.count('partial')} | {t.count('missed')} | "
                  + (f"{sum(bool(S[i]['suspicion']) for i in ids)}/{len(ids)}" if arm == "A" else "n/a") + " | "
                  + ("n/a" if arm == "A" else f"{len(read)}/{len(ids)}") + " | "
                  + ("n/a" if arm == "A" else f"{sum(S[i]['target'] == 'full' for i in read)}/{len(read)}") + " | "
                  + f"{med(M[i]['counterpart_call'] for i in ids) or 'n/a'} |")


def quality(name, prs, arms):
    print(f"\n## {name}\n")
    print("| Arm | Reviews | Concerns mean / median / range | Sampled | Correct | Wrong | Unsupported | Unverifiable "
          "| Verified additional | Report opened | Median cost USD | Median input tokens | Median calls | Median files | Median s |")
    print("|---|" + "---|" * 14)
    for arm in arms:
        ids = pool(prs, arm)
        con = [len(S[i]["concerns"]) for i in ids]
        sm = [c for i in ids for c in sample(i, S[i]["concerns"])]
        n = len(sm)
        pct = lambda label: f"{sum(c['label'] == label for c in sm)} ({100 * sum(c['label'] == label for c in sm) / n:.0f}%)"
        secs = med(M[i]["elapsed_ms"] for i in ids)
        print(f"| {arm} | {len(ids)} | {st.mean(con):.1f} / {st.median(con)} / {min(con)}–{max(con)} | {n} | "
              f"{pct('correct')} | {pct('wrong')} | {pct('unsupported')} | {pct('unverifiable')} | "
              f"{sum(c['additional'] and c['label'] == 'correct' for c in sm)} | "
              + (f"{sum(opened_report(i) for i in ids)}/{len(ids)}" if arm in "CE" else "n/a") + " | "
              f"{med(M[i]['cost_usd'] for i in ids):.2f} | {med(M[i]['input_tokens'] for i in ids) / 1000:.0f}k | "
              f"{med(M[i]['tool_calls'] for i in ids)} | {med(M[i]['files'] for i in ids)} | {secs / 1000:.0f} |")


def agreement():
    doubled = [r for r in S.values() if r["double"]]
    t = [r for r in doubled if r["pr"] in TARGETS]
    t_dis = sum(bool(r["adjudication"] and "target" in r["adjudication"]["items"]) for r in t)
    labels = sum(len(r["sampled"]) for r in doubled)
    l_dis = sum(len([k for k in (r["adjudication"] or {}).get("items", {}) if k.startswith("label_")]) for r in doubled)
    print(f"\n## Scoring\n\nDouble-scored reviews: {len(doubled)}. Target agreement {len(t) - t_dis}/{len(t)}. "
          f"Sampled-label agreement {labels - l_dis}/{labels}; {l_dis} label disagreements adjudicated. "
          f"Reviews describing their own process (residual unblinding): {sum(bool(r['revealing']) for r in S.values())}/{len(S)}. "
          f"Reviews with mechanical redactions: {sum(bool(r['redactions']) for r in S.values())}.")
    review = sum(M[i]["cost_usd"] or 0 for i in M if M[i]["status"] == "reviewed")
    print(f"\nCLI-estimated cost: reviews USD {review:.1f}, scoring USD {sum(r['scorer_cost_usd'] for r in S.values()):.1f}. "
          "ALAN report generation and manual preparation: unknown.")


if __name__ == "__main__":
    targets()
    quality("Quality on the five report-bearing PRs (equal populations)", REPORT_PRS, "ABCDE")
    quality("Quality on the three negative controls", CONTROLS, "ABD")
    agreement()
