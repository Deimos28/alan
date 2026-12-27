"""Present the real question 2 results, resolving source references in the same DB."""
import csv
from pathlib import Path
import duckdb

db = duckdb.connect("facts.duckdb")
url = "https://github.com/open-telemetry/opentelemetry-demo"
q = db.execute(Path("question2.sql").read_text())
cols = [x[0] for x in q.description]
rows = [dict(zip(cols,row)) for row in q.fetchall()]

def cite(rev,path,line,label):
    return f"[{label}]({url}/blob/{rev}/{path}#L{line})"

for pr,base,head,fork,merged in list(csv.reader(open("results/revisions.csv")))[1:]:
    lines = [f"# [PR #{pr}]({url}/pull/{pr}) · real evidence",
             f"[Base]({url}/tree/{base}) → [head]({url}/tree/{head}) · [merged result]({url}/commit/{merged})",
             "Possible static interactions. New means no matching directed pair in the base scan. Review ownership says nothing about operational responsibility. Unknown means the reviewed evidence does not establish an answer.",
             "History uses the preceding twelve months ending at base. A missing service makes that comparison inapplicable. See [eligibility and scope](../README.md) and [snapshot evidence](evidence.json)."]
    def owners(rev,name):
        hits = db.execute("select team,source from owner where not synthetic and rev=? and service=?",[rev,name]).fetchall()
        return ", ".join(f"[{t}]({url}/blob/{rev}/{s})" for t,s in hits) or "no service record"
    for r in rows:
        if r["id"]!="A"+pr or r["change_type"]!="new pair":
            continue
        a,b = r["caller"],r["callee"]
        calls = db.execute("select kind,operation,file,line from call_site where rev=? and caller=? and callee=? order by file,line",[head,a,b]).fetchall()
        evidence = {}
        for table in ("contract","protection","timeout"):
            key = "kind" if table!="timeout" else "'timeout'"
            desc = "description" if table!="timeout" else "ms||' ms · '||description"
            for k,d,path,num in db.execute(f"select {key},{desc},file,line from {table} where rev=? and caller=? and callee=? order by file,line",[head,a,b]).fetchall():
                evidence.setdefault(k,[]).append(cite(head,path,num,d))
        def get(*keys):
            return " · ".join(v for k in keys for v in evidence.get(k,[])) or "unknown"
        overlap = r["overlap"]
        history = ("not applicable (one or both services missing at base)" if not r["prior_a"] or not r["prior_b"]
                   else "unknown (missing eligible activity)" if overlap is None else
                   f"{overlap} shared author identities, {r['joint_changes']} joint commits in scope")
        stream = calls[0][0] in ("publish","consume")
        lines.extend([f"## This PR introduces a dependency from {a} to {b}.",
            " · ".join(cite(head,f,i,k+" "+op) for k,op,f,i in calls),
            f"- **Prior pair** ∙ not identified. Base review teams in caller/provider order: {owners(base,a)} / {owners(base,b)}.",
            f"- **Different owners** ∙ no, same head review team {owners(head,a)}. Same catch-all rule at [base]({url}/blob/{base}/.github/CODEOWNERS).",
            f"- **Prior activity** ∙ {history}.",
            f"- **Structure** ∙ {get('structural')}.",
            f"- **Behavioural evidence** ∙ {get('behavioural')}. Implementations alone establish no guarantee.",
            "- **Operational contract** ∙ unknown.",
            "- **Request timeout** ∙ "+("not applicable to this asynchronous interaction" if stream else get("timeout"))+".",
            "- **Caller requirement and provider commitment** ∙ both unknown. No latency comparison.",
            f"- **Fallback** ∙ {get('fallback')}. **Retry policy** ∙ {get('retry')}. **Circuit breaker** ∙ {get('breaker')}.",
            f"- **Other handling** ∙ {get('error','deadline','wait','activation')}.",
            f"- **Specific failure or stall test** ∙ {get('test-failure','test-slow')}.",
            f"**Review question** ∙ What should {a} do if "+("Kafka is unavailable or delivery stalls?" if stream else f"{b} is slow or unavailable, and what bound would be acceptable?")])
    Path("results/"+pr+".md").write_text("\n\n".join(lines)+"\n")
