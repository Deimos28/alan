-- Revision is the full Git SHA, or a C: fixture key. A and B share real facts.
create table comparison(id varchar primary key, mode varchar, base varchar, head varchar);
create table service(rev varchar, name varchar, path varchar, language varchar,
                     source varchar, primary key(rev,name));
create table owner(rev varchar, service varchar, team varchar, source varchar, synthetic boolean);
create table touch(rev varchar, commit_id varchar, day date, author varchar, service varchar,
                   primary key(rev,commit_id,service));
create table call_site(rev varchar, caller varchar, callee varchar, kind varchar,
                       operation varchar, file varchar, line integer);
create table contract(rev varchar, caller varchar, callee varchar, kind varchar,
                      description varchar, file varchar, line integer);
create table timeout(rev varchar, caller varchar, callee varchar, ms integer,
                     description varchar, file varchar, line integer);
create table protection(rev varchar, caller varchar, callee varchar, kind varchar,
                        description varchar, file varchar, line integer);
-- Only explicit upper bounds, at most one per role on a pair in this study.
create table objective(rev varchar, caller varchar, callee varchar, role varchar,
                       metric varchar, bound double, unit varchar, scope varchar,
                       percentile integer, period varchar, source varchar, synthetic boolean,
                       primary key(rev,caller,callee,role));
