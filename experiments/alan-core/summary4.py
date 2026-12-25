"""Cross-check matched traces and summarize the complete Experiment 4A suite."""
import collections
import csv
import math


def read(name):
    with open('data4/' + name + '.csv') as stream:
        return list(csv.DictReader(stream))


fields = 'mode dist n seed trace percent'.split()
times = 'ns nav_ns cpu_ns wire_bytes encode_ns'.split()
counts = ('groups kept added removed modified computations revisited hits '
          'rectangles cells raw allocs allocated freed').split()
groups = collections.defaultdict(list)
verified = {}
work = {}
for r in read('cliff') + read('deltas'):
    key = tuple(r[k] for k in fields)
    i = int(r['op'])
    assert i == len(groups[key + ('all',)])
    match = key[1:] + (i,)
    state = tuple(r[k] for k in 'x groups added removed modified total'.split())
    assert verified.setdefault(match, state) == state, (match, state, verified[match])
    windows = ['all']
    if r['trace'] == 'mixed':
        windows.extend('first' + str(limit) for limit in [100, 150, 200, 300] if i < limit)
    if r['trace'] == 'replay':
        windows.append(['cold', 'reverse', 'warm'][i // 100])
    if r['trace'] == 'bounded' and r['stage'] == '0':
        windows.append('steady')
    if r['trace'] == 'locality' and r['stage'] != '-1':
        windows.append('split' + r['stage'])
        w = tuple(int(r[k]) for k in ('rectangles', 'cells', 'added', 'removed'))
        expected = (28, 1159, 28, 0) if w[2] else (0, 0, 0, 28)
        assert w == expected and int(r['raw']) == 0
        work.setdefault((r['mode'], r['stage']), []).append(w)
    changed = int(r['added']) + int(r['modified'])
    assert int(r['kept']) + changed == int(r['groups'])
    if r['mode'] in ('active', 'history'):
        assert int(r['computations']) + int(r['hits']) == changed
        nodes = int(r['added_nodes']) + int(r['removed_nodes'])
        assert int(r['wire_bytes']) == 28 + 4*nodes + 8*int(r['removed']) + 21*changed
    elif r['mode'] == 'clear':
        # The original loop records cache misses. Recover hits for aggregation.
        r['hits'] = str(int(r['groups']) - int(r['computations']))
    for label in windows:
        groups[key + (label,)].append(r)

assert len(work) == 10 and all(len(v) == 10 for v in work.values())
builds = read('cliff-build') + read('deltas-build')
assert len(builds) == 16
for r in builds:
    key = tuple(r[k] for k in fields)
    expected = {'bounded': 1200, 'locality': 60, 'replay': 300}.get(r['trace'], 300)
    if r['mode'] in ('active', 'history') and r['dist'] == 'uniform' and r['trace'] == 'mixed':
        if r['percent'] == '0' or r['n'] == '100000':
            expected = 600
    assert len(groups[key + ('all',)]) == expected

with open('data4/explore-summary.csv', 'w') as stream:
    out = csv.writer(stream, lineterminator='\n')
    pcts = [50, 95, 99, 100]
    out.writerow(fields + ['window', 'samples'] +
                 [f'{k}_{p}' for k in times for p in pcts] +
                 ['sum_' + k for k in counts] + ['max_groups', 'max_nodes'])
    for key, rows in groups.items():
        n = len(rows)
        q = []
        for col in times:
            values = sorted(int(r[col]) for r in rows)
            q.extend(values[math.ceil(n*p/100)-1] for p in pcts)
        out.writerow([*key, n, *q, *(sum(int(r[k]) for r in rows) for k in counts),
                      max(int(r['groups']) for r in rows), max(int(r['nodes']) for r in rows)])
