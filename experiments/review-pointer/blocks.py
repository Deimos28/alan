"""Render the P blocks from extractor.json. Rule fixed before any review (see PROTOCOL.md).

One line per new directed service pair (Experiment 7's unit). Caller = every call-site file:line the
extractor recorded for the pair at head. Callee = the pair's `structural` contract locations inside the
callee's service directory, else those outside both services (shared definitions), else "not located".
Identical lines are merged. Locations only: no operation names, descriptions or evidence labels.
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
HEAD = "New or newly used interfaces in this change:"
data = json.loads((HERE / "extractor.json").read_text())


def group(locs):
    files = {}
    for f, n in locs:
        files.setdefault(f, []).append(n)
    return ", ".join(f"{f}:{', '.join(map(str, sorted(set(ns))))}" for f, ns in files.items())


(HERE / "pointers" / "P").mkdir(parents=True, exist_ok=True)
for pr in (3455, 370, 3934, 2663, 457, 943, 2214, 3568):
    lines = []
    for p in data.get(str(pr), {}).get("new_pairs", []):
        sites = [(f, n) for _, _, f, n in p["sites"]]
        caller_root = "/".join(sites[0][0].split("/")[:2]) + "/"
        struct = [(f, n) for k, f, n in p["contract"] if k == "structural"]
        callee = [x for x in struct if x[0].startswith(p["callee_path"])] or \
                 [x for x in struct if not x[0].startswith(caller_root)]
        line = f"- caller {group(sites)}; callee {group(callee) if callee else 'not located'}"
        if line not in lines:
            lines.append(line)
    text = HEAD + "\n" + ("\n".join(lines) if lines else "None identified.") + "\n"
    (HERE / "pointers" / "P" / f"{pr}.txt").write_text(text)
    print(f"--- {pr}\n{text}")
