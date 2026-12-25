"""Validate returned counts, then summarize independent fixed-group experiments."""
from collections import defaultdict
import csv
import math


def summarize(name, keys, constants, latency):
    groups = defaultdict(list)
    answers = {}
    with open(f'data4/{name}.csv') as stream:
        for row in csv.DictReader(stream):
            key = tuple(row[k] for k in keys)
            groups[key].append(row)
            answer_key = key[0], key[-1]
            assert answers.setdefault(answer_key, row['count']) == row['count']
    assert len(groups) == (56 if name == 'refine' else 30)
    with open(f'data4/{name}-summary.csv', 'w') as stream:
        out = csv.writer(stream, lineterminator='\n')
        pcts = [50, 95, 99, 100]
        out.writerow(keys + constants + ['samples'] +
                     [f'{k}_{p}' for k in latency for p in pcts])
        for key, rows in groups.items():
            n = len(rows)
            assert [int(r['step']) for r in rows] == list(range(100))
            fixed = tuple(rows[0][k] for k in constants)
            assert all(tuple(r[k] for k in constants) == fixed for r in rows)
            times = []
            for k in latency:
                ns = sorted(int(r[k]) for r in rows)
                times.extend(ns[math.ceil(n*p/100)-1] for p in pcts)
            out.writerow([*key, *fixed, n, *times])


summarize('refine', ['distribution', 'form', 'threshold'],
          'build_ns payload live raw refine all none count'.split(), ['query_ns', 'merge_ns'])
summarize('probes', ['distribution', 'method', 'query'],
          'build_ns live raw count'.split(), ['query_ns'])
