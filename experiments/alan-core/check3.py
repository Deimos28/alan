"""Validate case coverage and invariant outputs in the checked-in logs."""
import csv
from collections import Counter

def read(name):
    with open('data3/'+name+'.csv') as stream:
        return list(csv.DictReader(stream))

observed = {}
for name in ['wide','atoms','filters']:
    rows=read(name)
    sizes=Counter(tuple(r[k] for k in ('dist','n','f','seed','mode','phase')) for r in rows)
    for r in rows:
        key=tuple(r[k] for k in ('dist','n','f','seed','op'))
        if name=='wide':
            assert int(r['raw'])==0
            assert observed.setdefault(key,r['groups'])==r['groups']
            if r['dist']=='chain' and r['phase']=='expand':
                f=int(r['f'])
                assert int(r['groups'])==f-1
                if r['mode']=='base':
                    assert int(r['rectangles'])==f*(f-1)//2
        if name=='atoms':
            assert int(r['groups'])<=int(r['latent'])
            if r['f']=='0' and r['n']=='10000000':
                assert r['groups']==observed[key]
        if name=='filters':
            assert int(r['heavy'])<=int(r['visible'])<=int(r['groups'])
            assert int(r['misses'])<=int(r['groups'])
            if r['mode']=='all' and r['n']=='10000000':
                assert r['groups']==observed[(r['dist'],r['n'],'0',r['seed'],r['op'])]
    assert sum(int(r['samples']) for r in read(name+'-summary'))==len(rows)
    assert len(sizes)==len(read(name+'-summary'))
    print(name,len(rows),'operations,',len(sizes),'cases')
