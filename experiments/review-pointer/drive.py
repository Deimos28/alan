"""Experiment 9 coordinator. Reuses Experiment 8's runner, scorer and measurement code unmodified
(imported from ../review-control/runner) and only redirects their paths. Never show to a reviewer.

  python3 drive.py probe
  python3 drive.py firstpass          one T pointer pass per report PR, saved under pointers/T/
  python3 drive.py deck               build the 80-slot deck from the committed blocks
  python3 drive.py review             run every unclosed slot in registered order
  python3 drive.py score | compile | measure
"""
import hashlib
import json
import os
import random
import secrets
import shutil
import sys
import tarfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "review-control"
OLD_DECK = Path("/Users/charly/alan-review-control-private/delivery")
sys.path.insert(0, str(OLD / "runner"))
import run  # noqa: E402  Experiment 8 runner at the recorded commit

run.ROOT = HERE
run.DECK = HERE / "private" / "delivery"
run.RUNS = HERE / "private" / "runs"
run.CLI = "/Users/charly/.local/share/claude/versions/2.1.80"   # the build Experiment 8 used; the symlink has moved on
TASK = ("Review this pull request for correctness and potential regressions. "
        "List each concern with the files and lines that support it.")
FIRST = ("List every interface this change introduces or starts using, with the file and line of both ends. "
         "Do not review the change.")
PRS = (3455, 370, 3934, 2663, 457, 943, 2214, 3568)
REPORT = PRS[:5]
STAGE = 9


def old_packet(pr):
    """The frozen tree+diff packet Experiment 8 gave arm D for this PR, checked against its committed digest."""
    key = json.loads((OLD / "assignments.json").read_text())
    rid = next(s["id"] for s in key if s["pr"] == pr and s["arm"] == "D")
    data = (OLD_DECK / "packets" / f"{rid}.tar.gz").read_bytes()
    # ISOLATION.md: gzip digests come from the rebuilt deck's own record; tree and diff hashes match the committed one
    want = next(e for e in json.loads((OLD_DECK / "evidence.json").read_text()) if e["pr"] == pr)
    pub = next(e for e in json.loads((OLD / "evidence.json").read_text()) if e["pr"] == pr)
    assert hashlib.sha256(data).hexdigest() == want["archives"]["BD"], pr
    assert all(want[k] == pub[k] for k in ("tree", "diff_sha256", "files")), pr
    return data


def firstpass():
    out = HERE / "private" / "firstpass"
    for pr in REPORT:
        dest = out / str(pr)
        if (dest / "result.json").exists():
            continue
        dest.mkdir(parents=True, exist_ok=True)
        ws = run.workspace()
        try:
            (ws / "p.tar.gz").write_bytes(old_packet(pr))
            with tarfile.open(ws / "p.tar.gz") as tar:
                tar.extractall(ws / "w")
            meta, lines = run.invoke(ws, FIRST)
        finally:
            shutil.rmtree(ws, ignore_errors=True)
        with open(dest / "attempt1.jsonl", "w") as f:
            for item in lines:
                f.write(json.dumps(item) + "\n")
        res = run.result_of(lines) or {}
        meta.update(settings=run.SETTINGS, infrastructure=bool(run.infrastructure(meta, lines)))
        (dest / "meta.json").write_text(json.dumps(meta, indent=1))
        (dest / "result.json").write_text(json.dumps(res, indent=1))
        (HERE / "pointers" / "T").mkdir(parents=True, exist_ok=True)
        (HERE / "pointers" / "T" / f"{pr}.firstpass.md").write_text(res.get("result") or "")
        u = res.get("usage") or {}
        print(pr, res.get("subtype"), res.get("num_turns"), res.get("total_cost_usd"),
              sum(u.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")),
              u.get("output_tokens"), meta["elapsed_ms"], flush=True)


def deck():
    run.DECK.mkdir(parents=True, exist_ok=False)
    (run.DECK / "packets").mkdir()
    (run.DECK / "prompts").mkdir()
    slots = [(pr, arm, rep) for pr in PRS for arm in "PT" for rep in range(1, 6)]
    random.Random(81109).shuffle(slots)
    key = [dict(stage=STAGE, order=i, pr=pr, arm=arm, repetition=rep, id=secrets.token_hex(16))
           for i, (pr, arm, rep) in enumerate(slots, 1)]
    for s in key:
        block = (HERE / "pointers" / s["arm"] / f"{s['pr']}.txt").read_text().strip()
        (run.DECK / "prompts" / s["id"]).write_text(TASK + "\n\n" + block)
        path = run.DECK / "packets" / f"{s['id']}.tar.gz"
        path.write_bytes(old_packet(s["pr"]))
        path.chmod(0o400)
    (HERE / "packets.json").write_text(json.dumps(
        {str(pr): hashlib.sha256(old_packet(pr)).hexdigest() for pr in PRS}, indent=1) + "\n")
    (run.DECK / "assignments.json").write_text(json.dumps(key, indent=2) + "\n")
    status = dict(assignment_sha256=hashlib.sha256((run.DECK / "assignments.json").read_bytes()).hexdigest(),
                  planned=len(key), prepared_ids=sorted(s["id"] for s in key))
    (HERE / "status.json").write_text(json.dumps(status, indent=2) + "\n")
    print(status["assignment_sha256"], len(key))


def key():
    return json.loads((run.DECK / "assignments.json").read_text())


def review():
    if not run.probe():
        sys.exit("isolation probe failed: not started")
    with ThreadPoolExecutor(run.SETTINGS["workers"]) as pool:
        list(pool.map(run.review, sorted(key(), key=lambda s: s["order"])))


def score(cmd):
    import score as sc   # binds the redirected ROOT, DECK and RUNS
    sc.KEY = [dict(s, arm="B") for s in key()]   # the scorer only uses arm to pick a tree+diff packet
    if cmd == "compile":
        return sc.compile_scores()
    slots = [s for s in key()
             if json.loads((run.RUNS / s["id"] / "closed.json").read_text())["status"] == "reviewed"]
    random.Random(80417 + STAGE).shuffle(slots)
    sc.SCORES.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(run.SETTINGS["workers"]) as pool:
        list(pool.map(sc.safe, slots))


def measure():
    import measure as m
    m.ROOT, m.DECK, m.RUNS = HERE, run.DECK, run.RUNS
    slots = key()
    m.KEY = slots + [dict(pr=pr, arm="A", id=next(s["id"] for s in slots if s["pr"] == pr)) for pr in PRS]
    out = {s["id"]: m.measure(s) if (run.RUNS / s["id"] / "closed.json").exists()
           else dict(id=s["id"], status="not_run") for s in slots}
    (HERE / "measurements.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    os.umask(0o077)
    cmd = sys.argv[1]
    if cmd == "probe":
        sys.exit(0 if run.probe() else 1)
    {"firstpass": firstpass, "deck": deck, "review": review, "measure": measure,
     "score": lambda: score("score"), "compile": lambda: score("compile")}[cmd]()
