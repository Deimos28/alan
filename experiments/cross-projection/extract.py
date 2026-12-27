"""Rebuild one local database and save per-step wall times."""
import csv
import subprocess
import sys
import time
from pathlib import Path
import duckdb

tip = Path("tip.txt").read_text().strip()
refs = list(csv.DictReader(open("results/revisions.csv")))
all_revs = list(dict.fromkeys([tip]+[r[k] for r in refs for k in ("head","base","fork","integrated")]))
with duckdb.connect("facts.duckdb") as db:
    for table, in db.execute("show tables").fetchall():
        db.execute(f'drop table "{table}"')
    db.execute(Path("schema.sql").read_text())
    for mode in ("A","B"):
        db.execute("insert into comparison values (?,?,null,?)",[mode,mode,tip])
        for r in refs:
            db.execute("insert into comparison values (?,?,?,?)",[mode+r["pr"],mode,r["base"],r["head"]])
with open("results/timing.csv","w") as f:
    w = csv.writer(f)
    w.writerow(["extractor","lines","snapshots","wall_seconds"])
    for name in ("services","owners","history","calls","evidence"):
        script = name+".py"
        revs = [tip]+[r["base"] for r in refs] if name=="history" else all_revs
        start = time.perf_counter()
        subprocess.run([sys.executable,script,*revs],check=True)
        w.writerow([name,len(Path(script).read_text().splitlines()),len(revs),round(time.perf_counter()-start,3)])
