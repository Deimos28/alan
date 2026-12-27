"""Post hoc calibration diagnostic only. Hold paths and commit membership fixed."""
import csv
import os
import subprocess
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import false_discovery_control, poisson

root = Path(os.environ["PROBES"])
with open("date-audit.csv","w") as f:
    w = csv.writer(f)
    w.writerow(["repository","commits","different_quarter","clock","BH","unexplained"])
    for repo in ("xdyn","mitmproxy"):
        data = np.load(root / (repo+".npz"))
        units = {u.removeprefix("mitmproxy/"):i for i,u in enumerate(data["names"])}
        n = len(units)
        rows = defaultdict(set)
        dates = {}
        for r in csv.DictReader(open(f"prior-calibration/out/{repo}/touches.csv")):
            if r["unit"] in units:
                rows[r["commit"]].add(units[r["unit"]])
        rows = {h:s for h,s in rows.items() if len(s)<=20}
        revision = next(h for name,h in map(str.split,open("revisions.txt")) if name.endswith("/"+repo))
        log = subprocess.check_output(["git","-C",root/repo,"log","--no-merges","--format=%H %at %ct",revision])
        for line in log.decode().splitlines():
            h,*timestamps = line.split()
            if h in rows:
                dates[h] = [(d.tm_year,(d.tm_mon-1)//3) for d in map(time.gmtime,map(int,timestamps))]
        changed = sum(a!=b for a,b in dates.values())
        obs = np.zeros((n,n),int)
        for touched in rows.values():
            obs[np.ix_(list(touched),list(touched))] += 1
        tri = np.triu_indices(n,1)
        assert np.array_equal(obs[tri],data["obs"]) and np.array_equal(obs.diagonal(),data["activity"])
        for i,clock in enumerate(("author","committer")):
            freq = defaultdict(lambda:np.zeros(n,int))
            size = Counter()
            for h,touched in rows.items():
                q = dates[h][i]
                freq[q][list(touched)] += 1
                size[q] += 1
            mu = sum(np.outer(v,v)/size[q] for q,v in freq.items())[tri]
            if clock=="committer":
                assert np.allclose(mu,data["expected"])
            sig = false_discovery_control(poisson.sf(obs[tri]-1,mu))<=.05
            w.writerow([repo,len(rows),changed,clock,sig.sum(),(sig & data["allowed"]).sum()])
