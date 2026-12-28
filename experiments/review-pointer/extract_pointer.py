"""Run the frozen Experiment 7 extractors (4860d2c) on one PR's base and head, timed. Glue only.

  DEMO=<clone> python extract_pointer.py <dir with the 4860d2c cross-projection files> > extractor.json
Uses services.py, calls.py and evidence.py unmodified, each in a fresh database per PR.
"""
import csv
import json
import os
import subprocess
import sys
import time
from pathlib import Path
import duckdb

SRC = Path(sys.argv[1]).resolve()
out = {}
for r in csv.DictReader(open(SRC / "results" / "revisions.csv")):
    db = SRC / "facts.duckdb"
    db.unlink(missing_ok=True)
    with duckdb.connect(str(db)) as con:
        con.execute((SRC / "schema.sql").read_text())
    start = time.perf_counter()
    steps = {}
    for script in ("services.py", "calls.py", "evidence.py"):
        t = time.perf_counter()
        subprocess.run([sys.executable, script, r["fork"], r["head"]], check=True, cwd=SRC)
        steps[script] = round(time.perf_counter() - t, 3)
    wall = round(time.perf_counter() - start, 3)
    with duckdb.connect(str(db), read_only=True) as con:
        q = lambda sql, *a: [list(x) for x in con.execute(sql, list(a)).fetchall()]
        old = {tuple(x) for x in q("select distinct caller,callee from call_site where rev=?", r["fork"])}
        new = [p for p in q("select distinct caller,callee from call_site where rev=? order by all", r["head"])
               if tuple(p) not in old]
        pairs = []
        for a, b in new:
            pairs.append(dict(
                caller=a, callee=b,
                callee_path=q("select path from service where rev=? and name=?", r["head"], b)[0][0],
                sites=q("select kind,operation,file,line from call_site where rev=? and caller=? and callee=? "
                        "order by file,line", r["head"], a, b),
                contract=q("select kind,file,line from contract where rev=? and caller=? and callee=? "
                           "order by file,line", r["head"], a, b)))
    out[r["pr"]] = dict(fork=r["fork"], head=r["head"], wall_seconds=wall, steps=steps, new_pairs=pairs)
    db.unlink()
json.dump(out, sys.stdout, indent=1)
