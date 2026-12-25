use alan_core::coverage::*;
fn main() {
    use Need::*;
    use Summary::{Bounds, CountSum, Frequency, Histogram};
    println!("retained,query,covered,route,missing_mask");
    for (name, summary, rows, index) in [
        ("full", CountSum, Some(127), true),
        ("no_team", Summary::Count, Some(127 ^ TEAM), true),
        ("no_score", Summary::Count, Some(127 ^ SCORE), true),
        ("ids", Summary::Count, Some(ID), true),
        ("count", Summary::Count, None, false),
        ("bounds", Bounds, None, true),
        ("hist", Histogram, None, true),
        ("freq", Frequency, None, true),
    ] {
        let c = Catalog {
            ctx: V,
            base: BASE,
            current: VIEW,
            summary,
            rows,
            count_index: index,
        };
        for (label, scope, ctx, need) in [
            ("current", VIEW, V, Count),
            ("950", Scope { floor: 950, ..VIEW }, V, Count),
            (
                "1000",
                Scope {
                    floor: 1000,
                    ..VIEW
                },
                V,
                Count,
            ),
            ("700", Scope { floor: 700, ..VIEW }, V, Count),
            ("300", Scope { floor: 300, ..VIEW }, V, Count),
            ("14d", Scope { days: 14, ..VIEW }, V, Count),
            ("60d", Scope { days: 60, ..VIEW }, V, Count),
            (
                "calls",
                Scope {
                    kinds: CALL,
                    ..VIEW
                },
                V,
                Count,
            ),
            ("ownership", Scope { kinds: OWN, ..VIEW }, V, Count),
            (
                "cross",
                Scope {
                    cross: true,
                    ..VIEW
                },
                V,
                Count,
            ),
            ("exclude", Scope { repos: !1, ..VIEW }, V, Count),
            ("other_version", VIEW, Context { version: 2, ..V }, Count),
            ("regroup", VIEW, Context { hierarchy: 2, ..V }, Count),
            ("all", BASE, V, Count),
            ("sum", VIEW, V, Sum),
            ("members", VIEW, V, Ids),
            ("recompute", VIEW, V, Recomputed),
        ] {
            let p = c.plan(Query { ctx, scope, need });
            println!("{name},{label},{:?},{:?},{}", p.covered, p.route, p.missing);
        }
    }
}
