"""Self-check of the registered retry rule against saved traces (coordinator-only, needs private/runs)."""
import glob
import json
from run import RUNS, infrastructure


def trace(prefix, attempt=1):
    d = glob.glob(str(RUNS / (prefix + "*")))[0]
    meta = json.load(open(f"{d}/attempt{attempt}.meta.json"))
    return meta, [json.loads(l) for l in open(f"{d}/attempt{attempt}.jsonl")]


assert infrastructure(*trace("7b69db"))          # 1-second 401, no model turn: retry allowed
assert not infrastructure(*trace("425892"))      # 401 after 37 model turns: no retry
assert not infrastructure(*trace("ce1217"))      # ordinary completed review
print("infrastructure rule ok")
