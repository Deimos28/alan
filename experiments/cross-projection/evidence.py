"""Only match reviewed anchors in the corresponding service at the same revision."""

import os
import re
import subprocess
import sys
from functools import lru_cache
import duckdb

db = duckdb.connect("facts.duckdb")
for rev in sys.argv[1:]:
    git = ["git", "-C", os.environ["DEMO"]]
    files = set(
        subprocess.check_output(git + ["ls-tree", "-r", "--name-only", rev]).decode().splitlines()
    )

    @lru_cache(None)
    def lines(file):
        return (
            subprocess.check_output(git + ["show", rev + ":" + file]).decode().splitlines()
            if file in files
            else []
        )

    # The proto is evidence only for a matching RPC on the declared provider.
    proto = {}
    for i, line in enumerate(lines("pb/demo.proto"), 1):
        if m := re.match(r"\s*service (\w+)Service\s*\{", line):
            service = m[1].lower()
        if m := re.match(r"\s*rpc (\w+)\s*\(", line):
            proto[service, m[1]] = (line.strip(), i)
    for a, b, op in db.execute(
        "select distinct caller,callee,operation from call_site where rev=? and kind='grpc'", [rev]
    ).fetchall():
        if hit := proto.get((("productreview" if b == "product-reviews" else b.replace("-", "")), op)):
            db.execute(
                "insert into contract values (?,?,?,?,?,?,?)",
                [rev, a, b, "structural", hit[0], "pb/demo.proto", hit[1]],
            )
    pairs = set(db.execute("select distinct caller,callee from call_site where rev=?", [rev]).fetchall())
    services = {s for s, in db.execute("select name from service where rev=?", [rev]).fetchall()}
    for row in open("anchors.tsv"):
        if row.startswith("#") or not row.strip():
            continue
        a, b, kind, file, needle, description = row.strip().split("\t")
        # Endpoint and prior local evidence can predate a call in the same service pair.
        prior = (
            (a, b) in {("shipping", "quote"), ("load-generator", "agent")}
            and {a, b} <= services
            and kind in ("structural", "declared", "behavioural")
        )
        if (a, b) not in pairs and not prior:
            continue
        for i, line in enumerate(lines(file), 1):
            if needle not in line:
                continue
            table = (
                "contract"
                if kind in ("structural", "behavioural", "operational", "declared")
                else "timeout" if kind.isdigit() else "protection"
            )
            db.execute(
                f"insert into {table} values (?,?,?,?,?,?,?)", [rev, a, b, kind, description, file, i]
            )
            break
