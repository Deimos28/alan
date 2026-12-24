"""Summarize locality operation logs with nearest-rank percentiles."""
import csv, math, sys
from collections import defaultdict

groups = defaultdict(list)
keys = 'algo n dist trace seed rep'.split()
for path in sys.argv[1:]:
    with open(path) as f:
        for row in csv.DictReader(f):
            slices = ['all', 'depth'+row['depth']]
            if row['stage'] != '-1':
                slices.append('split'+row['stage'])
            if int(row['hits'])+int(row['misses']):
                slices.append('miss' if int(row['misses']) else 'hit')
            if int(row.get('consumed', 0)):
                slices.append('used_prediction')
            if row['trace']=='replay':
                slices.append(['first','reverse','warm'][int(row['op'])//100])
            for label in slices:
                groups[tuple(row[k] for k in keys)+(label,)].append(row)
out = csv.writer(sys.stdout,lineterminator='\n')
sums='total_ns locate_ns refine_ns proxy_ns update_ns metadata_ns prep_ns waste_ns raw cells affected hits misses'.split()
maxes='edges1 nodes1 cache_bytes page_ns'.split()
out.writerow(keys+['slice','ops','p50_us','p95_us','p99_us','max_us']+
             ['sum_'+x for x in sums]+['max_'+x for x in maxes])
for k, rows in groups.items():
    times=sorted(int(r['total_ns']) for r in rows)
    out.writerow([*k,len(rows),*(times[math.ceil(len(rows)*p/100)-1]/1000 for p in (50,95,99,100)),
                  *(sum(int(r[x]) for r in rows) for x in sums),
                  *(max(int(r[x]) for r in rows) for x in maxes)])
