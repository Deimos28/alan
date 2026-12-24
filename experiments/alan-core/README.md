# ALAN Core laboratory

Run `cargo test --release` with Node 24 (native TS stripping) and Rust stable.
The oracle loads the application’s actual visibility module. Inputs are trusted DFS-preorder forests with self-parent roots, stable u32 edge positions and fixed rule masks. Call `View::new` once masks are set. Keep the snapshot immutable. Groups count canonical identities per undirected pair and dash state. Use Graph::ids on demand for inspector order.

On Linux run `cargo run --release -- full 10000 100000 uniform mixed 60 42` for algorithm, leaf count, distinct edge count, distribution, trace, steps and seed. Use at least 10k leaves and up to 32 edges per leaf on average.
