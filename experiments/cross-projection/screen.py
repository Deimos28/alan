"""Deployment/client screen independent of the call recognizers. See selection.csv."""

import csv
import os
import re
import subprocess
from pathlib import Path

tip = Path("tip.txt").read_text().strip()


def git(*args):
    return subprocess.check_output(["git", "-C", os.environ["DEMO"], *args]).decode().strip()


log = git("log", "--first-parent", "--format=%H %s", tip).splitlines()
# Selected after inspecting the hits. Never use titles as proof of interaction.
chosen = [3934, 3455, 2663, 457, 370]
hits = {}
for entry in log:
    sha, title = entry.split(" ", 1)
    if not (m := re.search(r"(?:\(#|Merge pull request #)(\d+)", title)):
        continue
    hits[sha] = int(m[1])

patch = git(
    "log",
    "--first-parent",
    "--format=@@%H",
    "-p",
    "-U0",
    tip,
    "--",
    "*compose*.y*ml",
    "src/*/Cargo.toml",
    "src/*/Dockerfile",
)
candidates = {}
for line in patch.splitlines():
    if re.fullmatch(r"@@[0-9a-f]{40}", line):
        sha = line[2:]
    elif sha not in hits:
        continue
    elif line.startswith("diff --git "):
        file = line.split(" b/")[-1]
    elif line.startswith("+++ b/src/") and file.endswith("/Dockerfile"):
        if not git("ls-tree", sha + "^", file):
            candidates.setdefault(sha, set()).add(file)
    elif re.search(
        r"^\+\s*(?:-\s*(?:AD|ACCOUNTING|AGENT|APPLICATION|MCP|CART|CHECKOUT|CURRENCY|EMAIL|FRAUD_DETECTION|KAFKA|LLM|PAYMENT|PRODUCT_CATALOG|PRODUCT_REVIEWS|QUOTE|RECOMMENDATION|SHIPPING)(?:_SERVICE)?_(?:ADDR|ENDPOINT|BASE_URL)\b|reqwest\s*=)",
        line,
    ):
        if sha in hits:
            candidates.setdefault(sha, set()).add(file)
    if sha in hits and hits[sha] == 370 and sha in candidates:
        break
with open("results/screen.csv", "w") as f, open("results/revisions.csv", "w") as refs:
    w = csv.writer(f)
    r = csv.writer(refs)
    w.writerow(["pr", "integrated", "screen_hits"])
    r.writerow(["pr", "base", "head", "fork", "integrated"])
    for sha, paths in candidates.items():
        pr = hits[sha]
        w.writerow([pr, sha, " ".join(sorted(paths))])
        if pr in chosen:
            base = git("rev-parse", sha + "^")
            head = git("rev-parse", f"refs/heads/p{pr}")
            r.writerow([pr, base, head, git("merge-base", base, head), sha])
print(
    "first parent commits",
    len(log),
    "numbered commits",
    len(hits),
    "unique numbers",
    len(set(hits.values())),
    "numbered to stop",
    list(hits.values()).index(370) + 1,
    "hits",
    len(candidates),
)
