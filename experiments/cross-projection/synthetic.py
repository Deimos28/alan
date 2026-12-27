"""Only B metadata and C fixture rows. Run once after extract.py."""

import json
from pathlib import Path
import duckdb

db = duckdb.connect("facts.duckdb")


def bounds(rev, a, b, values, source, p=99):
    for role, value, percentile in zip(("caller", "provider"), values, (99, p)):
        db.execute(
            """insert into objective values (?,?,?,?,'duration <=',?,'ms',
                   'successful requests at provider boundary',?,'rolling 30d',?,true)""",
            [rev, a, b, role, value, percentile, source],
        )


data = json.loads(Path("b.json").read_text())
assert data["synthetic"]
for team, names in data["teams"].items():
    for name in names:
        db.execute(
            "insert into owner select rev,name,?,'b.json',true from service where name=?", [team, name]
        )
for (rev,) in db.execute("select distinct rev from service").fetchall():
    for a, b, needs, offers in data["p99_ms"]:
        if db.execute(
            "select count(*) from call_site where rev=? and caller=? and callee=?", [rev, a, b]
        ).fetchone()[0]:
            bounds(rev, a, b, [needs, offers], "b.json")

fixture = "fixtures/scenarios.json"
data = json.loads(Path(fixture).read_text())
assert data["synthetic"]
a = data["caller"]
db.execute("insert into comparison values ('C','C','C:before','C:after')")
for rev in ("C:before", "C:after"):
    after = rev == "C:after"
    for name in [a, *data["cases"]]:
        db.execute("insert into service values (?,?,?,'synthetic',?)", [rev, name, name + "/", fixture])
    db.execute("insert into owner values (?,?,'inside',?,true)", [rev, a, fixture])
    for name in (a, "new"):
        for i in range(5):
            token = "shared" if i < 2 else name + str(i)
            db.execute(
                "insert into touch values (?,?,'2001-01-01',?,?)", [rev, token + str(i), token, name]
            )
    for b, case in data["cases"].items():
        if "team" in case:
            db.execute("insert into owner values (?,?,?,?,true)", [rev, b, case["team"], fixture])
        if not after and "before" not in case:
            continue
        if b == "new":
            db.execute("insert into owner values (?,?,'other',?,true)", [rev, b, fixture])
        kind = "http" if after else case["before"]
        file = "moved.py" if after and case.get("move") else "original.py"
        for i in range(case.get("sites", 1)):
            db.execute(
                "insert into call_site values (?,?,?,?,?,?,?)", [rev, a, b, kind, "get", file, i + 1]
            )
        if after and "extra" in case:
            db.execute(
                "insert into call_site values (?,?,?,?,?,?,2)", [rev, a, b, kind, case["extra"], file]
            )
        if b != "dark":
            db.execute(
                "insert into contract values (?,?,?,'structural','GET schema',?,1)", [rev, a, b, fixture]
            )
        if not after and "old_guarantee" in case:
            db.execute(
                "insert into contract values (?,?,?,'operational',?,?,1)",
                [rev, a, b, case["old_guarantee"], fixture],
            )
        for guard in case.get("guards", []):
            db.execute(
                "insert into protection values (?,?,?,?,?,?,1)",
                [rev, a, b, guard, "synthetic " + guard, fixture],
            )
        if "timeout" in case:
            db.execute(
                "insert into timeout values (?,?,?,?,'request',?,1)",
                [rev, a, b, case["timeout"], fixture],
            )
        if "p99" in case:
            bounds(rev, a, b, case["p99"], fixture, case.get("offer_percentile", 99))
