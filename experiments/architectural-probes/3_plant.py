"""Add 15 two-unit commits to the busiest quarter. Retest the whole family."""
import csv
import json
import os
import sys
from itertools import chain
from pathlib import Path

import numpy as np
from scipy.stats import poisson

repo = sys.argv[1]
assert repo in ("xdyn","mitmproxy")
d = np.load(Path(os.environ["PROBES"])/(repo+".npz"))
names, x, mu, act, allow = (d[k] for k in ("names","obs","expected","activity","allowed"))
n = len(names)
a,b = np.triu_indices(n,1)
pool = np.flatnonzero(allow & (x==0) & (act[a]>0) & (act[b]>0))
pool = pool[np.argsort((act[a]*act[b])[pool],kind="stable")]
history = json.loads(str(d["history"]))
q = max(sorted(history),key=lambda q:len(history[q]))
rows = history[q]
old = np.bincount(list(chain(*rows)), minlength=n)
with open(f"results/{repo}/positive.csv","w") as f:
    w = csv.writer(f)
    w.writerow("q,a,b,activity_a,activity_b,old_mu,new_mu,new_p,new_bh,unexplained_rank".split(","))
    for k in pool[[0,len(pool)//2,-1]]:
        i,j = a[k],b[k]
        new = old.copy()
        new[[i,j]] += 15
        exp = mu - old[a]*old[b]/len(rows) + new[a]*new[b]/(len(rows)+15)
        obs = x.copy()
        obs[k] += 15
        p = poisson.sf(obs-1, np.maximum(exp,0))
        order = np.argsort(p,kind="stable")
        bh = np.empty_like(p)
        bh[order] = np.minimum.accumulate((p[order]*len(p)/np.arange(1,len(p)+1))[::-1])[::-1]
        hits = order[(allow & (bh<=.05))[order]]
        w.writerow([q,names[i],names[j],act[i],act[j],mu[k],exp[k],p[k],bh[k],
                    np.flatnonzero(hits==k)[0]+1 if k in hits else ""])
