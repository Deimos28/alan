"""Accept only a single catch-all declaration, including multiple review owners."""

import os
import subprocess
import sys
import duckdb

db = duckdb.connect("facts.duckdb")
for rev in sys.argv[1:]:
    for path in (".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"):
        read = subprocess.run(
            ["git", "-C", os.environ["DEMO"], "show", rev + ":" + path], capture_output=True, text=True
        )
        if read.returncode:
            continue
        rules = [
            (i, l.split("#")[0].split())
            for i, l in enumerate(read.stdout.splitlines(), 1)
            if l.split("#")[0].strip()
        ]
        if len(rules) == 1 and rules[0][1][0] == "*":
            for team in rules[0][1][1:]:
                db.execute(
                    "insert into owner select rev,name,?,?,false from service where rev=?",
                    [team, f"{path}#L{rules[0][0]}", rev],
                )
        break
