# Experiment 6 · Reproduction

Read the [short report](REPORT.md), [frozen protocol](PARAMS.md),
[extraction plan](DESIGN.md) and [calibration audit](CALIBRATION.md).
ALAN's application is uninvolved. Run from this directory in a disposable
copy. The reference environment used Linux, Python 3.12.14, Git 2.56.1,
NumPy 2.3.5 and SciPy 1.17.0. Use a trusted Python environment. Only these
local scripts execute. Analysis uses Git objects, never checkouts, submodules,
test runners or build scripts from the five input repositories.

```sh
set -eu
export PROBES="$(mktemp -d)"
python -m pip install numpy==2.3.5 scipy==1.17.0
while read -r source rev; do
  dir="$PROBES/${source##*/}"
  git clone --no-checkout "https://github.com/$source.git" "$dir"
  git -C "$dir" cat-file -e "$rev^{commit}"
  test "$(git -C "$dir" rev-parse --is-shallow-repository)" = false
done < revisions.txt
for repo in xdyn mitmproxy; do
  python 1_baseline.py "$repo"
  python 2_robustness.py "$repo"
  python 3_plant.py "$repo"
done
# Original study stopped here and committed PARAMS.md at 90804e7.
for repo in django pytest scrapy; do
  python 1_baseline.py "$repo"
done
python 4_packets.py
diff --strip-trailing-cr packets.csv "$PROBES/packets.csv"
```

For a new blind replication isolate the reviewers from this checkout,
scores, keys, NPZ files and previous reviews. Supply only [REVIEW.md](REVIEW.md),
the corresponding rows of [packets.csv](packets.csv) and access to each
pinned Git history. Use the same access and instructions for every row.
Freeze all assessments first. A re-review is a new human or agent judgment
and need not agree. To reproduce the **original** comparison using the
frozen reviews, continue with the following commands.

```sh
diff assignments.json "$PROBES/assignments.json"
python 5_evaluate.py
git diff -- evaluation.json DETAILS.md
```

## Artifact guide

* results/REPO/baseline.json records seconds from after imports through
  extraction, ranking and saving intermediates, Python process high-water
  RSS in KiB excluding Git children, and non-merge size counts (21 pools
  larger commits including 21). Quarters are first and last eligible.
  Unresolved references include external names and imported symbols that
  are not module names. They do not measure error rate.
* units.csv records activity and directed adjacency by zero-based row
  index, excluding self. ranked.csv is the complete significant list
  remaining after both exclusions in rank order. The empty case has a
  header. The reported timing fields vary across runs. CSV files use Git
  LF normalization.
* Calibration also includes all random runs, positive controls and
  sensitivity ranks, with definitions in CALIBRATION.md.
* assignments.json links packet IDs in rank order. Feature arrays are low
  activity, high activity, lifetime overlap in quarters and directory
  distance. The cap10, excess and ratio fields are ranks, null if absent.
* reviews/ contains the original decisions. Each heading gives packet ID,
  classification and confidence. Source line numbers refer to the packet
  revision. Use the following pattern for independent checks.

```sh
git -C "$PROBES/django" show bb4be85f88aa6535bcebf2cf2f7ea5661d8b45b5:django/__init__.py | nl -ba
```

* evaluation.json contains raw denominators, counts, fractions, robust
  IDs, per-repository and pooled results. The exact interval describes
  the candidate win fraction among **discordant** pairs only.


## Audit notes

The analysis used all five full clones. Git's --no-renames and current
path membership can keep history from a file whose responsibility later
moved. A wrapper can therefore inherit edits to the original implementation.
Reachability uses the **tip** only. The static extraction cannot capture
polymorphic dispatch, registry lookup or the history of deleted imports.
Review label C includes those explicit runtime relationships, even where
the narrower import-path test was computed correctly.

At 90804e7 the protocol, primary script and packet generator were fixed.
The three fresh-context AI reviewers saw the same instructions and Git
access. Each got a contiguous range in the shuffled order, P01–07,
P08–14 or P15–20. Each reviewed multiple pairs and could encounter a
file more than once. Looking at history can itself suggest a strong
association. Blinding concerned the assignments and selection procedure.
All decisions were committed at d04ddb4 before opening the assignment key.
The files are an audit trail, not a way to blind a reviewer who has already
read the results. Reviews sometimes mention broad historical commits as
source evidence, irrespective of statistical eligibility.

Controls exclude only the selected pairs, not every significant pair.
For example, P10 also appears at rank 25 in Scrapy. No pair needed a
fallback or replacement. Directory distances agree exactly across all
ten matches. Matching is local to these samples, so the control rate does
not estimate prevalence among arbitrary file pairs.

The calibration CSV files at d04ddb4 have the same records as c0d1d2f.
Only line endings changed. No analytical parameter changed after the freeze.

## Existing remote history

After completing the independent study at f09203f, the first publication
attempt revealed earlier calibration commits d9af9c7 and 767a2c7 on the
target branch. Both histories start at 12d155d. The [archive](prior-calibration/)
preserves the entire earlier experiment directory byte for byte (Git tree
3ea362f8d58828a1f22f71ae641936627259856d). Its PARAMS.md describes a
different protocol. Its referenced calibration log was absent from the
remote tree. The archive was read as data only. It is not required for
the primary run. The separate post hoc check at the end of
[CALIBRATION.md](CALIBRATION.md) uses its touch CSVs and never runs on
a held-out repository.
