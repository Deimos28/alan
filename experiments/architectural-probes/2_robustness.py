"""Calibration only. Independent degree-preserving restarts and size sensitivity."""
import csv
import json
import math
import os
import random
import sys
import time
from itertools import chain, combinations
from pathlib import Path

import numpy as np
from scipy.stats import poisson

repo = sys.argv[1]
assert repo in ("mitmproxy", "xdyn")
data = np.load(Path(os.environ["PROBES"]) / (repo+".npz"))
out = Path("results") / repo
names, allowed, top = data["names"], data["allowed"], data["ranked"][:5]
history = json.loads(str(data["history"]))
n = len(names)
left, right = np.triu_indices(n, 1)
x, mu = data["obs"], data["expected"]
m = len(x)
rng = random.Random(631)
runs = 199
scale = math.lcm(*range(1,21))


def test(obs, exp):
    p = poisson.sf(obs-1, exp)
    order = np.argsort(p, kind="stable")
    good = np.nonzero(p[order] <= np.arange(1,m+1)*.05/m)[0]
    hits = order[:good[-1]+1] if good.size else order[:0]
    return hits, hits[allowed[hits]]


def counts(rows):
    a = np.zeros((n,n), dtype=int)
    w = np.zeros_like(a)
    for row in rows:
        for i,j in combinations(sorted(row),2):
            a[i,j] += 1
            w[i,j] += scale // len(row)
    return a[left,right], w[left,right]


def shuffle(rows, attempts):
    slots = [(r,u) for r,row in enumerate(rows) for u in row]
    new = list(map(set, rows))
    moves = 0
    for _ in range(attempts * len(slots)):
        i, j = rng.randrange(len(slots)), rng.randrange(len(slots))
        a,u = slots[i]
        b,v = slots[j]
        if v in new[a] or u in new[b]:
            continue
        new[a].remove(u)
        new[b].remove(v)
        new[a].add(v)
        new[b].add(u)
        slots[i], slots[j] = (a,v), (b,u)
        moves += 1
    assert list(map(len,new)) == list(map(len,rows))
    assert sorted(chain(*new)) == sorted(chain(*rows))
    return new, moves


observed, weighted = counts(chain(*history.values()))
assert np.array_equal(x,observed)
assert np.array_equal(test(x,mu)[1],data["ranked"])
t = time.perf_counter()
null, weights = [], []
with (out/"negative.csv").open("w") as f:
    writer = csv.writer(f)
    writer.writerow(["run","attempts_per_incidence","accepted","significant","unexplained","p_le_0.001"])
    for run in range(runs):
        sampled = []
        moved = 0
        attempts = 10
        for q in sorted(history):
            rows, swaps = shuffle(history[q], attempts)
            sampled.extend(rows)
            moved += swaps
        a, w = counts(sampled)
        hits, remaining = test(a,mu)
        null.append(a)
        weights.append(w)
        writer.writerow([run+1,attempts,moved,len(hits),len(remaining),sum(poisson.sf(a-1,mu)<=.001)])
elapsed = time.perf_counter()-t
null, weights = np.array(null), np.array(weights)

# A descriptive tie-break within the finite randomization resolution.
def empirical(sample, real):
    tail = (1 + (sample >= real).sum(axis=0)) / (runs+1)
    z = (real-sample.mean(axis=0))/np.maximum(sample.std(axis=0),.5)
    order = np.lexsort((-z,tail))
    return tail, order[allowed[order] & (real[order]>0)]


ep, by_random = empirical(null,x)
wp, by_weight = empirical(weights,weighted)
short = []
mu10 = np.zeros((n,n))
for q in sorted(history):
    rows = [r for r in history[q] if len(r)<=10]
    if rows:
        act = np.bincount(list(chain(*rows)), minlength=n)
        mu10 += np.outer(act,act)/len(rows)
        short.extend(rows)
x10,_ = counts(short)
_, cap = test(x10,mu10[left,right])
excess = np.argsort(mu-x, kind="stable")
excess = excess[allowed[excess] & (x[excess]>0)]
ratio = np.argsort(-x/np.where(mu==0,1,mu),kind="stable")
ratio = ratio[allowed[ratio] & (x[ratio]>=5)]


def rank(order,k):
    return int(np.where(order==k)[0][0])+1 if k in order else None


with (out/"robustness.csv").open("w") as f:
    writer = csv.writer(f)
    writer.writerow("baseline,cap10_bh_rank,excess_rank,ratio_rank,random_rank,weighted_rank,null_mean,null_sd,null_max,emp_p,weighted_obs,weighted_mean,weighted_p".split(","))
    for i,k in enumerate(top):
        writer.writerow([i+1,*(rank(o,k) for o in (cap,excess,ratio,by_random,by_weight)),
                         null[:,k].mean(),null[:,k].std(),null[:,k].max(),ep[k],
                         weighted[k]/scale,weights[:,k].mean()/scale,wp[k]])
(out/"timing.json").write_text(json.dumps(dict(seconds=elapsed, runs=runs, seed=631,
    incidences=sum(map(len,chain(*history.values()))),cap10_commits=len(short),cap10_remaining=len(cap)),indent=2)+"\n")
