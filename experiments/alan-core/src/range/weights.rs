//! Optional companion for additive byte attributes. Reconstruct the
//! permutation at each level backwards from the final canonical IDs.
use super::*;
struct Plane {
    values: Vec<u8>,
    prefix: Vec<u64>,
}
impl Plane {
    fn new(values: Vec<u8>) -> Self {
        let mut s = 0;
        let mut prefix = Vec::with_capacity(values.len() / 64 + 1);
        prefix.push(0);
        for chunk in values.as_chunks::<64>().0 {
            s += chunk.iter().map(|&v| v as u64).sum::<u64>();
            prefix.push(s)
        }
        Self { values, prefix }
    }
    fn before(&self, i: u32) -> u64 {
        let i = i as usize;
        self.prefix[i / 64]
            + self.values[i / 64 * 64..i]
                .iter()
                .map(|&v| v as u64)
                .sum::<u64>()
    }
}
pub struct Sums<'a> {
    index: &'a Index,
    planes: Vec<Plane>,
}
impl<'a> Sums<'a> {
    pub fn new(index: &'a Index, value: impl Fn(u32) -> u8) -> Self {
        assert!(index.bounds.is_empty());
        let mut data: Vec<_> = index.ids.iter().map(|&i| value(i)).collect();
        let mut planes = vec![];
        for level in index.levels.iter().rev() {
            let mut next = vec![0; data.len()];
            let mut cursor = [0, level.zeros as usize];
            for (i, x) in next.iter_mut().enumerate() {
                let dest = &mut cursor[((level.ones[i / 64] >> (i % 64)) & 1) as usize];
                *x = data[*dest];
                *dest += 1;
            }
            planes.push(Plane::new(data));
            data = next;
        }
        planes.push(Plane::new(data));
        planes.reverse();
        Self { index, planes }
    }
    pub fn sum(&self, g: &Graph, a: u32, b: u32) -> u64 {
        let (x, y) = pair(a, b);
        let end = g.end[x as usize];
        assert!(end <= y);
        self.visit(
            0,
            0,
            (
                self.index.offsets[x as usize],
                self.index.offsets[end as usize],
            ),
            (y, g.end[y as usize]),
        )
    }
    fn visit(&self, d: usize, k: usize, (l, r): Pair, bounds: Pair) -> u64 {
        let h = self.index.levels.len() - d;
        let a = (k << h) as u32;
        let b = ((k + 1) << h) as u32;
        if l == r || b <= bounds.0 || a >= bounds.1 {
            return 0;
        }
        if bounds.0 <= a && b <= bounds.1 {
            return self.planes[d].before(r) - self.planes[d].before(l);
        }
        let level = &self.index.levels[d];
        let p = level.rank(l);
        let q = level.rank(r);
        self.visit(d + 1, 2 * k, (l - p, r - q), bounds)
            + self.visit(d + 1, 2 * k + 1, (level.zeros + p, level.zeros + q), bounds)
    }
}
