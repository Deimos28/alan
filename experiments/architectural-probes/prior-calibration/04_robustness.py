"""Step 2. Robustness of the baseline, calibration repositories only.

  python3 04_robustness.py <name>

Variants:
  perm    second null model: within each quarter, commit membership is
          permuted keeping every unit's activity and every commit's size
          (curveball trades). Empirical p = (1 + #perm >= observed) / (R + 1).
  cap10   baseline restricted to commits touching at most 10 units.
  wsize   each commit weighs 1/size; z-score against the permutation null.
  ranks   among pairs with no shared container and no import path
          ("eligible"), rank by p-value, by excess (observed - expected) and
          by ratio (observed / expected, at least 5 common commits).
Writes out/<name>/robustness.csv (one row per eligible pair).
"""
import csv, math, os, random, sys, time
from collections import Counter, defaultdict
import numpy as np

MAX_UNITS, CAP, ALPHA, R, SEED, MIN_COMMON = 20, 10, 0.05, 500, 20261226, 5
name = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", name)
rng = random.Random(SEED)

container = {r["unit"]: r["container"] for r in csv.DictReader(open(os.path.join(out, "units.csv")))}
units = sorted(container)
idx = {u: i for i, u in enumerate(units)}
U = len(units)
commit_units, commit_time = defaultdict(set), {}
for r in csv.DictReader(open(os.path.join(out, "touches.csv"))):
    commit_units[r["commit"]].add(idx[r["unit"]])
    commit_time[r["commit"]] = int(r["author_time"])
