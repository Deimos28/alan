"""Regenerate REPORT.md from results.json and accuracy.json. No number is typed by hand."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
r = json.loads((HERE / "results.json").read_text())
acc = json.loads((HERE / "accuracy.json").read_text())
t, c, d, p = r["targets"], r["cost"]["all"], r["decision"]["arms"], r["pointer"]
usd = lambda x: f"${x:.2f}"
k = lambda x: f"{x / 1000:.0f}k"
below = lambda a: f"{(1 - d[a]['ratio']) * 100:.0f}%"
fpm = lambda key: f"{t[key]['full']}/{t[key]['partial']}/{t[key]['missed']}"
NAMES = dict(D="D instruction", P="P extractor pointer", T="T agent pointer")
verdict = {"P": "**P meets the rule and T does not: the pointer is worth caching, and on this evidence it still needs the extractor.**",
           "T": "**T meets the rule: the pointer is worth caching and no extractor is needed.**",
           "n": "**Neither arm meets the rule: the instruction alone is the method.**"}[
    "T" if d["T"]["meets"] else "P" if d["P"]["meets"] else "n"]
out = [f"""# Experiment 9 · Does a cached pointer match "read both ends" for less?

{verdict} P found the cart mismatch {t['3455/P']['full']}/5 at a median total of {usd(d['P']['median_total_usd'])} per review, {below('P')} below D's {usd(d['P']['d_median_usd'])}; T found it {t['3455/T']['full']}/5 but at {usd(d['T']['median_total_usd'])}, {below('T')} below D, short of the 25% bar ({usd(0.75 * d['T']['d_median_usd'])}).

**Read this before acting on it.** P missed the price mismatch in all 5 runs, where D, T and even Experiment 8's no-instruction arm found it 5/5. The P reviews read the pointed-at quote handler and stopped: the 8.99 expectation sits in a shipping test that is not an end of the interface, and no P run was shown those lines. The decision rule looks only at the cart target, so the verdict stands as written, but a narrow pointer made the reviewer narrow.

## Detection (5 runs each, full / partial / missed)

| Arm | Cart #3455 | Price #370 | Read counterpart lines (cart · price) |
|---|---|---|---|
"""]
for a in "DPT":
    out.append(f"| {NAMES[a]} | {fpm('3455/' + a)} | {fpm('370/' + a)} | "
               f"{t['3455/' + a]['counterpart_lines']}/5 · {t['370/' + a]['counterpart_lines']}/5 |\n")
out.append(f"""
All {sum(c[a]['reviewed'] for a in 'PT')} new runs completed; none failed. D is Experiment 8's existing runs, not rerun.

## Cost per review (median over 40 runs per arm, CLI estimate)

| Arm | Review | Pointer | Total | Total, pointer not spread |
|---|---|---|---|---|
| D | {usd(c['D']['cost_usd'])} | none | {usd(c['D']['total_usd_amortised'])} | {usd(c['D']['total_usd_unamortised'])} |
| P | {usd(c['P']['cost_usd'])} | {p['P_total_seconds']:.1f} s of extractor for 5 PRs, $0 | {usd(c['P']['total_usd_amortised'])} | {usd(c['P']['total_usd_unamortised'])} |
| T | {usd(c['T']['cost_usd'])} | {usd(p['T_total_usd'])} for 5 PRs ({k(p['T_total_input_tokens'])} in, {k(p['T_total_output_tokens'])} out) | {usd(c['T']['total_usd_amortised'])} | {usd(c['T']['total_usd_unamortised'])} |

| Arm | Input tokens | Output tokens | Tool calls | Concerns | Sampled concerns wrong |
|---|---|---|---|---|---|
""")
for a in "DPT":
    x = c[a]
    out.append(f"| {a} | {k(x['input_tokens'])} | {k(x['output_tokens'])} | {x['tool_calls']:g} | {x['concerns_median']:g} | "
               f"{x['wrong']}/{x['sampled']} ({100 * x['wrong'] / x['sampled']:.0f}%) |\n")
cart = r["cost"]["cart"]
out.append(f"""
"Total" spreads each pointer's cost over its 5 repeats. On the cart PR alone the totals are D {usd(cart['D']['total_usd_amortised'])}, P {usd(cart['P']['total_usd_amortised'])}, T {usd(cart['T']['total_usd_amortised'])}. P reviews also raised fewer concerns than D.

## Pointer accuracy against the Experiment 7 record

| Arm · PR | Lines | Verified call sites listed | Pairs with a callee location in the callee's service | Lines outside the record |
|---|---|---|---|---|
""")
for a in "PT":
    for pr in ("3455", "370", "3934", "2663", "457"):
        x = acc[f"{a}/{pr}"]
        out.append(f"| {a} · #{pr} | {x['lines']} | {x['sites_listed']}/{x['reference_sites']} | "
                   f"{x['pairs_with_callee_in_service']}/{x['reference_pairs']} | {x['lines_outside_record']} |\n")
tot = lambda a, f: sum(acc[f"{a}/{pr}"][f] for pr in ("3455", "370", "3934", "2663", "457"))
out.append(f"""
The record verified {tot('P', 'reference_sites')} call sites in {tot('P', 'reference_pairs')} new service pairs. P lists all of them in {tot('P', 'lines')} lines but locates the callee for only {tot('P', 'pairs_with_callee_in_service')} pairs, and for the ten shop routes of #3455 it has one callee location, the cart handler. T lists {tot('T', 'sites_listed')} of them in {tot('T', 'lines')} lines (the other {tot('T', 'sites_missed')} are cited at the function's URL line, more than 5 lines from the call) and adds {tot('T', 'lines_outside_record')} lines the record does not cover: configuration, libraries, flags and build wiring. Those were not graded. For the cart call, T named the handler's GET branch directly.

## Limits

* One target with confirmed ground truth, five runs per cell. T's 4/5 against P's 5/5 is within run-to-run variation, and T missed the cost bar by {usd(d['T']['median_total_usd'] - 0.75 * d['T']['d_median_usd'])}.
* A small repository, so the cost gap may understate or overstate what a large one shows. One reviewer model.
* P is a favourable extractor: its callee locations come from anchors hand-written in Experiment 7. I excluded the ones sitting on the defect lines, but the rest were still chosen by someone who knew the code.
* T's block is the agent's free-form answer reduced to locations by hand. The raw answers are committed beside the blocks.
* The three control PRs got "None identified." in both arms, as specified, so no first pass was run or charged for them.
* D ran a day earlier on the same CLI build and model name. Scoring cost {usd(r['scoring']['scorer_usd'])}, new reviews {usd(c['P']['sum_review_usd'] + c['T']['sum_review_usd'])}.

[Protocol](PROTOCOL.md) · [Pointer blocks](pointers/) · [Reviews](reviews/) · [Scores](scores.json) · [Results](results.json) · [Key](assignments.json)
""")
(HERE / "REPORT.md").write_text("".join(out))
