"""Step 1a. Units and commit membership from git history.

  python3 01_history.py <clone> <name> <cpp|python> <root>

Reads `git ls-files` and `git log` only; nothing in the clone is executed.
Writes out/<name>/units.csv (unit, container, file) and
out/<name>/touches.csv (commit, author_date, unit) for non-merge commits,
using file paths as they are at HEAD (no rename following).
"""
import csv, os, subprocess, sys

clone, name, lang, root = sys.argv[1:5]
root = root.rstrip("/") + "/"
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", name)
os.makedirs(out, exist_ok=True)
git = lambda *a: subprocess.run(["git", "-C", clone, *a], check=True, capture_output=True, text=True, errors="replace").stdout

EXT = {"cpp": (".hpp", ".h", ".cpp", ".c", ".cc", ".hh"), "python": (".py",)}[lang]

def is_test(path):
    # Test code: any directory or file name containing "test".
    return any("test" in part.lower() for part in path.split("/"))

def unit_of(path):
    """(unit, container) or None."""
    if not path.startswith(root) or not path.endswith(EXT) or is_test(path):
        return None
    rel = path[len(root):].split("/")
    container = rel[0] if len(rel) > 1 else "(root)"
    if lang == "cpp":
        # header and source of the same name in one module are one unit
        stem = os.path.splitext(rel[-1])[0]
        return f"{container}/{stem}", container
    return "/".join(rel), container

units = {}
file_unit = {}
for f in git("ls-files").splitlines():
    u = unit_of(f)
    if u:
        file_unit[f] = u[0]
        units.setdefault(u[0], (u[1], []))[1].append(f)

with open(os.path.join(out, "units.csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["unit", "container", "files"])
    for u, (c, files) in sorted(units.items()):
        w.writerow([u, c, ";".join(files)])

shallow = set(git("rev-parse", "--is-shallow-repository").split()) == {"true"}
boundary = set()
if shallow:
    boundary = set(open(os.path.join(git("rev-parse", "--git-dir").strip(), "shallow")).read().split())

log = git("log", "--no-merges", "--no-renames", "--name-only", "--format=@%H %at", "HEAD")
rows, commit, n_commits = [], None, 0
for line in log.splitlines():
    if line.startswith("@"):
        h, at = line[1:].split()
        commit = None if h in boundary else (h, int(at))
        n_commits += commit is not None
        seen = set()
    elif line and commit:
        u = file_unit.get(line)
        if u and u not in seen:
            seen.add(u)
            rows.append((commit[0], commit[1], u))

with open(os.path.join(out, "touches.csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["commit", "author_time", "unit"])
    w.writerows(rows)

print(f"{name}: revision {git('rev-parse', 'HEAD').strip()} shallow={shallow} boundary_dropped={len(boundary)}")
print(f"{name}: units={len(units)} files={len(file_unit)} containers={len({c for c, _ in units.values()})}")
print(f"{name}: non-merge commits={n_commits} commits touching >=1 unit={len({r[0] for r in rows})} touches={len(rows)}")
