"""Recompute nearest-rank tails and compare target observations with Exp. 4."""
import collections
import csv
import json
import math
from pathlib import Path
import sys

out = Path('data5a')
oracle = {}
for r in csv.DictReader(open('data4/deltas.csv')):
    if r['mode'] != 'active' or r['percent'] != '0':
        continue
    kind = 'typical' if r['trace'] == 'bounded' else r['dist']
    i = int(r['op']) - (144 if kind in ('typical','uniform') else 0)
    if kind in ('typical','uniform','software'):
        oracle[kind,i] = tuple(int(r[k]) for k in ('x','nodes','groups','total'))

def pct(v, p):
    return round(sorted(v)[math.ceil(len(v)*p/100)-1], 4) if v else ''

fields = 'kind mode rtt mbps layout light rep class'.split()
metrics = ('event dispatch queue native serialize wait ttfb transport download decode mutate '
           'layout render draw complete feedback correct stable model end bytes req count links '
           'upsert removed moved shift pan zoom gap task historyBytes reconcile visits unresolved localFilter extraRequests extraBytes').split()
groups = collections.defaultdict(list)
verified = 0
for suite in sys.argv[1:] or ['target','network','filters','history','hybrid','controls']:
    seen = 0
    denied = 0
    for line in (out/(suite+'.jsonl')).open():
        r = json.loads(line)
        if r['type'] not in ('op','filter','start'):
            continue
        if r['type']=='filter':
            r.update(kind='small',mode='hybrid' if suite=='hybrid' else 'delta',layout='preset',light=False,rtt=20,mbps=100,rep=0)
        m=r.get('m',r.get('first'))
        if r['type']!='start':
            seen += 1
            denied += int(m.get('denied', False))
            if not m.get('denied'):
                endpoint = 'model' if r['layout']=='model' else 'correct'
                assert m[endpoint] >= 0
        if m.get('error'):
            raise ValueError(m)
        if r['type']=='op' and r['kind'] in ('software','uniform','typical') and not r.get('custom'):
            x,n,g,total=oracle[r['kind'],r['i']]
            assert (m['x'],m['count'],m['links'])==(x,n,g), (r,x,n,g)
            if r.get('sums'):
                assert total==r['sums'][1]
            verified+=1
        m['gap']=max(m['gaps'],default=0)
        m['task']=max(m['tasks'],default=0)
        labels=['startup'] if r['type']=='start' else ['selection'+str(r['action'])] if r['type']=='filter' else ['navigation',m['kind']]
        if r['type']=='op' and r['mode'] in ('history','undo'):
            labels.append('hit' if m.get('hit') else 'miss')
        for label in labels:
            r['class']=label
            key=tuple(r[k] for k in fields)
            groups[key].append(m)

    expected = dict(target=42,network=480,filters=170,history=154,hybrid=170,controls=36)
    assert seen == expected[suite], (suite, seen)
    assert denied == (30 if suite in ('filters','hybrid') else 0)

if not sys.argv[1:]:
    assert verified == 188
with (out/'summary.csv').open('w') as stream:
    writer=csv.writer(stream,lineterminator='\n')
    writer.writerow(fields+['samples','gaps_gt_25','long_tasks']+
                    [f'{k}_{p}' for k in metrics for p in (50,90,95,99,100)])
    for key,rows in groups.items():
        stats=[]
        for k in metrics:
            values=[m[k] for m in rows if isinstance(m.get(k),(float,int))]
            stats.extend(pct(values,p) for p in (50,90,95,99,100))
        writer.writerow([*key,len(rows),sum(sum(g>25 for g in m['gaps']) for m in rows),
                         sum(len(m['tasks']) for m in rows),*stats])
print(verified,'operations matched Experiment 4')

if not sys.argv[1:]:
    rows = json.loads((out/'kernel.json').read_text())['rows']
    with (out/'kernel-summary.csv').open('w') as stream:
        writer=csv.writer(stream,lineterminator='\n')
        writer.writerow(['links','method','batches','loops','p50_ms','p90','p95','p99','max'])
        for n in sorted(set(r['n'] for r in rows)):
            samples=[r for r in rows if r['n']==n]
            for method in ('js','wasm','resident'):
                writer.writerow([n,method,len(samples),samples[0]['loops'],
                                 *(round(sorted(r[method] for r in samples)[math.ceil(len(samples)*p/100)-1],7)
                                   for p in (50,90,95,99,100))])
