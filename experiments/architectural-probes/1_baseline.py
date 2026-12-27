"""One pinned checkout per invocation. Read Git objects only."""
import ast
import csv
import datetime as dt
import itertools
import json
import os
import re
import resource
import subprocess
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import poisson

start = time.perf_counter()
repo = sys.argv[1]
root = Path(os.environ["PROBES"])
rev = {r.split("/")[-1]: h for r, h in map(str.split, open("revisions.txt"))}[repo]
out = Path("results") / repo
out.mkdir(exist_ok=True)


def git(*args):
    return subprocess.check_output(["git", "-C", root / repo, *args]).decode().splitlines()


assert git("rev-parse", "--is-shallow-repository") == ["false"]
paths = {}
containers = {}
modules = {}
headers = defaultdict(list)
for path in git("ls-tree", "-r", "--name-only", rev):
    p = Path(path)
    if p.name.startswith("test_"):
        continue
    if repo == "xdyn":
        if not re.fullmatch(r"code/[^/]+/(inc|src)/.*\.(cpp|hpp|c|h)", path):
            continue
        c = p.parts[1]
        if c in ("test_data_generator", "binary_stl_data") or p.stem in ("run_all_tests", "yml2test"):
            continue
        unit = c + "/" + p.stem
        if p.suffix in (".hpp", ".h"):
            headers[p.name].append(unit)
    else:
        if p.suffix != ".py" or set(p.parts) & {"tests", "_vendor", "vendor", "vendored"}:
            continue
        if not path.startswith(("src/pytest/", "src/_pytest/") if repo == "pytest" else repo + "/"):
            continue
        if path.startswith(("mitmproxy/contrib/", "mitmproxy/test/", "src/_pytest/_py/", "scrapy/templates/")):
            continue
        if path in ("mitmproxy/utils/emoji.py", "mitmproxy/tools/web/web_columns.py", "scrapy/utils/test.py"):
            continue
        if re.search(r"/migrations/\d+", path):
            continue
        unit = path
        parts = path.removeprefix("src/").split("/")
        c = parts[0] + "/" + (parts[1] if len(parts) > 2 else "[root]")
        modules[".".join(parts)[:-3].removesuffix(".__init__")] = unit
    containers[unit] = c
    paths[path] = unit

names = sorted(containers)
n = len(names)
idx = {s: i for i, s in enumerate(names)}
adj = [set() for _ in names]
parse_errors = []
unresolved = Counter()
for path, unit in paths.items():
    text = "\n".join(git("show", rev + ":" + path))
    edges = adj[idx[unit]]
    if repo == "xdyn":
        for name in re.findall(r'^\s*#\s*include\s*[<"]([^>"]+)', text, re.M):
            hits = headers[Path(name).name]
            if len(hits) == 1:
                edges.add(idx[hits[0]])
            else:
                unresolved[name] += 1
        continue
    parent = path.removeprefix("src/").split("/")[:-1]
    try:
        tree = ast.parse(text)
    except SyntaxError as e:
        parse_errors.append([path, e.lineno, e.msg])
        continue
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            targets = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            parts = parent[:len(parent) + 1 - node.level] if node.level else []
            base = ".".join(parts + ([node.module] if node.module else []))
            targets = [base] + [base + "." + a.name for a in node.names]
        else:
            continue
        for target in targets:
            if target in modules:
                edges.add(idx[modules[target]])
            else:
                unresolved[target] += 1

reach = np.eye(n, dtype=bool)
for i, linked in enumerate(adj):
    todo = list(linked)
    while todo:
        j = todo.pop()
        if not reach[i, j]:
            reach[i, j] = True
            todo.extend(adj[j])

history = defaultdict(list)
caps = Counter()
# --no-renames reports both names. Deduplicate header/source touches.
log = git("log", "--no-merges", "--no-renames", "--format=@%ct", "--name-only", rev)
touched = set()
quarter = None
for line in log + ["@0"]:
    if line.startswith("@") and line[1:].isdigit():
        if quarter is not None:
            caps[min(21, len(touched))] += 1
            if 1 <= len(touched) <= 20:
                history[quarter].append(sorted(touched))
        date = dt.datetime.fromtimestamp(int(line[1:]), dt.UTC)
        quarter = f"{date.year}Q{(date.month - 1) // 3 + 1}"
        touched.clear()
    elif line in paths:
        touched.add(idx[paths[line]])

left, right = np.triu_indices(n, 1)
same = np.array([containers[u] for u in names])
same = same[left] == same[right]
linked = (reach | reach.T)[left, right]
allow = ~(same | linked)
activity = np.zeros(n, int)
obs = np.zeros((n, n), int)
expected = np.zeros((n, n))
for q, commits in sorted(history.items()):
    a = np.bincount(list(itertools.chain(*commits)), minlength=n)
    activity += a
    expected += np.outer(a, a) / len(commits)
    for row in commits:
        for i, j in itertools.combinations(row, 2):
            obs[i, j] += 1
x, mu = obs[left, right], expected[left, right]
p = poisson.sf(x - 1, mu)
order = np.argsort(p, kind="stable")
bh = np.empty_like(p)
bh[order] = np.minimum.accumulate((p[order] * len(p) / np.arange(1, len(p)+1))[::-1])[::-1]
sig = bh <= .05
ranked = order[(sig & allow)[order]]
with (out / "ranked.csv").open("w") as f:
    w = csv.writer(f)
    w.writerow("rank,a,b,activity_a,activity_b,observed,expected,p,bh".split(","))
    for rank, k in enumerate(ranked, 1):
        i, j = left[k], right[k]
        w.writerow([rank, names[i], names[j], activity[i], activity[j], x[k], mu[k], p[k], bh[k]])
with (out / "units.csv").open("w") as f:
    w = csv.writer(f)
    w.writerow(["unit", "container", "activity", "outgoing_unit_indices_zero_based"])
    for i, name in enumerate(names):
        w.writerow([name, containers[name], activity[i], " ".join(map(str, sorted(adj[i] - {i})))])
# Local intermediates only. Subsequent steps consume these files independently.
np.savez(root / repo, names=names, history=json.dumps(history), allowed=allow,
         obs=x, expected=mu, ranked=ranked, activity=activity)
metrics = dict(revision=rev, units=n, files=len(paths), commits=sum(map(len, history.values())),
               sizes=dict(sorted(caps.items())), quarters=[min(history), max(history)], hypotheses=len(p),
               significant=int(sig.sum()), same=int((sig & same).sum()),
               connected=int((sig & ~same & linked).sum()), remaining=len(ranked),
               parse_errors=parse_errors, unresolved_references=sum(unresolved.values()),
               seconds=time.perf_counter()-start, peak_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
assert metrics["significant"] == metrics["same"] + metrics["connected"] + len(ranked)
(out / "baseline.json").write_text(json.dumps(metrics, indent=2)+"\n")
print(metrics)
