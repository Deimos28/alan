//! Summaries for a disjoint group of records with stored scores 0..=1000.
//! Each buffer starts with its cardinality. A partial interval is never exact.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    Count,
    Bounds,
    Histogram,
    Frequency,
    Sorted,
    Members,
    Slices,
}
use Form::*;
pub const FORMS: [Form; 7] = [Count, Bounds, Histogram, Frequency, Sorted, Members, Slices];
pub const CUTS: [u16; 3] = [700, 900, 950];
pub struct Evidence {
    form: Form,
    buf: Vec<u32>,
}
impl Evidence {
    pub fn build(form: Form, scores: &[u16], ids: std::ops::Range<u32>) -> Self {
        let s = &scores[ids.start as usize..ids.end as usize];
        let mut v = vec![s.len() as u32];
        match form {
            Count => (),
            Bounds => v.extend([
                *s.iter().min().unwrap_or(&1000) as u32,
                *s.iter().max().unwrap_or(&0) as u32,
            ]),
            Histogram | Frequency => {
                let width = if form == Histogram { 100 } else { 1 };
                v.resize(2 + 1000 / width, 0);
                for &x in s {
                    v[1 + x as usize / width] += 1
                }
            }
            Sorted => {
                v.extend(s.iter().map(|&x| x as u32));
                v[1..].sort_unstable()
            }
            Members => v.extend(ids),
            Slices => v.extend(CUTS.map(|t| s.iter().filter(|&&x| x >= t).count() as u32)),
        }
        Self { form, buf: v }
    }
    pub fn bytes(&self) -> usize {
        self.buf.len() * 4
    }
    /// Only valid for disjoint populations from the same score universe.
    pub fn merge(&self, other: &Self) -> Self {
        assert_eq!(self.form, other.form);
        let (a, b) = (&self.buf, &other.buf);
        let mut v = vec![a[0] + b[0]];
        match self.form {
            Bounds => v.extend([a[1].min(b[1]), a[2].max(b[2])]),
            Sorted | Members => {
                v.extend_from_slice(&a[1..]);
                v.extend_from_slice(&b[1..]);
                if self.form == Sorted {
                    v[1..].sort_unstable()
                }
            }
            _ => v.extend(a[1..].iter().zip(&b[1..]).map(|(x, y)| x + y)),
        }
        Self {
            form: self.form,
            buf: v,
        }
    }
    pub fn interval(&self, t: u16) -> (u32, u32) {
        let n = self.buf[0];
        let b = &self.buf[1..];
        if n == 0 || t > 1000 {
            return (0, 0);
        }
        if t == 0 {
            return (n, n);
        }
        let k = t as usize;
        let exact = match self.form {
            Count | Members => return (0, n),
            Bounds if b[0] >= k as u32 => n,
            Bounds if b[1] < k as u32 => 0,
            Bounds => return (1, n - 1),
            Histogram => {
                let high = b[k / 100..].iter().sum::<u32>();
                if !k.is_multiple_of(100) {
                    return (high - b[k / 100], high);
                }
                high
            }
            Frequency => b[k..].iter().sum(),
            Sorted => n - b.partition_point(|&x| x < k as u32) as u32,
            Slices => {
                let mut low = 0;
                let mut high = n;
                for (&cut, &v) in CUTS.iter().zip(b) {
                    if cut >= t {
                        low = low.max(v)
                    }
                    if cut <= t {
                        high = high.min(v)
                    }
                }
                return (low, high);
            }
        };
        (exact, exact)
    }
    /// Returns exact count and number of record scores read in refinement.
    /// The caller supplies membership when it is external to this summary.
    pub fn resolve(&self, t: u16, scores: &[u16], members: std::ops::Range<u32>) -> (u32, u32) {
        let (lo, hi) = self.interval(t);
        if lo == hi {
            return (lo, 0);
        }
        let n = if self.form == Members {
            self.buf[1..]
                .iter()
                .filter(|&&i| scores[i as usize] >= t)
                .count()
        } else {
            assert_eq!(members.len(), self.buf[0] as usize);
            scores[members.start as usize..members.end as usize]
                .iter()
                .filter(|&&x| x >= t)
                .count()
        };
        (n as u32, self.buf[0])
    }
}
