"""Run only after the classifications have been frozen and the key released."""
import csv
import json
import re
from collections import Counter
from pathlib import Path

from scipy.stats import binomtest

labels = {}
for path in sorted(Path("reviews").glob("*.md")):
    for code, letter, confidence in re.findall(
            r"^## (P\d+) \| ([A-G]) \| (.+)$", path.read_text(), re.M):
        assert code not in labels
        labels[code] = {"label":letter, "confidence":confidence, "review":str(path)}
key = json.loads(Path("assignments.json").read_text())
packets = {row["id"]:row for row in csv.DictReader(open("packets.csv"))}
assert set(labels) == set(packets) == {r[k] for r in key for k in ("candidate","control") if r[k]}


def summarize(ids):
    counts = Counter(labels[i]["label"] for i in ids)
    def rate(group):
        total = sum(counts[g] for g in group)
        return {"count":total, "rate":total/len(ids) if ids else None}
    return dict(n=len(ids), **{g:rate(g) for g in ("A","B","AB","C","DE","FG","D","E","F","G")})


def compare(rows):
    selected = [r["candidate"] for r in rows]
    controls = [r["control"] for r in rows if r["control"]]
    robust = [r["candidate"] for r in rows if r["support"]>=5 and r["cap10"] and r["cap10"]<=5]
    paired = [r for r in rows if r["control"]]
    wins = losses = both = 0
    for pair in paired:
        first, second = [labels[pair[k]]["label"] in "AB" for k in ("candidate","control")]
        wins += first and not second
        losses += second and not first
        both += first and second
    discordant = wins+losses
    test = binomtest(wins,discordant) if discordant else None
    return dict(candidates=summarize(selected),controls=summarize(controls),
                robust=robust,stable=summarize(robust),pairs=len(paired),
                matched_within=sum(r["within"] for r in paired),
                candidate_only=wins,control_only=losses,both=both,neither=len(paired)-both-discordant,
                difference=(wins-losses)/len(paired) if paired else None,
                two_sided_p=test.pvalue if test else None,
                candidate_share_discordant_exact95=list(test.proportion_ci()) if test else None)


report = {repo:compare([r for r in key if r["repo"]==repo]) for repo in ("django","pytest","scrapy")}
total = compare(key)
for arm in ("candidates","controls","stable"):
    total[arm]["repositories_with_AB"] = sum(bool(v[arm]["AB"]["count"]) for v in report.values())
report["pooled"] = total
report["classifications"] = labels
Path("evaluation.json").write_text(json.dumps(report,indent=2)+"\n")

# A compact audit trail for readers without a Python environment.
with open("DETAILS.md","w") as f:
    def line(s=""):
        print(s,file=f)

    line("# Results ledger")
    line()
    line("Same and path are sequential exclusions among BH hits. Time and RSS refer to the baseline Python run. See [field definitions](README.md).")
    line()
    line("|Repo|Units|Commits|Tests|BH|Same|Path|Left|s|KiB|")
    line("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for repo in ["xdyn","mitmproxy","django","pytest","scrapy"]:
        d = json.loads(Path(f"results/{repo}/baseline.json").read_text())
        row = "|".join(str(d[k]) for k in ("units","commits","hypotheses","significant","same","connected","remaining"))
        line(f"|[{repo}](results/{repo}/ranked.csv)|{row}|{d['seconds']:.2f}|{d['peak_kib']}|")
    line()
    line("## Paired decisions")
    line()
    line("Each ID links to its frozen review. Features list the two activity counts in ascending order, overlap quarters and directory distance. A dash means no qualifying rank. Stars denote robust selections. The last three columns are the tighter cap, excess and ratio ranks.")
    line()
    line("|Repo|Rank|Selected|Features|Control|Features|Within target|10|Excess|Ratio|")
    line("|---|---:|---|---|---|---|---|---:|---:|---:|")
    def link(code):
        if not code:
            return "—"
        d = labels[code]
        anchor = f"{code}--{d['label']}--{d['confidence']}".lower()
        return f"[{code} {d['label']}]({d['review']}#{anchor})"

    for r in key:
        repo = r["repo"]
        marker = "★" if r["candidate"] in report[repo]["robust"] else ""
        assert packets[r["candidate"]]["repository"].endswith("/"+repo)
        if r["control"]:
            assert packets[r["control"]]["repository"].endswith("/"+repo)
        extra = "|".join(str(r[k] or "—") for k in ("cap10","excess","ratio"))
        line(f"|{repo}|{r['rank']}{marker}|{link(r['candidate'])}|{r['features']}|{link(r['control'])}|{r.get('control_features','—')}|{r.get('within','—')}|{extra}|")
    line()
    line("## Classification rates")
    line()
    line("Entries give count and percent within each arm. Stable is the subset passing both robustness checks. Precision among selected pairs uses the candidate A+B column.")
    line()
    line("|Repo|Arm|n|A|B|A+B|C|D+E|F+G|")
    line("|---|---|---:|---:|---:|---:|---:|---:|---:|")
    for repo,stats in report.items():
        if repo=="classifications":
            continue
        for arm in ("candidates","controls","stable"):
            d = stats[arm]
            vals = "|".join(f"{d[k]['count']} ({d[k]['rate']:.0%})" if d["n"] else "0 (—)" for k in ("A","B","AB","C","DE","FG"))
            line(f"|{repo}|{arm}|{d['n']}|{vals}|")
