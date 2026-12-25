import csv,math,collections
def read(name):
    with open('data4/'+name+'.csv') as stream:
        return list(csv.DictReader(stream))

def summarize(name,groups,times,counts):
    with open('data4/'+name+'-summary.csv','w') as stream:
        out=csv.writer(stream,lineterminator='\n')
        out.writerow(fields+['window','samples']+[k+'_'+str(p) for k in times for p in (50,95,99,100)]
                     +['sum_'+k for k in counts]+['max_groups','max_nodes'])
        for key,rows in groups.items():
            n=len(rows)
            q=[]
            for col in times:
                values=sorted(int(r[col]) for r in rows)
                q.extend(values[math.ceil(n*p/100)-1] for p in (50,95,99,100))
            out.writerow([*key,n,*q,*(sum(int(r[k]) for r in rows) for k in counts),
                          max(int(r['groups']) for r in rows),max(int(r['nodes']) for r in rows)])

fields='mode dist n seed trace percent'.split()
groups=collections.defaultdict(list)
verified={}
work={}
for r in read('cliff')+read('deltas'):
    key=tuple(r[k] for k in fields)
    i=int(r['op'])
    match=key[1:]+(i,)
    state=tuple(r[k] for k in 'x groups added removed modified total'.split())
    assert verified.setdefault(match,state)==state,(match,state,verified[match])
    windows=['all']
    if r['trace']=='mixed':
        windows.extend('first'+str(l) for l in [100,150,200,300] if i<l)
    if r['trace']=='replay':
        windows.append(['cold','reverse','warm'][i//100])
    if r['trace']=='bounded' and r['stage']=='0':
        windows.append('steady')
    if r['trace']=='locality' and r['stage']!='-1':
        windows.append('split'+r['stage'])
        w=(r['rectangles'],r['cells'],r['added'],r['removed'])
        k=(r['mode'],int(r['added'])>0)
        assert work.setdefault(k,w)==w
    for label in windows:
        groups[key+(label,)].append(r)
summarize('explore',groups,'ns nav_ns cpu_ns wire_bytes encode_ns'.split(),
          'groups kept added removed modified computations revisited hits rectangles cells raw allocated freed'.split())
