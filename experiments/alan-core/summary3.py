"""Nearest-rank summaries. Use fixed case fields and any present metrics."""
import sys, csv, math, collections
fields = 'dist n f seed mode phase'.split()
metrics = 'ns cpu_ns locate_ns refine_ns update_ns inspect_ns query_ns cache_ns scan_ns filter_ns'.split()
counts = 'rectangles empty cells raw emitted groups allocations bytes freed members'.split()
for source in sys.argv[1:]:
    with open('data3/'+source+'.csv') as stream:
        reader = csv.DictReader(stream)
        times = [k for k in metrics if k in reader.fieldnames]
        extra = [k for k in counts if k in reader.fieldnames]
        cases = collections.defaultdict(list)
        for row in reader:
            cases[tuple(row[k] for k in fields)].append(row)
    with open('data3/'+source+'-summary.csv','w') as stream:
        out = csv.writer(stream, lineterminator='\n')
        out.writerow(fields+['samples']+[k+'_'+str(p) for k in times for p in (50,95,99,100)]
                     +['mean_'+k for k in extra])
        for key,rows in cases.items():
            n=len(rows)
            q=[]
            for col in times:
                values=sorted(int(r[col]) for r in rows)
                q.extend(values[math.ceil(n*p/100)-1] for p in (50,95,99,100))
            out.writerow([*key,n,*q,*(round(sum(int(r[k]) for r in rows)/n,3) for k in extra)])