commits = sorted(c for c, us in commit_units.items() if len(us) <= MAX_UNITS)
def quarter(t):
    g = time.gmtime(t)
    return (g.tm_year, (g.tm_mon - 1) // 3)
quarters = sorted({quarter(commit_time[c]) for c in commits})
qi = {q: i for i, q in enumerate(quarters)}
cq = np.array([qi[quarter(commit_time[c])] for c in commits])
member = [set(commit_units[c]) for c in commits]
size = np.array([len(s) for s in member])

def matrix(sets):
    M = np.zeros((len(sets), U), dtype=np.float64)
    for i, s in enumerate(sets):
        M[i, list(s)] = 1
    return M

def poisson_sf(k, lam):
    if k <= 0: return 1.0
    if lam <= 0: return 0.0
    total = 0.0
    for i in range(int(k), int(k) + 400):
        term = math.exp(-lam + i * math.log(lam) - math.lgamma(i + 1))
        total += term
        if term < total * 1e-17: break
    return min(total, 1.0)

def analytic(M, quarter_of):
    """observed counts, expected counts, p-values, BH-significant mask."""
    obs = M.T @ M
    exp = np.zeros((U, U))
    for q in range(len(quarters)):
        rows = M[quarter_of == q]
        if len(rows):
            n = rows.sum(axis=0)
            exp += np.outer(n, n) / len(rows)
    iu = np.triu_indices(U, 1)
    o, e = obs[iu], exp[iu]
    p = np.ones(len(o))
    for j in np.nonzero(o)[0]:
        p[j] = poisson_sf(o[j], e[j])
    order = np.argsort(p, kind="stable")
    thresh = ALPHA * np.arange(1, len(p) + 1) / len(p)
    ok = np.nonzero(p[order] <= thresh)[0]
    sig = np.zeros(len(p), dtype=bool)
    if len(ok):
        sig[order[: ok[-1] + 1]] = True
    return o, e, p, sig

M = matrix(member)
iu = np.triu_indices(U, 1)
o, e, p, sig = analytic(M, cq)

# eligibility: different container and no import path in either direction
succ = defaultdict(set)
for r in csv.DictReader(open(os.path.join(out, "edges.csv"))):
    succ[idx[r["src"]]].add(idx[r["dst"]])
reach = np.zeros((U, U), dtype=bool)
for u in range(U):
    seen, stack = set(), [u]
    while stack:
        for v in succ[stack.pop()]:
            if v not in seen:
                seen.add(v); stack.append(v)
    reach[u, list(seen)] = True
cont = np.array([container[u] for u in units])
eligible = (cont[iu[0]] != cont[iu[1]]) & ~reach[iu] & ~reach[iu[1], iu[0]]

# ---- cap10 ----
keep = size <= CAP
o10, e10, p10, sig10 = analytic(M[keep], cq[keep])

# ---- permutation null (also gives the 1/size statistic its reference) ----
w = 1.0 / size
wobs = ((M * w[:, None]).T @ M)[iu]
by_q = [np.nonzero(cq == q)[0] for q in range(len(quarters))]
sets = [set(s) for s in member]
def trade(passes):
    for rows in by_q:
        if len(rows) < 2: continue
        for _ in range(passes * len(rows)):
            i, j = rng.sample(list(rows), 2)
            a, b = sets[i] - sets[j], sets[j] - sets[i]
            if not a or not b: continue
            pool = list(a | b); rng.shuffle(pool)
            common = sets[i] & sets[j]
            sets[i] = common | set(pool[: len(a)]); sets[j] = common | set(pool[len(a):])
trade(10)
ge = np.zeros(len(o)); s1 = np.zeros(len(o)); ws1 = np.zeros(len(o)); ws2 = np.zeros(len(o)); wge = np.zeros(len(o))
perm_sig = []
for r in range(R):
    trade(3)
    P = matrix(sets)
    assert (P.sum(axis=1) == size).all() and (P.sum(axis=0) == M.sum(axis=0)).all()
    c = (P.T @ P)[iu]
    ge += c >= o; s1 += c
    wc = ((P * w[:, None]).T @ P)[iu]
    ws1 += wc; ws2 += wc * wc; wge += wc >= wobs - 1e-12
    if r < 20:   # the baseline run on shuffled history (negative control)
        perm_sig.append(int(analytic(P, cq)[3].sum()))
perm_p = (1 + ge) / (R + 1)
perm_mean = s1 / R
wmean = ws1 / R
wsd = np.sqrt(np.maximum(ws2 / R - wmean ** 2, 1e-12))
wz = (wobs - wmean) / wsd
wperm_p = (1 + wge) / (R + 1)

label = lambda j: f"{units[iu[0][j]]} | {units[iu[1][j]]}"
el = np.nonzero(eligible & (o > 0))[0]
rank_p = sorted(el, key=lambda j: (p[j], -o[j]))
rank_excess = sorted(el, key=lambda j: -(o[j] - e[j]))
rank_ratio = sorted([j for j in el if o[j] >= MIN_COMMON], key=lambda j: -(o[j] / e[j]))
rank_cap = sorted([j for j in el if o10[j] > 0], key=lambda j: (p10[j], -o10[j]))
rank_w = sorted([j for j in el if o[j] >= 2], key=lambda j: -wz[j])
top5 = rank_p[:5]

with open(os.path.join(out, "robustness.csv"), "w", newline="") as fh:
    wr = csv.writer(fh)
    wr.writerow(["unit_a", "unit_b", "common", "expected", "p", "bh_significant", "perm_mean", "perm_p",
                 "common_cap10", "p_cap10", "bh_significant_cap10", "weighted_common", "weighted_z", "weighted_perm_p",
                 "rank_p", "rank_excess", "rank_ratio_min5", "rank_cap10", "rank_weighted"])
    pos = lambda lst: {j: i + 1 for i, j in enumerate(lst)}
    rp, re_, rr, rc, rw = pos(rank_p), pos(rank_excess), pos(rank_ratio), pos(rank_cap), pos(rank_w)
    for j in rank_p:
        wr.writerow([units[iu[0][j]], units[iu[1][j]], int(o[j]), f"{e[j]:.4f}", f"{p[j]:.3e}", int(sig[j]), f"{perm_mean[j]:.4f}",
                     f"{perm_p[j]:.4f}", int(o10[j]), f"{p10[j]:.3e}", int(sig10[j]), f"{wobs[j]:.4f}", f"{wz[j]:.2f}", f"{wperm_p[j]:.4f}",
                     rp[j], re_[j], rr.get(j, ""), rc.get(j, ""), rw.get(j, "")])

floor = 1 / (R + 1)
print(f"{name}: baseline significant={int(sig.sum())} unexplained={int((sig & eligible).sum())} eligible pairs with a common commit={len(el)}")
print(f"{name}: perm null R={R}: baseline-significant pairs at the empirical floor p={floor:.4f}: {int((perm_p[sig] <= floor).sum())}/{int(sig.sum())}; "
      f"with perm_p<=0.01: {int((perm_p[sig] <= 0.01).sum())}; unexplained at floor: {int((perm_p[sig & eligible] <= floor).sum())}/{int((sig & eligible).sum())}")
print(f"{name}: perm mean vs analytic expected over significant pairs: median ratio {np.median(perm_mean[sig] / e[sig]):.2f}")
print(f"{name}: shuffled history, baseline rerun on 20 permutations: significant pairs per run {perm_sig} (mean {np.mean(perm_sig):.2f})")
print(f"{name}: cap{CAP}: commits used={int(keep.sum())}/{len(commits)} significant={int(sig10.sum())} unexplained={int((sig10 & eligible).sum())}")
print(f"{name}: top five eligible pairs by baseline p-value, and where each variant puts them:")
for j in top5:
    print(f"  {label(j)}: common={int(o[j])} exp={e[j]:.2f} p={p[j]:.1e} BH={'yes' if sig[j] else 'no'} | perm_p={perm_p[j]:.4f} perm_mean={perm_mean[j]:.2f} "
          f"| cap10: common={int(o10[j])} rank={rc.get(j, '-')} BH={'yes' if sig10[j] else 'no'} | 1/size: z={wz[j]:.1f} rank={rw.get(j, '-')} perm_p={wperm_p[j]:.4f} "
          f"| rank by excess={re_[j]} by ratio(>=5)={rr.get(j, '-')}")
for title, lst in (("excess", rank_excess), (f"ratio (>= {MIN_COMMON} common)", rank_ratio), (f"cap{CAP} p-value", rank_cap), ("1/size z", rank_w)):
    print(f"{name}: top five by {title}: " + "; ".join(f"{label(j)}{'*' if j in top5 else ''}" for j in lst[:5]))
    print(f"{name}:   of baseline top five, in this top five: {len(set(lst[:5]) & set(top5))}")
