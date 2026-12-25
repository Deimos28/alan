use alan_core::{coverage::*, synthetic::Random};
use Route::*;
fn catalog() -> Catalog {
    Catalog {
        base: BASE,
        current: VIEW,
        ctx: V,
        summary: Summary::Count,
        count_index: true,
        rows: Some(127),
    }
}
fn query(scope: Scope) -> Query {
    Query {
        scope,
        ctx: V,
        need: Need::Count,
    }
}
#[test]
fn materialisation_vs_current() {
    let mut c = catalog();
    let floor = |floor| query(Scope { floor, ..VIEW });
    assert_eq!(c.plan(floor(700)).route, Scan);
    assert_eq!(c.plan(floor(300)).route, Data);
    assert_eq!(c.plan(query(BASE)).route, Index);
    assert_eq!(c.plan(query(Scope { kinds: OWN, ..VIEW })).route, Data);
    assert_eq!(
        c.plan(Query {
            ctx: Context { version: 9, ..V },
            ..query(VIEW)
        })
        .route,
        Data
    );
    assert_eq!(
        c.plan(Query {
            ctx: Context { policy: 2, ..V },
            ..query(VIEW)
        })
        .route,
        Different
    );
    c.rows = Some(127 ^ TEAM);
    assert_eq!(
        c.plan(query(Scope {
            cross: true,
            ..VIEW
        }))
        .route,
        Different
    );
    c.rows = None;
    c.summary = Summary::Frequency;
    assert_eq!(c.plan(floor(950)).route, Visible);
    assert_eq!(c.plan(floor(700)).route, Different);
    assert_eq!(
        c.plan(Query {
            need: Need::Sum,
            ..floor(950)
        })
        .route,
        Different
    );
}
#[test]
fn indistinguishable() {
    let mut c = catalog();
    c.rows = None;
    // Same count, bounds, 100-point bins. Different exact answers.
    for i in 900..950 {
        let a = [900, i, 999];
        let b = [900, i + 50, 999];
        let answer = |r: [u16; 3]| r.into_iter().filter(|x| *x >= 950).count();
        assert_ne!(answer(a), answer(b));
        for summary in [Summary::Count, Summary::Bounds, Summary::Histogram] {
            c.summary = summary;
            assert_eq!(c.plan(query(Scope { floor: 950, ..VIEW })).route, Different);
        }
    }
    // Marginal scores and teams identical but their association differs.
    let q = query(Scope {
        floor: 950,
        cross: true,
        ..VIEW
    });
    c.summary = Summary::Frequency;
    for scores in [[900, 960], [960, 900]] {
        let answer = scores
            .iter()
            .zip([true, false])
            .filter(|(s, c)| **s >= 950 && *c)
            .count();
        assert_eq!(answer, usize::from(scores[0] == 960));
        assert_eq!(c.plan(q).route, Different)
    }
}
#[test]
fn projected_row_collisions() {
    let mut r = Random(42);
    let mut facts = vec![];
    for _ in 0..4000 {
        let f = Fact {
            kind: 1 << r.pick(3),
            score: r.pick(1001) as u16,
            age: r.pick(60) as u16,
            src_repo: r.pick(3) as u8,
            dst_repo: r.pick(3) as u8,
            src_team: r.pick(2) as u8,
            dst_team: r.pick(2) as u8,
        };
        facts.push(f)
    }
    for _ in 0..500 {
        let mut c = catalog();
        let mask = r.pick(32) as u8;
        c.rows = Some(mask);
        let s = Scope {
            kinds: (1 + r.pick(3)) as u8,
            floor: [500, 700, 900][r.pick(3)],
            days: [7, 30, 60][r.pick(3)],
            repos: [!0, 3][r.pick(2)],
            cross: r.pick(2) == 0,
            payments: r.pick(2) == 0,
        };
        let plan = c.plan(query(s));
        let mut answers = std::collections::HashMap::new();
        for f in &facts {
            assert_eq!(BASE.and(s).matches(f), s.matches(f) && BASE.matches(f));
            if plan.covered == Some(true) && s.matches(f) {
                assert!(BASE.matches(f))
            }
            if plan.route == Scan && BASE.matches(f) {
                let k = (
                    (mask & KIND != 0).then_some(f.kind),
                    (mask & SCORE != 0).then_some(f.score),
                    (mask & AGE != 0).then_some(f.age),
                    (mask & TEAM != 0).then_some((f.src_team, f.dst_team)),
                    (mask & REPO != 0).then_some((f.src_repo, f.dst_repo)),
                );
                assert_eq!(*answers.entry(k).or_insert(s.matches(f)), s.matches(f));
            }
        }
    }
}
#[test]
fn removal_can_reveal_a_direct_relationship() {
    use alan_core::{explore::*, Metrics};
    let count = |edges| {
        let p = Projection::all(1, vec![0, 0, 2, 2], edges);
        let w = p.weights(|_| 1);
        let mut s = Session::new(&w, 0);
        s.toggle(0, &mut Metrics::default());
        s.display().groups.get(&(0, 2)).copied()
    };
    assert!(count(vec![(0, 2), (1, 3)]).is_none());
    assert_eq!(count(vec![(0, 2)]).unwrap().count, 1);
}
