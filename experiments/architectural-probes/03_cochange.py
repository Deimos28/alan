"""Step 1c. Baseline: significant and unexplained co-change pairs.

  python3 03_cochange.py <name> [touches.csv]

Reads out/<name>/{units,touches,edges}.csv. Writes out/<name>/ranked.csv
(every pair with at least one common commit, ranked by p-value) and prints
the counts quoted in the report. An alternative touches file can be given
(used by the controls).
"""
import csv, math, os, sys, time
from collections import Counter, defaultdict
from itertools import combinations

MAX_UNITS = 20      # commits touching more units are ignored
ALPHA = 0.05        # Benjamini-Hochberg level, over ALL unit pairs

name = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", name)
touches_file = sys.argv[2] if len(sys.argv) > 2 else os.path.join(out, "touches.csv")
tag = "" if len(sys.argv) <= 2 else "." + os.path.basename(touches_file).replace(".csv", "")

container = {r["unit"]: r["container"] for r in csv.DictReader(open(os.path.join(out, "units.csv")))}
units = sorted(container)

commit_units, commit_time = defaultdict(set), {}
for r in csv.DictReader(open(touches_file)):
    commit_units[r["commit"]].add(r["unit"])
    commit_time[r["commit"]] = int(r["author_time"])
used = {c: us for c, us in commit_units.items() if len(us) <= MAX_UNITS}

def quarter(t):
    g = time.gmtime(t)
    return (g.tm_year, (g.tm_mon - 1) // 3)

# counts: commits per quarter, unit activity per quarter, pair co-occurrence
N, act, obs = Counter(), defaultdict(Counter), Counter()
for c, us in used.items():
    q = quarter(commit_time[c])
    N[q] += 1
    for u in us:
        act[u][q] += 1
    for a, b in combinations(sorted(us), 2):
        obs[(a, b)] += 1

def expected(a, b):
    return sum(n * act[b][q] / N[q] for q, n in act[a].items() if q in act[b])

def poisson_sf(k, lam):
    """P(X >= k) for X ~ Poisson(lam), summed in log space."""
    if k <= 0:
        return 1.0
    if lam <= 0:
        return 0.0
    total = 0.0
    for i in range(k, k + 400):
        term = math.exp(-lam + i * math.log(lam) - math.lgamma(i + 1))
        total += term
        if term < total * 1e-17:
            break
    return min(total, 1.0)

rows = []
for (a, b), k in obs.items():
    e = expected(a, b)
    rows.append([a, b, k, e, poisson_sf(k, e)])
rows.sort(key=lambda r: (r[4], -r[2], r[0], r[1]))

m = len(units) * (len(units) - 1) // 2          # every pair is a test; unseen pairs have p = 1
n_sig = 0
for i, r in enumerate(rows, 1):
    if r[4] <= ALPHA * i / m:
        n_sig = i

# import paths: directed reachability, either direction
succ = defaultdict(set)
for r in csv.DictReader(open(os.path.join(out, "edges.csv"))):
    succ[r["src"]].add(r["dst"])
reach = {}
for u in units:
    seen, stack = set(), [u]
    while stack:
        for v in succ[stack.pop()]:
            if v not in seen:
                seen.add(v)
                stack.append(v)
    reach[u] = seen

with open(os.path.join(out, f"ranked{tag}.csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["rank", "unit_a", "unit_b", "common_commits", "expected", "p_value", "significant",
                "same_container", "import_path", "unexplained"])
    unexplained = []
    for i, (a, b, k, e, p) in enumerate(rows, 1):
        sig = i <= n_sig
        same = container[a] == container[b]
        path = b in reach[a] or a in reach[b]
        un = sig and not same and not path
        if un:
            unexplained.append((a, b, k, e, p))
        w.writerow([i, a, b, k, f"{e:.4f}", f"{p:.3e}", int(sig), int(same), int(path), int(un)])

sizes = Counter(len(us) for us in used.values())
print(f"{name}{tag}: units={len(units)} commits_touching_units={len(commit_units)} used(<= {MAX_UNITS} units)={len(used)} "
      f"of which touching >=2 units={sum(v for s, v in sizes.items() if s >= 2)} quarters={len(N)}")
print(f"{name}{tag}: pairs_tested={m} pairs_with_common_commit={len(rows)} significant={n_sig} unexplained={len(unexplained)}")
sig_rows = rows[:n_sig]
print(f"{name}{tag}: of significant: same_container={sum(container[a] == container[b] for a, b, *_ in sig_rows)} "
      f"import_path_only={sum(container[a] != container[b] and (b in reach[a] or a in reach[b]) for a, b, *_ in sig_rows)}")
for a, b, k, e, p in unexplained[:10]:
    print(f"  unexplained: {a} | {b} common={k} expected={e:.2f} p={p:.2e}")
