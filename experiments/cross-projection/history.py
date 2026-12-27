"""Twelve calendar months of reachable non-merges ending at the snapshot instant."""

import calendar
import datetime as dt
import hashlib
import os
import re
import subprocess
import sys
import duckdb

db = duckdb.connect("facts.duckdb")
git = ["git", "-C", os.environ["DEMO"]]
assert subprocess.check_output(git + ["rev-parse", "--is-shallow-repository"]).strip() == b"false"
for rev in sys.argv[1:]:
    end = int(subprocess.check_output(git + ["show", "-s", "--format=%ct", rev]))
    d = dt.datetime.fromtimestamp(end, dt.UTC)
    start = d.replace(
        year=d.year - 1, day=min(d.day, calendar.monthrange(d.year - 1, d.month)[1])
    ).timestamp()
    services = dict(db.execute("select path,name from service where rev=?", [rev]).fetchall())
    log = (
        subprocess.check_output(
            git
            + ["log", "--no-merges", "--no-renames", "--name-only", "--format=@@%H%x09%ct%x09%ae", rev]
        )
        .decode(errors="replace")
        .splitlines()
    )
    changes, names = [], set()
    for line in log + ["@@end"]:
        if line.startswith("@@"):
            if 1 <= len(names) <= 4:
                changes.extend((rev, sha, date, author, name) for name in sorted(names))
            names.clear()
            if line == "@@end":
                break
            sha, stamp, email = line[2:].split("\t", 2)
            email = email.lower().strip()
            date = dt.datetime.fromtimestamp(int(stamp), dt.UTC).date()
            eligible = (
                start < int(stamp) <= end
                and email
                and not re.search(r"\[bot\]|dependabot|renovate|github-actions", email)
            )
            author = hashlib.sha256(email.encode()).hexdigest()
        elif eligible and line.startswith("src/"):
            folder = "/".join(line.split("/")[:2]) + "/"
            if folder in services and re.search(
                r"\.(go|py|rb|ts|tsx|js|rs|java|cs|php|cc|cpp|h|kt)$", line
            ):
                if not re.search(
                    r"/(tests?|__tests__|gen|generated|protos?|vendor|node_modules)/|_pb2|\.pb\.|\.gen\.|(_test|\.test|\.spec)\.",
                    line,
                ):
                    names.add(services[folder])
    if changes:
        db.executemany("insert into touch values (?,?,?,?,?)", changes)
