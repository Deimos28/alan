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
            if r['trace']=='replay':
                i = int(r['op'])
                original = i if i<100 else (199-i if i<200 else i-200)
                first = states[(r['n'],r['dist'],'replay',r['seed'],str(original))]
                if 100<=i<200:
                    assert value[0]==first[0] and value[1]!=first[1]
                    assert value[2:6]==first[2:6]
                    assert all(value[j:j+2]==first[j:j+2][::-1] for j in (6,8,10))
                else:
                    assert first==value
            if r['algo']=='range' and r['dist']=='disjoint' and int(r['stage'])>=0:
                probe = ('disjoint',r['n'],r['seed'],r['expand'])
                work = (r['raw'],r['cells'])
                assert states.setdefault(probe, work) == work, (probe, work)
            count += 1
print(f'Validated {count} operation records')
