"""Step 1b. Direct import / include edges between production units.

  python3 02_imports.py <clone> <name> <cpp|python> <root>

Source files are read as text (C/C++: #include lines; Python: parsed with
`ast`, never imported or run). Writes out/<name>/edges.csv (src, dst).
"""
import ast, csv, os, re, sys

clone, name, lang, root = sys.argv[1:5]
root = root.rstrip("/")
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", name)

unit_files, container = {}, {}
for r in csv.DictReader(open(os.path.join(out, "units.csv"))):
    unit_files[r["unit"]] = r["files"].split(";")
    container[r["unit"]] = r["container"]
file_unit = {f: u for u, fs in unit_files.items() for f in fs}
read = lambda f: open(os.path.join(clone, f), encoding="utf-8", errors="replace").read()

edges, unresolved, parse_errors = set(), 0, 0

if lang == "cpp":
    by_base = {}
    for f, u in file_unit.items():
        by_base.setdefault(os.path.basename(f), set()).add(u)
    inc = re.compile(r'^\s*#\s*include\s*[<"]([^>"]+)[>"]', re.M)
    for f, u in file_unit.items():
        for target in inc.findall(read(f)):
            cands = by_base.get(os.path.basename(target), set())
            # an ambiguous header name resolves to the same container if possible
            same = {c for c in cands if container[c] == container[u]}
            for v in (same or cands):
                if v != u:
                    edges.add((u, v))
            unresolved += not cands
else:
    pkg = os.path.basename(root)
    def module_file(dotted):
        """File of module `pkg.a.b`, or None."""
        parts = dotted.split(".")
        if parts[0] != pkg:
            return None
        base = "/".join([root] + parts[1:])
        for cand in (base + ".py", base + "/__init__.py"):
            if cand in file_unit:
                return cand
        return None
    for f, u in file_unit.items():
        try:
            tree = ast.parse(read(f))
        except SyntaxError:
            parse_errors += 1
            continue
        here = [pkg] + f[len(root) + 1:].split("/")[:-1]  # package of this file
        targets = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                targets += [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = here[: len(here) - node.level + 1] if node.level else []
                mod = ".".join(base + ([node.module] if node.module else []))
                targets.append(mod)
                targets += [f"{mod}.{a.name}" for a in node.names]  # `from pkg import submodule`
        for t in targets:
            g = module_file(t)
            if g and file_unit[g] != u:
                edges.add((u, file_unit[g]))

with open(os.path.join(out, "edges.csv"), "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["src", "dst"])
    w.writerows(sorted(edges))
print(f"{name}: direct edges={len(edges)} units with an edge={len({x for e in edges for x in e})}/{len(unit_files)} "
      f"includes outside the unit set={unresolved} parse errors={parse_errors}")
