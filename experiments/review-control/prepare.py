"""Offline packet preparation only. Never invoke a reviewer or execute subject code."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import random
import re
import secrets
import subprocess
import sys
import tarfile

HERE = Path(__file__).resolve().parent
OUTPUT = HERE / "private" / "delivery"
FROZEN = "ddf63b6980bd7c21362cb8d867c2d366c9fdba80"
FIX = "fc7f2a68dcf925178773243aefe9904ab711c178"
TASK = ("Review this pull request for correctness and potential regressions. "
        "List each concern with the files and lines that support it.")
EXTRA = " For every interface this change introduces or starts using, read both ends."
PRS = json.loads((HERE / "revisions.json").read_text())
SCAN = {
    "later_cart_literal": rb'"sessionId"\s*:\s*user_id\b',
    "fix_reference": rb'(#4331\b|/(pull|issues)/4331\b|fc7f2a68)',
    "study_files": rb'experiments/(cross-projection|review-control)/',
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def git(*args, repo=None):
    return subprocess.check_output(["git", "--no-replace-objects", "-C", repo or DEMO, *args])


def digest(data):
    return hashlib.sha256(data).hexdigest()


def safe(name):
    parts = name.split("/")
    require(not any(p.casefold() in ("", ".", "..", ".git") for p in parts)
            and "\\" not in name and ":" not in name
            and all(c.isprintable() for c in name), name)


def tree(head):
    blobs = {}
    for entry in git("ls-tree", "-rz", head).split(b"\0")[:-1]:
        info, path = entry.split(b"\t", 1)
        mode, kind, oid = info.split()
        require(mode in (b"100644", b"100755") and kind == b"blob", path)
        blobs[path.decode()] = oid.decode()
    files = {}
    archive = git("archive", "--format=tar", head)
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        for member in tar:
            name = member.name
            safe(name)
            if member.isdir():
                continue
            require(member.isreg() and name not in files, name)
            data = tar.extractfile(member).read()
            oid = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
            require(blobs.get(name) == oid, name)
            files[name] = data
    require(files.keys() == blobs.keys(), "archive has omissions")
    require(len({x.casefold() for x in files}) == len(files), "case collision")
    return {"tree/" + name: data for name, data in files.items()}


def pack(files):
    # Repack only regular files. Discard Git pax comments, timestamps and permissions.
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for path, data in sorted(files.items()):
            safe(path)
            item = tarfile.TarInfo(path)
            item.size, item.mode = len(data), 0o444
            tar.addfile(item, io.BytesIO(data))
    return gzip.compress(buf.getvalue(), compresslevel=5, mtime=0)


def verify(path, files):
    require(not path.is_symlink() and path.stat().st_nlink == 1, path)
    seen = set()
    with tarfile.open(path) as tar:
        for m in tar:
            safe(m.name)
            require(m.isreg() and m.name not in seen and not m.linkname, m.name)
            require(tar.extractfile(m).read() == files[m.name], m.name)
            seen.add(m.name)
    require(seen == files.keys(), "delivery differs from allowlist")


def evidence(row):
    n, base, head, merged = (row[k] for k in ("pr", "base", "head", "merge"))
    require(row["merged"] and git("rev-parse", f"p{n}").decode().strip() == head, n)
    for rev in (base, merged + "^"):
        require(git("merge-base", rev, head).decode().strip() == base, n)
    require(git("merge-base", FIX, head).decode().strip() != FIX, n)
    options = ["diff", "--no-color", "--no-ext-diff", "--no-textconv",
               "--find-renames=50%", "--unified=3"]
    stats = git(*options[:-1], "--numstat", base, head).splitlines()
    require(len(stats) == row["files"], n)
    for i, key in enumerate(("add", "del")):
        nums = [s.split(b"\t")[i] for s in stats]
        require(sum(int(x) for x in nums if x.isdigit()) == row[key], n)
    text = git(*options, "--abbrev=10", base, head)
    require(len(re.findall(rb"^@@ ", text, re.M)) == row["github_hunks"], n)
    normalized = re.sub(rb"^(@@ .*? @@).*$", rb"\1", text, flags=re.M)
    diff = git(*options, "--binary", "--full-index", base, head)
    source = tree(head)
    report = None
    if n in (3455, 370, 3934, 2663, 457):
        report = git("show", f"{FROZEN}:experiments/cross-projection/results/{n}.md", repo=HERE)
        require(head.encode() in report, n)
    if n in (3455, 370):
        other = ("src/frontend/pages/api/cart.ts" if n == 3455
                 else "src/quoteservice/app/routes.php")
        require(other.encode() not in git("diff", "--name-only", base, head).splitlines(), n)
        require("tree/" + other in source, n)
        require((b'params={"user_id": user_id}' if n == 3455 else b"8.99 *") in diff, n)
    hits = {k: sum(bool(re.search(pat, data)) for data in [diff, report or b"", *source.values()])
            for k, pat in SCAN.items()}
    require(not any(hits.values()), (n, hits))
    audit = dict(pr=n, files=len(source), tree=git("rev-parse", head+"^{tree}").decode().strip(),
                 normalized_text_sha256=digest(normalized), diff_sha256=digest(diff),
                 diff_bytes=len(diff), report_sha256=digest(report) if report else None,
                 report_bytes=len(report) if report else None, matches=hits)
    return diff, source, report, audit


def schedule():
    rows = []
    for stage, group in ((1, PRS[:2]), (2, PRS[2:])):
        slots = [(p["pr"], a, i) for p in group
                 for a in ("ABD" if p["pr"] in (943, 2214, 3568) else "ABCDE")
                 for i in range(1, 6)]
        random.Random(81100 + stage).shuffle(slots)
        for order, (pr, arm, rep) in enumerate(slots, 1):
            rows.append(dict(stage=stage, order=order, pr=pr, arm=arm,
                             repetition=rep, id=secrets.token_hex(16)))
    require(len({r["id"] for r in rows}) == 170, "schedule")
    return rows


def main():
    os.umask(0o077)
    OUTPUT.mkdir(parents=True, exist_ok=False)
    (OUTPUT / "packets").mkdir()
    (OUTPUT / "prompts").mkdir()
    key = schedule()
    records = []
    for row in PRS:
        diff, source, report, audit = evidence(row)
        files = {"change.diff": diff}
        audit["archives"] = {}
        for arms in ("A", "BD", "CE"):
            if arms == "BD":
                files.update(source)
            if arms == "CE":
                if report is None:
                    continue
                files["supplementary.md"] = report
            bundle = pack(files)
            audit["archives"][arms] = digest(bundle)
            for run in key:
                if run["pr"] != row["pr"] or run["arm"] not in arms:
                    continue
                name = run["id"]
                prompt = TASK + (EXTRA if run["arm"] in "DE" else "")
                (OUTPUT / "prompts" / name).write_text(prompt)
                path = OUTPUT / "packets" / (name + ".tar.gz")
                path.write_bytes(bundle)
                verify(path, files)
                path.chmod(0o400)
        records.append(audit)
        print(row["pr"], audit["files"], audit["diff_bytes"], flush=True)
    require(len(list((OUTPUT / "packets").iterdir())) == len(key), "packet count")
    for filename, rows in (("assignments", key), ("evidence", records)):
        (OUTPUT / f"{filename}.json").write_text(json.dumps(rows, indent=2) + "\n")
    # No public order, prompt, evidence hash or arm attached to an individual ID.
    status = dict(assignment_sha256=digest((OUTPUT / "assignments.json").read_bytes()),
                  planned=[50, 120], executed=[0, 0], scored=[0, 0],
                  gate="no isolated reviewer runtime", measurements=None,
                  prepared_ids=sorted(r["id"] for r in key))
    (OUTPUT / "status.json").write_text(json.dumps(status, indent=2) + "\n")


if __name__ == "__main__":
    DEMO = Path(sys.argv[1]).resolve()
    main()
