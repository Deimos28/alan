"""Export both SQL results, validate the original controls, and compare the diagram."""

import csv
import json
from pathlib import Path
import duckdb

db = duckdb.connect("facts.duckdb")
out = Path("results")
tip = Path("tip.txt").read_text().strip()


def rows(sql):
    cur = db.execute(sql)
    names = [c[0] for c in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2, default=str) + "\n")


q1 = rows(Path("question1.sql").read_text())
q2 = rows(Path("question2.sql").read_text())
expected = json.loads(Path("fixtures/expected.json").read_text())
check1 = {r["callee"]: r["qualifies"] for r in q1 if r["mode"] == "C"}
check2 = {
    r["callee"]: [
        r[k] for k in ("change_type", "compatibility", "operational_record", "fallback_record")
    ]
    for r in q2
    if r["mode"] == "C"
}
assert check1 == expected["Q1"] and check2 == expected["Q2"]
new = next(r for r in q1 if r["id"] == "C" and r["callee"] == "new")
assert (new["sites"], len(new["owners_b"]), new["joint_changes"]) == (2, 2, 2)
assert all(r["compatibility"] == "unknown" for r in q2 if r["mode"] == "A")
assert all(r["independent"] is None and r["overlap"] is None for r in q2 if r["callee"] == "dark")
assert all(r["independent"] is False for r in q1 if r["mode"] == "A")
print("Controls passed", len(check1), len(check2))

save("integration-parent.json", [r for r in q2 if r["id"].startswith("parent")])
for mode in "ABC":
    save(f"{mode}-question1.json", [r for r in q1 if r["mode"] == mode])
    save(
        f"{mode}-question2.json",
        [r for r in q2 if r["mode"] == mode and not r["id"].startswith("parent")],
    )
summary = {}
for mode in "ABC":
    deps = [r for r in q1 if r["mode"] == mode]
    summary[mode] = {
        "total": len(deps),
        "known_ownership": sum(r["independent"] is not None for r in deps),
    }
    for col in ("independent", "little_overlap", "coordinated", "incomplete", "qualifies"):
        summary[mode][col] = {str(v): sum(r[col] is v for r in deps) for v in (True, False, None)}
save("summary.json", summary)
print(summary)

# Expose all supporting facts without publishing emails or reusable author identifiers.
facts = {}
for table in ("service", "owner", "call_site", "contract", "protection", "timeout", "objective"):
    facts[table] = rows(f"select * from {table} where rev not like 'C:%' order by all")
save("evidence.json", facts)
db.execute("""copy (select rev,commit_id,day,service from touch where rev not like 'C:%'
              order by all) to 'results/touches.csv' (header)""")
selected = {n for r in csv.DictReader(open("selection.csv")) for n in r["prs"].split()}
assert selected == {r["pr"] for r in csv.DictReader(open(out / "screen.csv"))}
pairs = {}
for r in facts["call_site"]:
    pairs.setdefault(r["rev"], set()).add((r["caller"], r["callee"]))
for r in csv.DictReader(open(out / "revisions.csv")):
    first = pairs[r["head"]] - pairs[r["base"]]
    assert first == pairs[r["head"]] - pairs[r["fork"]] == pairs[r["integrated"]] - pairs[r["base"]]
    assert first == {
        (v["caller"], v["callee"])
        for v in q2
        if v["id"] == "A" + r["pr"] and v["change_type"] == "new pair"
    }
    print(r["pr"], sorted(first))

services = {s["name"] for s in facts["service"] if s["rev"] == tip}
found = {(r["caller"], r["callee"], r["kind"]) for r in facts["call_site"] if r["rev"] == tip}
with open(out / "diagram.csv", "w") as f:
    w = csv.writer(f)
    w.writerow(["doc_line", "caller", "callee", "kind", "status"])
    for row in csv.DictReader(open("architecture.csv")):
        a, b, kind = row["caller"], row["callee"], row["label"].lower()
        if a == "queue":
            a, b, kind = b, "kafka", "consume"
        elif b == "queue":
            b, kind = "kafka", "publish"
        edge = (a, b, kind)
        if edge in found:
            status = "both"
            found.remove(edge)
        else:
            status = "docs only" if {a, b} <= services else "outside scope"
        w.writerow([row["line"], *edge, status])
    for edge in sorted(found):
        w.writerow(["", *edge, "source only"])

link = "https://github.com/open-telemetry/opentelemetry-demo"
for mode in ("A", "B"):
    lines = [
        "# "
        + ("Repository evidence" if mode == "A" else "Synthetic teams and objectives over real calls"),
        "",
        "Each pair links to one static site. S, B and O mark some structural, behavioural or operational evidence. Partial shapes and observed code branches do not establish completeness. A dash in activity means insufficient support. Click a joint count for one example commit.",
        "",
        f"[All pair facts and joint IDs]({mode}-question1.json) · [Sources](evidence.json) · [Breakdown](summary.json)",
        "",
        "|Caller → target|Cross-team|Shared / union|Joint|S B O|Result|",
        "|---|---|---|---|---|---|",
    ]
    for r in q1:
        if r["mode"] != mode:
            continue
        a, b = r["caller"], r["callee"]
        site = next(t for t in facts["call_site"] if (t["rev"], t["caller"], t["callee"]) == (tip, a, b))
        url = f"{link}/blob/{tip}/{site['file']}#L{site['line']}"
        overlap = f"{r['shared']}/{r['contributors']}" if r["little_overlap"] is not None else "—"
        joint = "—" if r["coordinated"] is None else str(r["joint_changes"])
        if r["commits"]:
            joint = f"[{joint}]({link}/commit/{r['commits'][0]})"
        docs = " ".join(
            s if r[k + "_evidence"] else "·"
            for s, k in zip("SBO", ("structural", "behavioural", "operational"))
        )
        label = {True: "yes", False: "no", None: "unknown"}
        lines.append(
            f"|[{a} → {b}]({url})|{label[r['independent']]}|{overlap}|{joint}|{docs}|{label[r['qualifies']]}|"
        )
    (out / f"{mode}-pairs.md").write_text("\n".join(lines) + "\n")
