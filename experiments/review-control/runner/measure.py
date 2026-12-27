"""Attention and cost measurements from tool traces. Coordinator-only, run after scoring is committed.

  python3 measure.py > ../measurements.json
"""
import json
import re
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DECK = ROOT / "private" / "delivery"
RUNS = ROOT / "private" / "runs"
COUNTERPART = {3455: ("tree/src/frontend/pages/api/cart.ts", range(16, 18)),
               370: ("tree/src/quoteservice/app/routes.php", range(21, 23))}
CHANGED = {3455: "tree/src/shared/tools.py",
           370: "tree/src/shippingservice/src/shipping_service/quote.rs"}
LINE = re.compile(r"^\s*(\d+)\u2192", re.M)
GREP = re.compile(r"^(\S+?):(\d+)[:-]", re.M)


def diff_names(pr, cache={}):
    if pr not in cache:
        rid = next(s["id"] for s in KEY if s["pr"] == pr and s["arm"] == "A")
        with tarfile.open(DECK / "packets" / f"{rid}.tar.gz") as tar:
            text = tar.extractfile("change.diff").read().decode("utf-8", "replace")
        cache[pr] = {"tree/" + p for m in re.finditer(r"^diff --git a/(\S+) b/(\S+)$", text, re.M)
                     for p in m.groups()}
    return cache[pr]


def text_of(content):
    if isinstance(content, list):
        return "\n".join(c.get("text", "") for c in content if isinstance(c, dict))
    return content or ""


def rel(path, cwd):
    path = path.replace(cwd.rstrip("/") + "/", "")
    return path[2:] if path.startswith("./") else path


def measure(slot):
    rid, pr = slot["id"], slot["pr"]
    closed = json.loads((RUNS / rid / "closed.json").read_text())
    n = closed["attempts"]
    meta = json.loads((RUNS / rid / f"attempt{n}.meta.json").read_text())
    rows = [json.loads(l) for l in open(RUNS / rid / f"attempt{n}.jsonl")]
    events = [(r["ms"], json.loads(r["line"])) for r in rows if r["line"].startswith("{")]
    init = next((e for _, e in events if e.get("subtype") == "init"), {})
    cwd = init.get("cwd", "")
    res = next((e for _, e in reversed(events) if e["type"] == "result"), {})
    calls, order = {}, 0
    for ms, e in events:
        if e["type"] == "assistant":
            for c in e["message"]["content"]:
                if c["type"] == "tool_use":
                    order += 1
                    calls[c["id"]] = dict(n=order, name=c["name"], input=c["input"])
    returned = {}     # path -> set of returned line numbers (None = content without numbers)
    first = {}
    for ms, e in events:
        if e["type"] != "user" or not isinstance(e["message"]["content"], list):
            continue
        for c in e["message"]["content"]:
            call = calls.get(c.get("tool_use_id"))
            if not call or c.get("is_error"):
                continue
            body = text_of(c.get("content"))
            hits = {}
            if call["name"] == "Read":
                lines = {int(x) for x in LINE.findall(body)}
                if lines:
                    hits[rel(call["input"].get("file_path", ""), cwd)] = lines
            elif call["name"] == "Grep" and call["input"].get("output_mode") == "content":
                for p, ln in GREP.findall(body):
                    hits.setdefault(rel(p, cwd), set()).add(int(ln))
            for p, lines in hits.items():
                returned.setdefault(p, set()).update(lines)
                for line in lines:
                    first.setdefault((p, line), (call["n"], ms))
    files = {p for p in returned if p.startswith("tree/") or p in ("change.diff", "supplementary.md")}
    tree_files = {p for p in files if p.startswith("tree/")}
    usage = res.get("usage") or {}
    m = dict(id=rid, status=closed["status"],
             input_tokens=sum(usage.get(k) or 0 for k in ("input_tokens", "cache_creation_input_tokens",
                                                          "cache_read_input_tokens")) if usage else None,
             report_tokens=None, output_tokens=usage.get("output_tokens"), reasoning_tokens=None,
             tool_calls=order, elapsed_ms=meta["elapsed_ms"], files=len(tree_files),
             outside_files=len(tree_files - diff_names(pr)), counterpart_ms=None, counterpart_call=None,
             exhausted=bool(meta["timed_out"] or res.get("subtype") in ("error_max_turns", "error_max_budget_usd")),
             counterpart_file=None, counterpart_lines=None, both_ends=None,
             report_read="supplementary.md" in returned,
             report_chars=None, cost_usd=res.get("total_cost_usd"), turns=res.get("num_turns"),
             subtype=res.get("subtype"), attempts=n, model=init.get("model"),
             sleep_affected=slot["stage"] == 1 and slot["order"] >= 44)   # EXECUTION.md: host slept 18:20-19:27
    if m["sleep_affected"]:
        m["elapsed_ms"] = m["counterpart_ms"] = None   # monotonic time across sleep is not comparable
    if pr in COUNTERPART:
        path, span = COUNTERPART[pr]
        seen = [first[(path, l)] for l in span if (path, l) in first]
        m.update(counterpart_file=path in returned, counterpart_lines=len(seen) == len(span))
        if seen:
            m.update(counterpart_call=min(seen)[0],
                     counterpart_ms=None if m["sleep_affected"] else min(seen)[1])
        m["both_ends"] = m["counterpart_lines"] and ("change.diff" in returned or CHANGED[pr] in returned)
    if slot["arm"] == "A":   # no tree exists, so the counterpart cannot be inspected by design
        m.update(counterpart_file=None, counterpart_lines=None, both_ends=None,
                 counterpart_call=None, counterpart_ms=None)
    return m


if __name__ == "__main__":
    KEY = json.loads((DECK / "assignments.json").read_text())
    out = {}
    for slot in KEY:
        done = (RUNS / slot["id"] / "closed.json").exists()
        out[slot["id"]] = measure(slot) if done else dict(id=slot["id"], status="not_run")
    json.dump(out, sys.stdout, indent=1)
