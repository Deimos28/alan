"""Coordinator checks. These do not certify reviewer process isolation."""
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

root = Path(__file__).resolve().parent
deck = root / "private/delivery"
subject = Path(sys.argv[1]).resolve()
key = json.loads((deck / "assignments.json").read_bytes())
rows = json.loads((root / "revisions.json").read_bytes())
pins = {x["pr"]: x for x in json.loads((root / "evidence.json").read_bytes())}
status = json.loads((deck / "status.json").read_bytes())


def check(ok, label):
    if not ok:
        raise ValueError(label)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


check(sha(deck / "assignments.json") == status["assignment_sha256"], "key")
check(sorted(x["id"] for x in key) == status["prepared_ids"], "ids")
check(len(set(status["prepared_ids"])) == 170, "unique")
check(Counter((x["stage"], x["pr"], x["arm"], x["repetition"]) for x in key)
      == Counter((1 if n in [3455, 370] else 2, n, a, r)
                 for n in pins for a in ("ABCDE" if pins[n]["report_bytes"] else "ABD")
                 for r in range(1, 6)), "unbalanced cells")
check([(x["stage"], x["order"]) for x in key] ==
      [(s, i+1) for s, count in [(1, 50), (2, 120)] for i in range(count)], "order")
check(not any(p.is_symlink() for p in deck.rglob("*")), "filesystem link")
check(json.loads((deck / "evidence.json").read_bytes()) == list(pins.values()), "evidence")

for x in key:
    a, n, name = x["arm"], x["pr"], x["id"]
    task = ("Review this pull request for correctness and potential regressions. "
            "List each concern with the files and lines that support it.")
    if a in ("D", "E"):
        task += " For every interface this change introduces or starts using, read both ends."
    check((deck / "prompts" / name).read_bytes() == task.encode(), "prompt")
    path = deck / "packets" / (name + ".tar.gz")
    category = {"A": "A", "B": "BD", "C": "CE", "D": "BD", "E": "CE"}[a]
    check(sha(path) == pins[n]["archives"][category], "archive")
    with tarfile.open(path) as tar:
        manifest = tar.getmembers()
        names = {m.name for m in manifest}
        want = {"change.diff"}
        if a != "A":
            listing = subprocess.check_output(["git", "-C", subject, "ls-tree",
                                               "-rz", "--name-only", pins[n]["tree"]])
            want.update("tree/" + f.decode() for f in listing.split(b"\0")[:-1])
        if a in ("C", "E"):
            want.add("supplementary.md")
        check(names == want and len(names) == len(manifest), "allowlist")
        check(all(m.isreg() and not m.linkname and m.mode == 0o444 for m in manifest), "mode")

print("170 unique packets and prompts checked. 34 cells x 5. No links or extra entries.")
# Write only into a disposable index and object directory. No checkout or hooks.
for row in rows:
    n = row["pr"]
    oid = next(x["id"] for x in key if x["pr"] == n and x["arm"] == "A")
    with tarfile.open(deck / "packets" / (oid + ".tar.gz")) as tar:
        diff = tar.extractfile("change.diff").read()
    with tempfile.TemporaryDirectory(dir=deck) as tmp:
        env = dict(os.environ, GIT_INDEX_FILE=tmp + "/index", GIT_OBJECT_DIRECTORY=tmp,
                   GIT_ALTERNATE_OBJECT_DIRECTORIES=str(subject / ".git/objects"))
        cmd = ["git", "-C", subject, "-c", "core.hooksPath=/dev/null"]
        subprocess.run(cmd + ["read-tree", row["base"]], env=env, check=True)
        subprocess.run(cmd + ["apply", "--cached", "--whitespace=nowarn"],
                       env=env, input=diff, check=True)
        tree = subprocess.check_output(cmd + ["write-tree"], env=env).decode().strip()
        check(tree == pins[n]["tree"], n)
        print(n, "applied tree", tree)
