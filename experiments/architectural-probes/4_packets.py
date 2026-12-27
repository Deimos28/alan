"""Generate the review packets and a separate key. Do not send the key to reviewers."""
import csv
import json
import os
import random
from itertools import chain
from pathlib import Path

import numpy as np
from scipy.stats import poisson

root = Path(os.environ["PROBES"])
draw = random.Random(6201)
key, packets = [], []
for source, rev in map(str.split,open("revisions.txt")):
    repo = source.split("/")[1]
    if repo not in ("django", "pytest", "scrapy"):
        continue
    data = np.load(root / (repo+".npz"))
    names, act, allow, x, mu, top = (data[k] for k in ("names","activity","allowed","obs","expected","ranked"))
    top = top[:5]
    history = json.loads(str(data["history"]))
    n = len(names)
    a,b = np.triu_indices(n,1)
    first, last = np.full(n,99999), np.zeros(n,int)
    short, exp = np.zeros((n,n),int), np.zeros((n,n))
    for q,rows in sorted(history.items()):
        t = 4*int(q[:4])+int(q[-1])
        ids = np.unique(list(chain(*rows)))
        first[ids] = np.minimum(first[ids],t)
        last[ids] = t
        kept = [row for row in rows if len(row)<=10]
        if kept:
            count = np.bincount(list(chain(*kept)), minlength=n)
            exp += np.outer(count,count)/len(kept)
            for row in kept:
                short[np.ix_(row,row)] += 1
    p = poisson.sf(short[a,b]-1,exp[a,b])
    order = np.argsort(p,kind="stable")
    good = np.flatnonzero(p[order]<=np.arange(1,len(p)+1)*.05/len(p))
    hits = order[:good[-1]+1] if good.size else order[:0]
    cap = hits[allow[hits]]
    excess = np.argsort(mu-x,kind="stable")
    excess = excess[allow[excess] & (x[excess]>0)]
    ratio = np.argsort(-x/np.where(mu==0,1,mu),kind="stable")
    ratio = ratio[allow[ratio] & (x[ratio]>=5)]

    low, high = np.minimum(act[a],act[b]), np.maximum(act[a],act[b])
    overlap = np.maximum(0,np.minimum(last[a],last[b])-np.maximum(first[a],first[b])+1)
    dirs = [Path(s).parts[:-1] for s in names]
    dist = np.zeros(len(a),int)
    pool = allow & (low>0)
    pool[top] = False
    for k in np.flatnonzero(allow):
        u,v = dirs[a[k]],dirs[b[k]]
        dist[k] = len(u)+len(v)
        for i,j in zip(u,v):
            if i!=j:
                break
            dist[k] -= 2

    def packet(k):
        pair = (source,rev,str(names[a[k]]),str(names[b[k]]))
        packets.append(pair)
        return pair

    def rank(order,k):
        return int(np.flatnonzero(order==k)[0])+1 if k in order else None

    def features(k):
        return [int(low[k]),int(high[k]),int(overlap[k]),int(dist[k])]

    for r,k in enumerate(top,1):
        ids = np.flatnonzero(pool)
        diffs = np.array([abs(np.log(v[ids]/v[k])) for v in (low,high,overlap+1)])
        gap = abs(dist[ids]-dist[k])
        score = diffs.sum(axis=0)+.5*gap
        within = (diffs.max(axis=0)<=np.log(2)) & (gap<=1)
        nearest = np.argsort(score,kind="stable")
        if within.any():
            nearest = nearest[within[nearest]]
        case = packet(k)
        match, quality = None, {}
        if nearest.size:
            pick = draw.choice(nearest[:5])
            j = ids[pick]
            pool[j] = False
            match = packet(j)
            quality = dict(control_features=features(j),distance=float(score[pick]),
                           within=bool(within[pick]),acceptable_pool=int(within.sum()))
        key.append(dict(repo=repo,rank=r,candidate=case,control=match,features=features(k),
                        cap10=rank(cap,k),support=int(x[k]),excess=rank(excess,k),
                        ratio=rank(ratio,k),**quality))

random.Random(6202).shuffle(packets)
codes = {pair:f"P{i:02}" for i,pair in enumerate(packets,1)}
assert len(codes)==len(packets)
with (root/"packets.csv").open("w") as f:
    w = csv.writer(f)
    w.writerow(["id","repository","revision","a","b"])
    for pair in packets:
        w.writerow([codes[pair],*pair])
for row in key:
    for label in ("candidate","control"):
        row[label] = codes.get(row[label])
(root/"assignments.json").write_text(json.dumps(key,indent=2)+"\n")
