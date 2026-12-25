use alan_core::{evidence::*, synthetic::Random};
#[test]
fn three_scores() {
    let s = [950, 850, 750];
    let c = Evidence::build(Form::Count, &s, 0..3);
    assert_eq!(c.interval(900), (0, 3));
    for f in FORMS {
        let g = Evidence::build(f, &s, 0..3);
        assert_eq!(g.resolve(900, &s, 0..3).0, 1);
    }
}
#[test]
fn merge_and_refine() {
    let mut r = Random(73);
    for _ in 0..100 {
        let n = r.pick(300) as u32;
        let scores: Vec<_> = (0..n).map(|_| r.pick(1001) as u16).collect();
        let p = r.pick(n as usize + 1) as u32;
        for form in FORMS {
            let x =
                Evidence::build(form, &scores, 0..p).merge(&Evidence::build(form, &scores, p..n));
            let y = Evidence::build(form, &scores, 0..n);
            for t in (0..=1001)
                .step_by(7)
                .chain([0, 1, 700, 900, 950, 999, 1000, 1001])
            {
                let expected = scores.iter().filter(|&&s| s >= t).count() as u32;
                let (lo, hi) = x.interval(t);
                assert_eq!(x.interval(t), y.interval(t));
                assert!(lo <= expected && expected <= hi);
                assert_eq!(x.resolve(t, &scores, 0..n).0, expected);
            }
        }
    }
}
#[test]
fn shared_queries() {
    use alan_core::{coverage::*, reuse::*};
    use Method::*;
    let mut r = Random(73);
    let facts: Vec<_> = (0..4000)
        .map(|_| Fact {
            kind: if r.pick(2) == 0 { CALL } else { CO },
            age: r.pick(30) as u16,
            score: 500 + r.pick(501) as u16,
            src_team: r.pick(5) as u8,
            dst_team: r.pick(5) as u8,
            src_repo: r.pick(2) as u8,
            dst_repo: r.pick(2) as u8,
        })
        .collect();
    for m in [Independent, Exact, Broader, Common, Tails] {
        let p = Reuse::build(&facts, 40, V, m);
        for scope in [
            Q1,
            Q2,
            Q3,
            PREFIX,
            Scope { repos: 1, ..Q1 },
            Scope { days: 10, ..Q3 },
        ] {
            let q = Query {
                scope,
                ctx: V,
                need: Need::Count,
            };
            assert_eq!(scope.and(PREFIX), PREFIX.and(scope));
            assert!(p
                .run(Query {
                    ctx: Context { version: 2, ..V },
                    ..q
                })
                .is_none());
            let result = p.run(q);
            if [Q1, Q2, Q3].contains(&scope) {
                assert!(result.is_some())
            }
            if let Some((counts, _)) = result {
                for (g, n) in facts.chunks(40).zip(counts) {
                    let want = g
                        .iter()
                        .filter(|f| {
                            f.kind == CO
                                && f.src_team != f.dst_team
                                && (!scope.payments || f.src_team == 0)
                                && f.age < scope.days
                                && f.score >= scope.floor
                                && (scope.repos != 1 || (f.src_repo == 0 && f.dst_repo == 0))
                        })
                        .count();
                    assert_eq!(n as usize, want)
                }
            }
        }
    }
}
