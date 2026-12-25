//! Exact count/sum/membership of a fixed, disjoint endpoint rectangle.
//! The summary, index and rows all refer to the same snapshot and cut.
pub const CALL: u8 = 1;
pub const CO: u8 = 2;
pub const OWN: u8 = 4;
pub const KIND: u8 = 1;
pub const SCORE: u8 = 2;
pub const AGE: u8 = 4;
pub const TEAM: u8 = 8;
pub const REPO: u8 = 16;
pub const ID: u8 = 32;
pub const WEIGHT: u8 = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Scope {
    pub kinds: u8,
    pub floor: u16,
    pub days: u16,
    pub repos: u64,
    pub cross: bool,
    pub payments: bool,
}
pub const BASE: Scope = Scope {
    kinds: CALL | CO,
    floor: 500,
    days: 30,
    repos: u64::MAX,
    cross: false,
    payments: false,
};
pub const VIEW: Scope = Scope {
    kinds: CO,
    floor: 900,
    days: 7,
    ..BASE
};

#[derive(Clone, Copy, Debug)]
pub struct Fact {
    pub kind: u8,
    pub score: u16,
    pub age: u16,
    pub src_repo: u8,
    pub dst_repo: u8,
    pub src_team: u8,
    pub dst_team: u8,
}
impl Scope {
    pub fn valid(self) -> bool {
        self.kinds != 0
            && self.kinds & !(CALL | CO | OWN) == 0
            && self.floor <= 1000
            && self.days > 0
            && self.repos != 0
    }
    pub fn canonical(mut self) -> Self {
        if self.kinds & CO == 0 {
            self.floor = 0
        }
        self
    }
    pub fn and(self, other: Self) -> Self {
        Self {
            kinds: self.kinds & other.kinds,
            floor: self.floor.max(other.floor),
            days: self.days.min(other.days),
            repos: self.repos & other.repos,
            cross: self.cross || other.cross,
            payments: self.payments || other.payments,
        }
        .canonical()
    }
    pub fn within(self, other: Self) -> bool {
        self.valid() && other.valid() && self.and(other) == self.canonical()
    }
    pub fn matches(self, r: &Fact) -> bool {
        self.kinds & r.kind != 0
            && (r.kind != CO || r.score >= self.floor)
            && r.age < self.days
            && self.repos & (1 << r.src_repo) != 0
            && self.repos & (1 << r.dst_repo) != 0
            && (!self.cross || r.src_team != r.dst_team)
            && (!self.payments || r.src_team == 0)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Context {
    pub version: u64,
    pub hierarchy: u64,
    pub policy: u64,
    pub cut: u64,
}
pub const V: Context = Context {
    version: 1,
    hierarchy: 1,
    policy: 1,
    cut: 1,
};
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Need {
    Count,
    Sum,
    Ids,
    Recomputed,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Query {
    pub ctx: Context,
    pub scope: Scope,
    pub need: Need,
}
#[derive(Clone, Copy, Debug)]
pub enum Summary {
    Count,
    CountSum,
    Bounds,
    Histogram,
    Frequency,
}
#[derive(Clone, Copy, Debug)]
pub struct Catalog {
    pub ctx: Context,
    pub base: Scope,
    pub current: Scope,
    pub summary: Summary,
    pub count_index: bool,
    /// None means no grouped records. Some(0) retains row boundaries only.
    pub rows: Option<u8>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Route {
    Visible,
    Index,
    Scan,
    Data,
    Different,
    Unknown,
}
#[derive(Clone, Copy, Debug)]
pub struct Plan {
    pub covered: Option<bool>,
    pub route: Route,
    pub missing: u8,
}
impl Catalog {
    pub fn plan(self, q: Query) -> Plan {
        use Route::*;
        let s = q.scope.canonical();
        let b = self.base.canonical();
        let c = self.current.canonical();
        let reply = |covered, route| Plan {
            covered,
            route,
            missing: 0,
        };
        if !q.scope.valid() || !self.current.within(self.base) || q.need == Need::Recomputed {
            return reply(None, Unknown);
        }
        if self.ctx.version != q.ctx.version || !s.within(b) {
            return reply(Some(false), Data);
        }
        let yes = Some(true);
        if self.ctx != q.ctx {
            return reply(yes, Different);
        }
        if s == c
            && (q.need == Need::Count
                || (q.need == Need::Sum && matches!(self.summary, Summary::CountSum)))
        {
            return reply(yes, Visible);
        }
        if q.need == Need::Count
            && s.kinds == CO
            && s.floor > c.floor
            && (Scope {
                floor: c.floor,
                ..s
            }) == c
            && (matches!(self.summary, Summary::Frequency)
                || (matches!(self.summary, Summary::Histogram) && s.floor.is_multiple_of(100)))
        {
            return reply(yes, Visible);
        }
        if s == b && q.need == Need::Count && self.count_index {
            return reply(yes, Index);
        }
        let mut required = match q.need {
            Need::Sum => WEIGHT,
            Need::Ids => ID,
            _ => 0,
        };
        if s.kinds != b.kinds {
            required |= KIND
        }
        if s.kinds & CO != 0 && s.floor > b.floor {
            required |= SCORE;
            if s.kinds != CO {
                required |= KIND
            }
        }
        if s.days < b.days {
            required |= AGE
        }
        if s.cross != b.cross || s.payments != b.payments {
            required |= TEAM
        }
        if s.repos != b.repos {
            required |= REPO
        }
        let missing = required & !self.rows.unwrap_or(0);
        Plan {
            covered: yes,
            route: if self.rows.is_some() && missing == 0 {
                Scan
            } else {
                Different
            },
            missing,
        }
    }
}
