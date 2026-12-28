"""Pointer accuracy against the Experiment 7 verification record.

The record (../cross-projection/VERIFICATION.md) graded the extractor's 12 new pairs and their call sites
as correct, so extractor.json at 4860d2c is the reference list. For each block this counts lines listed,
reference call sites the block gives at either end (same file, within 5 lines), reference pairs
for which the block gives a callee location inside the callee's service directory, and lines that match
no reference pair (outside the record, which says nothing about them).
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ext = json.loads((HERE / "extractor.json").read_text())


def locations(text):
    cur, out = None, []
    for tok in re.split(r"[;,]\s*", text):
        tok = tok.strip()
        m = re.match(r"^(\S+?):~?(\d+)(?:[-–](\d+))?$", tok)
        if m:
            cur = m[1]
            out.append((cur, int(m[2]), int(m[3] or m[2])))
        elif re.match(r"^~?\d+(?:[-–]\d+)?$", tok) and cur:
            n = [int(x) for x in re.findall(r"\d+", tok)]
            out.append((cur, n[0], n[-1]))
        elif tok and tok != "not located":
            cur = tok
            out.append((cur, None, None))
    return out


def near(loc, file, line):
    f, a, b = loc
    return (f == file or file.endswith("/" + f)) and a is not None and a - 5 <= line <= b + 5


res = {}
for arm in "PT":
    for pr, v in ext.items():
        lines = [l[2:] for l in (HERE / "pointers" / arm / f"{pr}.txt").read_text().splitlines()[1:] if l.startswith("- ")]
        parsed = [(locations(l.split("; callee ")[0].replace("caller ", "")), locations(l.split("; callee ")[1])) for l in lines]
        sites = sorted({(f, n) for p in v["new_pairs"] for _, _, f, n in p["sites"]})
        hit_lines, found, callee_ok = set(), 0, 0
        for f, n in sites:
            idx = [i for i, (c, d) in enumerate(parsed) if any(near(x, f, n) for x in c + d)]   # either end
            found += bool(idx)
            hit_lines.update(idx)
        for p in v["new_pairs"]:
            psites = [(f, n) for _, _, f, n in p["sites"]]
            idx = [i for i, (c, d) in enumerate(parsed) if any(near(x, f, n) for x in c + d for f, n in psites)]
            callee_ok += any(x[0].startswith(p["callee_path"]) for i in idx for x in parsed[i][1])
        res[f"{arm}/{pr}"] = dict(lines=len(lines), reference_pairs=len(v["new_pairs"]), reference_sites=len(sites),
                                  sites_listed=found, sites_missed=len(sites) - found,
                                  pairs_with_callee_in_service=callee_ok, lines_outside_record=len(lines) - len(hit_lines))
print(json.dumps(res, indent=1))
