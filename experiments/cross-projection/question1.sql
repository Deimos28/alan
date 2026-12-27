-- Tip ending twelve calendar months (start excluded, UTC committer clock).
-- Eligible = reachable non-merge, non-bot email, 1..4 retained service paths
-- after source filtering. Each service needs >=2 such commits for overlap.
-- Independent = two known disjoint review-team sets (fictional teams in B/C).
-- Little shared maintenance = contributor Jaccard <= 1/4. Coordinated = >=2
-- joint eligible commits. Incomplete evidence = at least one of structural,
-- behavioural, operational not recorded for this pair; NOT proof of absence.
-- A provider latency declaration counts as operational evidence.
with deps as (
  select c.id,c.mode,c.head,caller,callee,
         list(distinct kind order by kind) kinds, count(*) sites
  from comparison c join call_site on rev=c.head
  where c.id in ('A','B','C') group by all
), owners as (
  select rev,service,synthetic,list(distinct team order by team) teams
  from owner group by all
), activity as (
  select rev,service,count(*) n,list(distinct author) authors
  from touch group by all
), joint as (
  select x.rev,x.service caller,y.service callee,count(*) common,
         list(x.commit_id order by x.commit_id) commits
  from touch x join touch y using(rev,commit_id)
  group by all
), docs as (
  select rev,caller,callee,bool_or(kind='structural') structure,
         bool_or(kind='behavioural') behaviour,bool_or(kind='operational') operations
  from contract group by all
), facts as (
  select d.*,l.teams owners_a,r.teams owners_b,
    case when l.teams is not null and r.teams is not null
         then not list_has_any(l.teams,r.teams) end independent,
    a.n n_a,b.n n_b,
    case when a.n>0 and b.n>0 then len(list_intersect(a.authors,b.authors)) end shared,
    case when a.n>0 and b.n>0 then len(list_distinct(list_concat(a.authors,b.authors))) end contributors,
    case when a.n>0 and b.n>0 then coalesce(j.common,0) end joint_changes,j.commits,
    coalesce(t.structure,false) structural_evidence,
    coalesce(t.behaviour,false) behavioural_evidence,
    coalesce(t.operations,false) or o.role is not null operational_evidence
  from deps d
  left join owners l on (l.rev,l.service,l.synthetic)=(d.head,d.caller,d.mode!='A')
  left join owners r on (r.rev,r.service,r.synthetic)=(d.head,d.callee,d.mode!='A')
  left join activity a on (a.rev,a.service)=(d.head,d.caller)
  left join activity b on (b.rev,b.service)=(d.head,d.callee)
  left join joint j on (j.rev,j.caller,j.callee)=(d.head,d.caller,d.callee)
  left join docs t on (t.rev,t.caller,t.callee)=(d.head,d.caller,d.callee)
  left join objective o on (o.rev,o.caller,o.callee,o.synthetic)=(d.head,d.caller,d.callee,d.mode!='A')
                        and o.role='provider'
), flags as (
  select *,case when n_a>=2 and n_b>=2 then shared/contributors<=0.25 end little_overlap,
    case when n_a is not null and n_b is not null then joint_changes>=2 end coordinated,
    not (structural_evidence and behavioural_evidence and operational_evidence) incomplete
  from facts
)
select *,independent and little_overlap and coordinated and incomplete as qualifies
from flags order by id,caller,callee;
