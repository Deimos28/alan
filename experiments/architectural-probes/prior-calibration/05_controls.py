"""Step 3. Negative and positive controls.

  python3 05_controls.py <name>

shuffled  commit membership permuted within each quarter (unit activity and
          commit sizes kept), then the unchanged baseline script is run on it.
          Expect about no significant pairs.
planted   two unrelated units (different containers, no import path, never
          committed together) get 15 extra commits touching exactly those two,
          spread evenly over the history. Expect the pair to be found.
Both are written as alternative touches files and passed to 03_cochange.py.
"""
import csv, os, random, subprocess, sys, time
from collections import defaultdict

name = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, "out", name)
SEEDS, PLANT = (1, 2, 3), 15

rows = list(csv.DictReader(open(os.path.join(out, "touches.csv"))))
container = {r["unit"]: r["container"] for r in csv.DictReader(open(os.path.join(out, "units.csv")))}
commit_units, commit_time = defaultdict(set), {}
for r in rows:
    commit_units[r["commit"]].add(r["unit"]); commit_time[r["commit"]] = int(r["author_time"])

def write(tag, membership, times):
    path = os.path.join(out, f"touches.{tag}.csv")
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh); w.writerow(["commit", "author_time", "unit"])
        for c in sorted(membership):
            for u in sorted(membership[c]):
                w.writerow([c, times[c], u])
    return path

def baseline(path):
    res = subprocess.run([sys.executable, os.path.join(here, "03_cochange.py"), name, path], check=True, capture_output=True, text=True).stdout
    line = [l for l in res.splitlines() if "significant=" in l and "pairs_tested" in l][0]
    return int(line.split("significant=")[1].split()[0]), int(line.split("unexplained=")[1].split()[0])

def quarter(t):
    g = time.gmtime(t); return (g.tm_year, (g.tm_mon - 1) // 3)

# ---- shuffled history ----
for seed in SEEDS:
    rng = random.Random(seed)
    sets = {c: set(us) for c, us in commit_units.items()}
    by_q = defaultdict(list)
    for c in sets: by_q[quarter(commit_time[c])].append(c)
    for q in sorted(by_q):
        cs = by_q[q]
        if len(cs) < 2: continue
        for _ in range(20 * len(cs)):
            i, j = rng.sample(cs, 2)
            a, b = sets[i] - sets[j], sets[j] - sets[i]
            if not a or not b: continue
            pool = sorted(a | b); rng.shuffle(pool)
            common = sets[i] & sets[j]
            sets[i] = common | set(pool[: len(a)]); sets[j] = common | set(pool[len(a):])
    assert all(len(sets[c]) == len(commit_units[c]) for c in sets)
    sig, un = baseline(write(f"shuffled{seed}", sets, commit_time))
    print(f"{name}: shuffled history seed {seed}: significant={sig} unexplained={un}")

# ---- planted pair ----
succ = defaultdict(set)
for r in csv.DictReader(open(os.path.join(out, "edges.csv"))): succ[r["src"]].add(r["dst"])
def reach(u):
    seen, stack = set(), [u]
    while stack:
        for v in succ[stack.pop()]:
            if v not in seen: seen.add(v); stack.append(v)
    return seen
activity = defaultdict(int)
for us in commit_units.values():
    for u in us: activity[u] += 1
together = {(a, b) for us in commit_units.values() for a in us for b in us if a < b}
t0, t1 = min(commit_time.values()), max(commit_time.values())
for seed in SEEDS:
    rng = random.Random(100 + seed)
    while True:
        a, b = sorted(rng.sample(sorted(container), 2))
        if container[a] != container[b] and (a, b) not in together and b not in reach(a) and a not in reach(b):
            break
    membership = {c: set(us) for c, us in commit_units.items()}
    times = dict(commit_time)
    for k in range(PLANT):
        c = f"planted{k:02d}"
        membership[c] = {a, b}; times[c] = int(t0 + (t1 - t0) * (k + 0.5) / PLANT)
    path = write(f"planted{seed}", membership, times)
    sig, un = baseline(path)
    ranked = list(csv.DictReader(open(os.path.join(out, f"ranked.touches.planted{seed}.csv"))))
    hit = [r for r in ranked if (r["unit_a"], r["unit_b"]) == (a, b)][0]
    un_rank = [r for r in ranked if r["unexplained"] == "1"].index(hit) + 1 if hit["unexplained"] == "1" else None
    print(f"{name}: planted seed {seed}: {a} | {b} (prior commits {activity[a]} and {activity[b]}): common={hit['common_commits']} "
          f"expected={hit['expected']} p={hit['p_value']} significant={hit['significant']} unexplained={hit['unexplained']} "
          f"rank among unexplained={un_rank} (run: significant={sig} unexplained={un})")
