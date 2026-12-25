//! Single authoritative session. TCP readers hand complete requests to one owner.
mod bounded;
mod transport;
use alan_core::{attributes::attr, coverage::*, explore::*, workloads::*, *};
use std::{collections::HashSet, fmt::Write, time::Instant};

fn small() -> Graph {
    let mut parents = vec![];
    for i in (0..30).step_by(5) {
        parents.extend([i, i, i + 1, i + 1, i])
    }
    let mut edges = vec![];
    for (a, b) in [
        (0, 5),
        (0, 15),
        (5, 10),
        (5, 20),
        (10, 25),
        (15, 20),
        (20, 25),
        (0, 10),
    ] {
        for (x, y) in [
            (2, 2),
            (3, 4),
            (4, 2),
            (2, 3),
            (3, 3),
            (4, 4),
            (1, 1),
            (0, 0),
        ] {
            edges.push((a + x, b + y))
        }
    }
    edges.extend([(2, 3), (7, 8), (11, 16), (22, 24), (26, 27), (2, 7), (7, 2)]);
    Graph::new(parents, edges)
}
fn fact(i: usize, (a, b): Pair) -> Fact {
    Fact {
        kind: if i % 8 == 5 { CALL } else { CO },
        score: [974, 925, 871, 791, 945, 500, 680, 952][i % 8],
        age: [2, 5, 4, 3, 11, 1, 18, 2][i % 8],
        src_repo: 0,
        dst_repo: 1,
        src_team: ((a / 5) % 3) as u8,
        dst_team: ((b / 5) % 3) as u8,
    }
}
fn scope(code: u32) -> Option<Scope> {
    Some(match code {
        0 => VIEW,
        1 => Scope { floor: 950, ..VIEW },
        2 => Scope { floor: 700, ..VIEW },
        3 => Scope { floor: 300, ..VIEW },
        4 => Scope { days: 14, ..VIEW },
        5 => Scope { days: 60, ..VIEW },
        6 => Scope {
            cross: true,
            ..VIEW
        },
        7 => Scope {
            kinds: CALL,
            ..VIEW
        },
        8 => Scope { kinds: OWN, ..VIEW },
        9 => BASE,
        _ => return None,
    })
}
fn allowed(q: Scope) -> bool {
    let c = Catalog {
        ctx: V,
        base: BASE,
        current: VIEW,
        summary: Summary::CountSum,
        count_index: true,
        rows: Some(127),
    };
    matches!(
        c.plan(Query {
            ctx: V,
            scope: q,
            need: Need::Sum
        })
        .route,
        Route::Scan | Route::Visible
    )
}
struct Meta {
    kind: String,
    parent: Vec<u32>,
    end: Vec<u32>,
    setup: Vec<u32>,
    trace: Vec<u32>,
    fixture: String,
    edges: usize,
}
fn prepare(kind: String) -> (Meta, Vec<(u32, Projection)>) {
    let mut g = match kind.as_str() {
        "small" => small(),
        "typical" => graph(100000, "uniform", 73),
        "wide" => reporting::wide(10000, 160, "cluster", 42),
        "software" | "uniform" => graph(10000000, &kind, 42),
        _ => panic!("small | typical | wide | software | uniform"),
    };
    let (setup, trace) = match kind.as_str() {
        "typical" => {
            let v = bounded::bounded(&mut g, 1200);
            (
                v[..144].iter().map(|x| x.0 as u32).collect(),
                v[144..].iter().map(|x| x.0 as u32).collect(),
            )
        }
        "small" => (vec![], vec![0, 1, 1, 0, 5, 15, 5, 15]),
        "wide" => (vec![], vec![0, 0]),
        _ => {
            let v: Vec<_> = ops(&g, "mixed", 300, 42)
                .into_iter()
                .map(|x| x.0 as u32)
                .collect();
            let k = if kind == "uniform" { 144 } else { 0 };
            (v[..k].to_vec(), v[k..].to_vec())
        }
    };
    let mut m = Meta {
        kind,
        parent: g.parent.clone(),
        end: g.end.clone(),
        setup,
        trace,
        fixture: "null".into(),
        edges: g.edges.len(),
    };
    let mut ps = vec![];
    if m.kind == "small" {
        let mut rows = vec![];
        for (i, &e) in g.edges.iter().enumerate() {
            let f = fact(i, e);
            let mask: u32 = (0..10)
                .filter(|&j| scope(j).unwrap().matches(&f))
                .map(|j| 1 << j)
                .sum();
            rows.push([
                e.0,
                e.1,
                attr(i as u32).traffic as u32,
                mask,
                f.kind as u32,
                f.score as u32,
                f.age as u32,
                f.src_team as u32,
                f.dst_team as u32,
            ])
        }
        m.fixture = format!(r#"{{"parents":{:?},"rows":{:?}}}"#, g.parent, rows);
        for code in 0..10 {
            let q = scope(code).unwrap();
            if allowed(q) {
                for (i, &e) in g.edges.iter().enumerate() {
                    g.filtered[i] = !q.matches(&fact(i, e))
                }
                let t = Instant::now();
                ps.push((code, Projection::masked(code as u64, &g)));
                eprintln!("slice {code} {} us", t.elapsed().as_micros())
            }
        }
    } else {
        ps.push((
            9,
            Projection::all(
                9,
                std::mem::take(&mut g.parent),
                std::mem::take(&mut g.edges),
            ),
        ))
    }
    (m, ps)
}
struct State<'a> {
    sid: u64,
    rev: u64,
    last: u64,
    version: u64,
    filter: u32,
    open: HashSet<u32>,
    s: Session<'a>,
}
fn toggle(st: &mut State, x: u32) -> Delta {
    if !st.open.insert(x) {
        st.open.remove(&x);
    }
    st.s.toggle(x, &mut Metrics::default())
}
fn fresh<'a>(m: &Meta, w: &'a Ready, sid: u64, version: u64) -> State<'a> {
    let mut st = State {
        sid,
        rev: 0,
        last: 0,
        version,
        filter: if m.kind == "small" { 0 } else { 9 },
        open: HashSet::new(),
        s: Session::new(w, 0),
    };
    for &x in &m.setup {
        toggle(&mut st, x);
    }
    st
}
fn node(m: &Meta, st: &State, x: u32) -> [u32; 4] {
    [
        x,
        m.parent[x as usize],
        (m.end[x as usize] > x + 1) as u32,
        st.open.contains(&x) as u32,
    ]
}
fn edge(out: &mut String, (a, b): Pair, v: Value) {
    if !out.ends_with('[') {
        out.push(',')
    }
    write!(out, "[{a},{b},{},{},{}]", v.count, v.sum, v.dashed as u8).unwrap()
}
fn serialize(
    m: &Meta,
    st: &State,
    op: u64,
    base: u64,
    change: Option<Delta>,
    focus: Option<u32>,
) -> String {
    let full = change.is_none();
    let mut out = format!(
        r#"{{"projection":"{}","snapshot":{},"session":{},"op":{op},"base":{base},"revision":{},"filter":{},"full":{full},"nodes":"#,
        m.kind, st.version, st.sid, st.rev, st.filter
    );
    let d = st.s.display();
    let mut nodes: Vec<_> = if let Some(c) = &change {
        c.added_nodes
            .iter()
            .copied()
            .chain(focus)
            .map(|x| node(m, st, x))
            .collect()
    } else {
        d.nodes.iter().map(|&x| node(m, st, x)).collect()
    };
    nodes.sort_unstable();
    write!(out, r#"{nodes:?},"edges":["#).unwrap();
    if let Some(c) = change {
        for (k, v) in c.added.into_iter().chain(c.modified) {
            edge(&mut out, k, v)
        }
        let removed: Vec<_> = c.removed.iter().map(|&(x, y)| [x, y]).collect();
        write!(
            out,
            r#"],"drop":{:?},"unlink":{removed:?}"#,
            c.removed_nodes
        )
        .unwrap()
    } else {
        for (&k, &v) in &d.groups {
            edge(&mut out, k, v)
        }
        out.push_str(r#"],"drop":[],"unlink":[]"#)
    }
    write!(out, r#","size":[{},{}]}}"#, d.nodes.len(), d.groups.len()).unwrap();
    out
}
fn main() {
    let start = Instant::now();
    let (m, p) = prepare(std::env::args().nth(1).unwrap_or("small".into()));
    let weights: Vec<_> = p
        .iter()
        .map(|(_, x)| x.weights(|i| attr(i).traffic))
        .collect();
    let epoch = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_micros() as u64;
    let mut st = fresh(&m, &weights[0], epoch, 1);
    let info = format!(
        r#"{{"projection":"{}","edges":{},"trace":{:?},"fixture":{}}}"#,
        m.kind, m.edges, m.trace, m.fixture
    );
    eprintln!("ready {} {} ms", m.kind, start.elapsed().as_millis());
    transport::serve(|cmd| {
        let t = Instant::now();
        if cmd == "info" {
            return Some((info.clone(), 0, 0));
        }
        let mut a = cmd.split('/');
        let action = a.next()?;
        let op = a.next()?.parse::<u64>().ok()?;
        let base = st.rev;
        let mut delta = None;
        let mut focus = None;
        if action == "new" {
            st = fresh(&m, &weights[0], st.sid + 1, st.version);
        } else {
            if a.next()? != m.kind || a.next()?.parse::<u64>().ok()? != st.sid {
                return None;
            }
            let ver = a.next()?.parse::<u64>().ok()?;
            let rev = a.next()?.parse::<u64>().ok()?;
            if action != "sync" && (ver != st.version || rev != base || op <= st.last) {
                return None;
            }
            let x = a.next()?.parse::<u32>().ok()?;
            let y = a.next()?.parse::<u32>().ok()?;
            let response = a.next()?;
            match action {
                "toggle" if st.s.display().nodes.contains(&x) && m.end[x as usize] > x + 1 => {
                    delta = Some(toggle(&mut st, x));
                    focus = Some(x);
                }
                "filter" => {
                    let i = p.iter().position(|v| v.0 == x)?;
                    let (next, c) = st.s.replace(&weights[i]);
                    st.s = next;
                    st.filter = x;
                    delta = Some(c);
                }
                "inspect" => {
                    let v = *st.s.display().groups.get(&(x, y))?;
                    let i = p.iter().position(|v| v.0 == st.filter)?;
                    let ids = p[i].1.page((x, y), v, 16);
                    return Some((
                        format!(
                            r#"{{"projection":"{}","snapshot":{},"session":{},"op":{op},"base":{base},"revision":{base},"ids":{ids:?}}}"#,
                            m.kind, st.version, st.sid
                        ),
                        t.elapsed().as_nanos(),
                        0,
                    ));
                }
                "rotate" => {
                    st.version += 1;
                    st = fresh(&m, &weights[0], st.sid, st.version);
                    st.rev = base
                }
                "sync" => (),
                _ => return None,
            }
            if action != "sync" {
                st.rev += 1;
                st.last = op
            }
            if response == "full" {
                delta = None
            }
        }
        let compute = t.elapsed().as_nanos();
        let t = Instant::now();
        let out = serialize(&m, &st, op, base, delta, focus);
        Some((out, compute, t.elapsed().as_nanos()))
    })
}
