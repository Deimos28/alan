//! Versioned, immutable evidence and selection. Sessions borrow their
//! snapshot. History is never consulted for an already active group.
use super::{cut::Cut, endpoints::Endpoints, range::weights::Sums, workloads::*, *};
use std::collections::HashSet;
pub struct Projection {
    version: u64,
    selected: Endpoints,
    witness: Option<Endpoints>,
    ids: Option<Vec<u32>>,
    hidden: HashSet<u32>,
}
impl Projection {
    pub fn all(version: u64, parent: Vec<u32>, edges: Vec<Pair>) -> Self {
        Self {
            version,
            selected: Endpoints::build(parent, edges),
            witness: None,
            ids: None,
            hidden: HashSet::new(),
        }
    }
    /// ALAN rule masks. The full graph can still shadow a selected direct edge.
    pub fn masked(version: u64, g: &Graph) -> Self {
        let mut ids = vec![];
        let mut edges = vec![];
        for (i, &(x, y)) in g.edges.iter().enumerate() {
            if !g.filtered[i] && !g.hidden[x as usize] && !g.hidden[y as usize] {
                ids.push(i as u32);
                edges.push((x, y))
            }
        }
        let hidden = (0..g.parent.len() as u32)
            .filter(|x| g.hidden[*x as usize])
            .collect();
        let witness = Some(Endpoints::build(g.parent.clone(), g.edges.clone()));
        Self {
            version,
            selected: Endpoints::build(g.parent.clone(), edges),
            ids: Some(ids),
            witness,
            hidden,
        }
    }
    fn id(&self, j: u32) -> u32 {
        self.ids.as_ref().map_or(j, |v| v[j as usize])
    }
    /// Bounded index-order inspection, translated back into snapshot IDs.
    pub fn page(&self, k: Pair, v: Value, limit: usize) -> Vec<u32> {
        self.selected
            .page((k.0, k.1, v.dashed), 0, limit)
            .into_iter()
            .map(|i| self.id(i as u32))
            .collect()
    }
    pub fn ordered(&self, k: Pair, v: Value) -> Vec<u32> {
        self.selected
            .ordered((k.0, k.1, v.dashed))
            .into_iter()
            .map(|j| self.id(j as u32))
            .collect()
    }
    pub fn weights(&self, f: impl Fn(u32) -> u8) -> Ready<'_> {
        Ready {
            p: self,
            sums: Sums::new(&self.selected.index, |i| f(self.id(i))),
        }
    }
    fn classify(&self, (x, y, d): Key, n: u32, m: &mut Metrics) -> Option<(bool, u32)> {
        let e = &self.selected;
        let (a, b) = (e.owner[x as usize], e.owner[y as usize]);
        if self.hidden.contains(&a) || self.hidden.contains(&b) {
            return None;
        }
        if e.node[a as usize] == x && e.node[b as usize] == y {
            return Some((d, n));
        }
        let direct = e.direct(a, b, m);
        if direct == 0 {
            return None;
        }
        let w = self.witness.as_ref().unwrap_or(e);
        let same = if self.witness.is_some() {
            w.direct(a, b, m)
        } else {
            direct
        };
        (w.crossing(a, b, m) == same).then_some((false, direct))
    }
}
pub struct Ready<'a> {
    p: &'a Projection,
    sums: Sums<'a>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Value {
    pub dashed: bool,
    pub count: u32,
    pub sum: u64,
}
#[derive(Default, Debug, Clone, PartialEq, Eq)]
pub struct Display {
    pub nodes: HashSet<u32>,
    pub groups: HashMap<Pair, Value>,
}
#[derive(Default, Debug)]
pub struct Delta {
    pub version: u64,
    pub added_nodes: Vec<u32>,
    pub removed_nodes: Vec<u32>,
    pub added: Vec<(Pair, Value)>,
    pub removed: Vec<Pair>,
    pub modified: Vec<(Pair, Value)>,
}
impl Delta {
    pub fn apply(&self, v: &mut Display) {
        for x in &self.removed_nodes {
            assert!(v.nodes.remove(x))
        }
        for &x in &self.added_nodes {
            assert!(v.nodes.insert(x))
        }
        for k in &self.removed {
            assert!(v.groups.remove(k).is_some())
        }
        for &(k, w) in &self.added {
            assert!(v.groups.insert(k, w).is_none())
        }
        for &(k, w) in &self.modified {
            assert!(v.groups.insert(k, w).is_some())
        }
    }
    /// Little-endian version and five length-prefixed arrays. Ordered delivery.
    pub fn encode(&self) -> Vec<u8> {
        let mut b = self.version.to_le_bytes().to_vec();
        for nodes in [&self.added_nodes, &self.removed_nodes] {
            b.extend((nodes.len() as u32).to_le_bytes());
            for x in nodes {
                b.extend(x.to_le_bytes())
            }
        }
        b.extend((self.removed.len() as u32).to_le_bytes());
        for (x, y) in &self.removed {
            b.extend(x.to_le_bytes());
            b.extend(y.to_le_bytes())
        }
        for edges in [&self.added, &self.modified] {
            b.extend((edges.len() as u32).to_le_bytes());
            for ((x, y), w) in edges {
                b.extend(x.to_le_bytes());
                b.extend(y.to_le_bytes());
                b.push(w.dashed as u8);
                b.extend(w.count.to_le_bytes());
                b.extend(w.sum.to_le_bytes())
            }
        }
        b
    }
}
pub struct Session<'a> {
    ready: &'a Ready<'a>,
    cut: Cut,
    display: Display,
    pub revisited: usize,
    history: Vec<Option<(Key, u64)>>,
}
impl<'a> Session<'a> {
    pub fn new(ready: &'a Ready<'a>, slots: usize) -> Self {
        let e = &ready.p.selected;
        let mut cut = e.initial();
        cut.journal = Some(vec![]);
        let mut display = Display::default();
        for x in roots(&e.graph) {
            let a = e.owner[x];
            if !ready.p.hidden.contains(&a) {
                display.nodes.insert(a);
            }
        }
        let mut s = Self {
            ready,
            cut,
            display,
            revisited: 0,
            history: vec![None; slots],
        };
        let mut m = Metrics::default();
        for (&k, &n) in &s.cut.groups {
            if let Some((d, count)) = ready.p.classify(k, n, &mut m) {
                let xy = (e.owner[k.0 as usize], e.owner[k.1 as usize]);
                let sum = s.sum(xy, d);
                s.display.groups.insert(
                    xy,
                    Value {
                        dashed: d,
                        count,
                        sum,
                    },
                );
            }
        }
        s
    }
    pub fn display(&self) -> &Display {
        &self.display
    }
    pub fn clear_history(&mut self) {
        self.history.fill(None)
    }
    pub fn bytes(&self) -> (usize, usize) {
        (
            self.cut.bytes()
                + self.display.nodes.capacity() * 5
                + self.display.groups.capacity() * 25
                + self.cut.journal.as_ref().unwrap().capacity() * 12,
            self.history.capacity() * std::mem::size_of::<Option<(Key, u64)>>(),
        )
    }
    fn sum(&self, (x, y): Pair, d: bool) -> u64 {
        let e = &self.ready.p.selected;
        let map = if d { &e.node } else { &e.point };
        self.ready
            .sums
            .sum(&e.graph, map[x as usize], map[y as usize])
    }
    fn slot(&mut self, (x, y): Pair, d: bool) -> Option<&mut Option<(Key, u64)>> {
        let n = self.history.len();
        if n == 0 {
            return None;
        }
        let hash = (x as usize).wrapping_mul(2654435761)
            ^ (y as usize).wrapping_mul(2246822519)
            ^ usize::from(d);
        Some(&mut self.history[hash % n])
    }
    fn descendants(&self, x: u32, out: &mut Vec<u32>) {
        let p = self.ready.p;
        let e = &p.selected;
        for c in children(&e.graph, x as usize) {
            let a = e.owner[c];
            if e.node[a as usize] != c as u32 {
                continue;
            }
            if !p.hidden.contains(&a) {
                out.push(a)
            }
            if self.cut.open.contains(&(c as u32)) {
                self.descendants(c as u32, out)
            }
        }
    }
    pub fn toggle(&mut self, x: u32, m: &mut Metrics) -> Delta {
        self.revisited = 0;
        let p = self.ready.p;
        let e = &p.selected;
        let u = e.node[x as usize];
        let mut d = Delta {
            version: p.version,
            ..Default::default()
        };
        let visible = self.cut.visible(&e.graph, u);
        if visible && self.cut.open.contains(&u) {
            self.descendants(u, &mut d.removed_nodes)
        }
        e.toggle(&mut self.cut, x as usize, m);
        if visible && self.cut.open.contains(&u) {
            self.descendants(u, &mut d.added_nodes)
        }
        // Intermediate links created and removed during restoration never
        // escape the operation. Coalesce on original unordered endpoint pair.
        let mut dirty = HashMap::new();
        for k in self.cut.journal.as_mut().unwrap().drain(..) {
            let xy = (e.owner[k.0 as usize], e.owner[k.1 as usize]);
            let entry = dirty.entry(xy).or_insert(None);
            if let Some(&n) = self.cut.groups.get(&k) {
                *entry = Some((k, n))
            }
        }
        for (xy, latent) in dirty {
            let old = self.display.groups.get(&xy).copied();
            let new = latent.and_then(|(k, n)| p.classify(k, n, m));
            if old.map(|v| (v.dashed, v.count)) == new {
                self.revisited += usize::from(old.is_some());
                continue;
            }
            if let Some(v) = old {
                if let Some(slot) = self.slot(xy, v.dashed) {
                    *slot = Some(((xy.0, xy.1, v.dashed), v.sum))
                }
            }
            if let Some((dashed, count)) = new {
                let sum = match self.slot(xy, dashed).copied().flatten() {
                    Some((k, w)) if k == (xy.0, xy.1, dashed) => {
                        m.hits += 1;
                        w
                    }
                    _ => {
                        m.misses += 1;
                        self.sum(xy, dashed)
                    }
                };
                let v = Value { dashed, count, sum };
                if old.is_some() {
                    d.modified.push((xy, v))
                } else {
                    d.added.push((xy, v))
                }
            } else {
                d.removed.push(xy)
            }
        }
        d.apply(&mut self.display);
        d
    }
    /// A selection/weight replacement keeps the same original forest and IDs.
    /// Invalidate even equal-valued pairs because their underlying IDs may differ.
    pub fn replace(&self, ready: &'a Ready<'a>) -> (Self, Delta) {
        let mut next = Self::new(ready, self.history.len());
        let e = &self.ready.p.selected;
        for &u in &self.cut.open {
            next.toggle(e.owner[u as usize], &mut Metrics::default());
        }
        let (a, b) = (&self.display, &next.display);
        let mut d = Delta {
            version: ready.p.version,
            added_nodes: b.nodes.difference(&a.nodes).copied().collect(),
            removed_nodes: a.nodes.difference(&b.nodes).copied().collect(),
            ..Default::default()
        };
        for k in a.groups.keys() {
            if !b.groups.contains_key(k) {
                d.removed.push(*k)
            }
        }
        for (&k, &v) in &b.groups {
            if a.groups.contains_key(&k) {
                d.modified.push((k, v))
            } else {
                d.added.push((k, v))
            }
        }
        (next, d)
    }
}
