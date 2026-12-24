"""Check observable transitions on identical traces, independent of timing."""
import csv
import sys

states = {}
count = 0
for path in sys.argv[1:]:
    with open(path) as f:
        for r in csv.DictReader(f):
            key = tuple(r[k] for k in ('n','dist','trace','seed','op'))
            value = tuple(r[k] for k in
                          'x expand depth size incident affected split0 split1 nodes0 nodes1 edges0 edges1'.split())
            assert states.setdefault(key, value) == value, (key, r['algo'], value, states[key])
            if r['algo']=='range' and r['dist']=='disjoint' and int(r['stage'])>=0:
                probe = ('disjoint',r['n'],r['seed'],r['expand'])
                work = (r['raw'],r['cells'])
                assert states.setdefault(probe, work) == work, (probe, work)
            count += 1
print(f'Validated {count} operation records')
