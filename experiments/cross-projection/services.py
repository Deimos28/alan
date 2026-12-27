"""Resolve a reviewed allowlist against Git trees, not a directory census."""

import os
import subprocess
import sys
import duckdb

db = duckdb.connect("facts.duckdb")
languages = dict(
    zip(
        "accounting ad cart checkout currency email fraud-detection frontend kafka load-generator payment product-catalog quote recommendation shipping chatbot agent mcp".split(),
        "C# Java C# Go C++ Ruby Kotlin TypeScript broker Python JavaScript Go PHP Python Rust Python Python Python".split(),
        strict=True,
    )
)
languages.update({"llm": "Python", "product-reviews": "Python"})
for rev in sys.argv[1:]:
    files = (
        subprocess.check_output(["git", "-C", os.environ["DEMO"], "ls-tree", "-r", "--name-only", rev])
        .decode()
        .splitlines()
    )
    for name, lang in languages.items():
        key = name.replace("-", "")
        aliases = {key, key + "service"}
        paths = sorted(
            {
                f.split("/")[1]
                for f in files
                if f.startswith("src/") and f.split("/")[1].lower().replace("-", "") in aliases
            }
        )
        if not paths:
            continue
        assert len(paths) == 1, paths
        path = "src/" + paths[0] + "/"
        if name == "accounting" and any(f.startswith(path) and f.endswith(".go") for f in files):
            lang = "Go"
        if name == "recommendation" and any(f.startswith(path) and f.endswith(".java") for f in files):
            lang = "Java"
        evidence = next(
            (f for f in files if f == path + "Dockerfile"), next(f for f in files if f.startswith(path))
        )
        db.execute("insert into service values (?,?,?,?,?)", [rev, name, path, lang, evidence])
