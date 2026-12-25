//! Reuse of grouped counts over BASE rows in fixed-size runs.
//! The caller certifies BASE membership and the context of these immutable rows.
use super::coverage::*;
use std::collections::HashMap;
pub const PREFIX: Scope = Scope {
    kinds: CO,
    cross: true,
    ..BASE
};
pub const Q1: Scope = Scope {
    floor: 700,
    ..PREFIX
};
pub const Q2: Scope = Scope {
    floor: 900,
    ..PREFIX
};
pub const Q3: Scope = Scope {
    floor: 800,
    payments: true,
    ..PREFIX
};
#[derive(Clone, Copy, Debug)]
pub enum Method {
    Independent,
    Exact,
    Broader,
    Common,
    Tails,
}
use Method::*;
enum Data {
    Raw,
    Cache(HashMap<Query, Vec<u32>>),
    Ids(Scope, Vec<u32>),
    Sorted(Vec<[Vec<u16>; 2]>),
}
pub struct Reuse<'a> {
    rows: &'a [Fact],
    width: usize,
    ctx: Context,
    data: Data,
}
impl<'a> Reuse<'a> {
    pub fn build(rows: &'a [Fact], width: usize, ctx: Context, m: Method) -> Self {
        assert!(width > 0 && rows.len().is_multiple_of(width) && rows.len() <= u32::MAX as usize);
        let data = match m {
            Independent => Data::Raw,
            Exact => Data::Cache(
                [Q1, Q2, Q3]
                    .map(|scope| {
                        let q = Query {
                            ctx,
                            scope,
                            need: Need::Count,
                        };
                        let v = Self::scan(rows, width, scope);
                        (q, v)
                    })
                    .into(),
            ),
            Broader | Common => {
                let s = if matches!(m, Broader) { Q1 } else { PREFIX };
                let ids = rows
                    .iter()
                    .enumerate()
                    .filter(|(_, r)| s.matches(r))
                    .map(|(i, _)| i as u32)
                    .collect();
                Data::Ids(s, ids)
            }
            Tails => Data::Sorted(
                rows.chunks(width)
                    .map(|g| {
                        let mut all = vec![];
                        let mut pay = vec![];
                        for r in g.iter().filter(|r| Q1.matches(r)) {
                            all.push(r.score);
                            if r.src_team == 0 {
                                pay.push(r.score)
                            }
                        }
                        all.sort_unstable();
                        pay.sort_unstable();
                        [all, pay]
                    })
                    .collect(),
            ),
        };
        Self {
            rows,
            width,
            ctx,
            data,
        }
    }
    fn scan(rows: &[Fact], width: usize, s: Scope) -> Vec<u32> {
        rows.chunks(width)
            .map(|g| g.iter().filter(|r| s.matches(r)).count() as u32)
            .collect()
    }
    /// Return owned counts and observed raw records. A miss requires a new plan.
    pub fn run(&self, q: Query) -> Option<(Vec<u32>, usize)> {
        let s = q.scope.canonical();
        if q.need != Need::Count || q.ctx != self.ctx || !q.scope.within(BASE) {
            return None;
        }
        Some(match &self.data {
            Data::Raw => (Self::scan(self.rows, self.width, s), self.rows.len()),
            Data::Cache(c) => (c.get(&Query { scope: s, ..q })?.clone(), 0),
            Data::Ids(base, ids) if s.within(*base) => {
                let mut out = vec![0; self.rows.len() / self.width];
                for &i in ids {
                    let r = &self.rows[i as usize];
                    // Scope implication guarantees the other prefix predicates.
                    if r.score >= s.floor
                        && r.age < s.days
                        && (!s.payments || r.src_team == 0)
                        && s.repos & (1 << r.src_repo) != 0
                        && s.repos & (1 << r.dst_repo) != 0
                    {
                        out[i as usize / self.width] += 1
                    }
                }
                (out, ids.len())
            }
            Data::Sorted(tails) if s.within(Q1) && s.days == Q1.days && s.repos == Q1.repos => (
                tails
                    .iter()
                    .map(|g| {
                        let b = &g[s.payments as usize];
                        (b.len() - b.partition_point(|&x| x < s.floor)) as u32
                    })
                    .collect(),
                0,
            ),
            _ => return None,
        })
    }
}
