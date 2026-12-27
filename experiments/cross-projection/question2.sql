-- Only directed pairs at head. An absent pair means "not identified at base".
-- Evidence comparisons ignore file/line. Locations are compared separately.
with versions as (
  select id,mode,base,head,unnest([base,head]) rev
  from comparison where base is not null
), pairs as (
  select distinct id,caller,callee from comparison join call_site on head=rev
), sites as (
  select rev,caller,callee,list(distinct kind order by kind) kinds,
    list(distinct operation order by operation) ops,
    list(distinct (kind,operation) order by (kind,operation)) signatures,
    list((file,line,kind,operation) order by file,line,kind,operation) locations
  from call_site group by all
), teams as (
  select rev,service,synthetic,list(distinct team order by team) owners
  from owner group by all
), docs as (
  select rev,caller,callee,list(distinct (kind,description) order by (kind,description)) contracts,
    bool_or(kind='operational') operational
  from contract group by all
), guards as (
  select rev,caller,callee,list(distinct (kind,description) order by (kind,description)) protections,
    bool_or(kind='fallback') fallback
  from protection group by all
), limits as (
  select rev,caller,callee,list(distinct (ms,description) order by (ms,description)) timers
  from timeout group by all
), activity as (
  select rev,service,list(distinct author) authors from touch group by all
), joint as (
  select x.rev,x.service caller,y.service callee,count(*) common
  from touch x join touch y using(rev,commit_id) group by all
), profile as (
  select v.*,p.caller,p.callee,s.* exclude(rev,caller,callee),l.owners a,r.owners b,
    d.contracts,d.operational,g.protections,g.fallback,t.timers,
    (req.metric,req.bound,req.unit,req.scope,req.percentile,req.period) requirement,
    (offer.metric,offer.bound,offer.unit,offer.scope,offer.percentile,offer.period) commitment,
    case when req.role is null or offer.role is null then 'unknown'
         when req.metric=offer.metric and req.unit=offer.unit and req.scope=offer.scope
          and req.percentile=offer.percentile and req.period=offer.period
         and req.bound is not null and offer.bound is not null
         then if(offer.bound>req.bound,'weaker bound','meets bound')
         else 'not comparable' end compatibility
  from versions v join pairs p using(id)
  left join sites s using(rev,caller,callee)
  left join docs d using(rev,caller,callee)
  left join guards g using(rev,caller,callee)
  left join limits t using(rev,caller,callee)
  left join teams l on (l.rev,l.service,l.synthetic)=(v.rev,p.caller,v.mode!='A')
  left join teams r on (r.rev,r.service,r.synthetic)=(v.rev,p.callee,v.mode!='A')
  left join objective req on (req.rev,req.caller,req.callee,req.synthetic)=(v.rev,p.caller,p.callee,v.mode!='A')
                       and req.role='caller'
  left join objective offer on (offer.rev,offer.caller,offer.callee,offer.synthetic)=(v.rev,p.caller,p.callee,v.mode!='A')
                       and offer.role='provider'
), delta as (
  select h.*,o.kinds is not null identified_before,o.a prior_a,o.b prior_b,
    case when h.a is not null and h.b is not null then not list_has_any(h.a,h.b) end independent,
    case when x.authors is not null and y.authors is not null
         then len(list_intersect(x.authors,y.authors)) end overlap,
    case when x.authors is not null and y.authors is not null then coalesce(j.common,0) end joint_changes,
    o.contracts prior_contracts,o.timers prior_timers,o.protections prior_protections,
    o.a is distinct from h.a or o.b is distinct from h.b as owner_records_changed,
    o.contracts is distinct from h.contracts or o.commitment is distinct from h.commitment
      or o.requirement is distinct from h.requirement as contract_records_changed,
    o.protections is distinct from h.protections or o.timers is distinct from h.timers as guard_records_changed,
    case when h.operational then 'present' when o.operational then 'removed' else 'unknown' end operational_record,
    if(h.fallback,'present','unknown') fallback_record,
    case when o.kinds is null then 'new pair'
         when h.kinds<>o.kinds then 'transport changed'
         when not list_has_all(o.ops,h.ops) then 'new operation'
         when h.signatures<>o.signatures or owner_records_changed or contract_records_changed or guard_records_changed then 'changed'
         when h.locations<>o.locations then 'location only' else 'unchanged' end change_type
  from profile h join profile o using(id,caller,callee)
  left join activity x on (x.rev,x.service)=(h.base,h.caller)
  left join activity y on (y.rev,y.service)=(h.base,h.callee)
  left join joint j on (j.rev,j.caller,j.callee)=(h.base,h.caller,h.callee)
  where h.rev=h.head and o.rev=o.base
)
select * from delta where change_type!='unchanged' order by id,caller,callee;
