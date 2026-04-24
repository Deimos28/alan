# Rule-Based Styling & Render Pipeline

**Version:** v22  
**Status:** Design — Approved  
**Scope:** Node and edge styling, aggregations, visibility, and render pipeline  
**Last updated:** 2026-04-20

-----

## 1. Rule Architecture & Cascade

Rules are bound to **Target Properties**:

- **Node:** Colour, Size, Visibility
- **Edge:** Colour, Width, Visibility

All properties use **discrete named tokens** from fixed sets defined in
section 7.1. No continuous or free-form values are permitted anywhere.

The `style` property of edges (solid/dashed/dotted) is **reserved** and is
never a user-facing rule target. Its only semantic meaning is: dashed = lifted
edge. Users cannot author rules that change line style.

Each property has an **ordered list of rules**, authored by the user.

Rules are **per-view**. Each view has its own independent rule set for every
property. This is the primary purpose of views: the same graph can be styled
completely differently depending on the analytical lens being applied.
Rules are defined independently per view. There is no cross-view inheritance.

### 1.1 Rule Structure

Every rule — for both nodes and edges — has the same structure:

```
{
  predicate: <boolean expression>,
  property:  <target property>,
  value:     <literal style value>
}
```

- **predicate** — a boolean expression evaluated against the node or edge
  context. If it returns `true`, the rule fires. If `false` or `null`, the
  rule does not fire.
- **property** — the target property to style (Colour, Size, Visibility for
  nodes; Colour, Width, Visibility for edges).
- **value** — a **discrete token** from the fixed set of allowed values for
  that property (see section 7.1). Validated at authoring time against the
  allowed set. Not an expression. One rule produces exactly one outcome.

This separation keeps all logic in the predicate and all outcomes in the value.
`CASE WHEN ... THEN value` expressions are for **derived columns only**, not
for rules. Complex conditional styling is expressed as multiple rules in order.

All style properties use **discrete, named values** — there are no continuous
or free-form values anywhere in the styling system. This constraint:

- Makes literal validation trivial (membership check against a fixed set)
- Enables the colour distance matrix to be precomputed at startup
- Keeps the visual language coherent and consistent across views
- Simplifies the rule editor to pickers with no free-form input

### 1.2 Evaluation Model — Last Match Wins

Rules are evaluated **top-to-bottom**, and **all rules are always evaluated**.

- Each rule whose predicate evaluates to `true` overrides the current value
  with its literal value
- The **final value after all rules have been evaluated** is applied

This creates a **layering model** where later rules override earlier ones.
Users should write broad/default rules first and narrow/exception rules last.

A `TRUE` predicate acts as a default rule that always fires:

```
predicate: "TRUE"              → color: slate    ← fires for every node
predicate: "owner = 'product'" → color: green    ← overrides for product nodes
predicate: "owner = 'platform'"→ color: indigo   ← overrides for platform nodes
```

### 1.3 Null and Invalid Handling

- **Predicate returns `false` or `null` = No Effect.** The rule does not fire
  and the current value is unchanged.
- **Invalid literal value = authoring-time error.** Since values are literals,
  they are validated when the rule is authored, not at runtime. An invalid
  literal (e.g. `'not-a-colour'` for a Colour property) is flagged immediately
  in the rule editor and the rule cannot be saved until corrected.
- **Predicate evaluation errors = No Effect + Warning.** If a predicate
  expression fails at runtime (e.g. a type error due to unexpected null data),
  the rule does not fire. **Warning deduplication is mandatory**: the evaluator
  batches predicate errors internally and emits one summary payload per rule
  per evaluation pass:

  ```
  { ruleId: 'rule_1', property: 'color', type: 'PredicateError',
    affectedNodes: 50000, example: 'node: A.core.rx -- null in expression' }
  ```

  The UI renders one warning banner per rule, never one per node. Emitting
  per-node warnings will lock the React render cycle and crash the browser on
  any realistically-sized graph.

### 1.4 Default Value

Each property starts with a **default value** from the base stylesheet.

If no rule produces a value, the default is used.

### 1.5 Manual Overrides

Users may directly style individual nodes or edges.

- Manual overrides are applied **after rule evaluation**
- They **take precedence over all rules**
- They are **not represented as user-visible rules**

Conceptually, they behave like a final override layer.

### 1.6 Consequences of Last-Match-Wins

This model has several important consequences:

- There is **no short-circuiting**
- Rules are best thought of as **layers**, not as filters
- Broad/default rules should appear early
- Narrow/specific exceptions should appear late
- Manual overrides are naturally modelled as the final layer

This is intentionally closer to CSS-like override behaviour than to a
first-match decision tree. Note that because all rules are always evaluated,
**authoring cost matters**: a view with many complex rules will be slower to
render than a view with few simple rules. See section 6.4 for the formal cost
model.

### 1.7 Projection and Views

The full data model for styling is:

```
Data source (columns + rows)
  └── Projection (hierarchy columns + edge rules)
        └── View (layout + rule sets + manual overrides)
```

#### Projection

Defines the canonical graph structure:

- Hierarchy definition (which columns define levels)
- Edge rules (which column defines connections)

#### View

Each view is fully independent. Each view has:

- A **name** (user-defined, e.g. "Coupling", "Ownership", "Coverage")
- A **layout** (node positions, collapsed state, viewport)
- **Rule sets** per target property (independent ordered lists)
- **Manual overrides** per node/edge

#### Rule Ownership

- Rules are defined per view
- Rules are ordered per view
- Editing a rule affects only that view
- Reordering rules affects only that view
- Duplicating a view copies its complete rule sets and layout

Views are fully independent. The only thing views share is the canonical graph
they are projecting over.

#### Projection Model

A projection partitions rows into **equivalence classes** based on grouping
column values. Each node in the graph represents one equivalence class. The
mapping from rows to nodes is therefore **many-to-one**: nodes are not
guaranteed to correspond one-to-one with rows, but instead represent all rows
that share the same grouping values. This is the intended model and must be
assumed throughout the system.

#### View Lifecycle

- **New view** — blank layout, no rules.
- **Duplicate view** — copies layout and complete rule sets; diverges independently.
- **Switch view** — canvas and middle panel update instantly, no animation.
- **Delete view** — requires confirmation; cannot delete the last view.
-----

## 2. Evaluation Context

Each rule is evaluated against a synthetic context for a node or edge.

### 2.1 Node Types

#### Leaf Nodes

Leaf nodes correspond to rows in the canonical dataset. They receive:

- Source columns
- Derived columns

Rows may originate from import or be created in-app. **Origin has no semantic
effect once the row exists.** All rows behave identically for grouping,
aggregation, and styling.

A leaf node may represent **one or more rows** if those rows share identical
grouping column values. The projection coalesces them into a single node.
All operations on the node apply to all underlying rows.

#### Intermediate (Grouping) Nodes

Intermediate nodes are created by the projection when multiple rows share the
same value at a given hierarchy level. They receive:

- Values for their grouping columns
- `null` for all other columns


### 2.2 Available Data

Expressions may reference:

- **Source columns**
- **Derived columns**
- **Aggregate functions**
- **System variables** (prefixed with `@`)

Derived columns are evaluated **before graph construction** and **cannot
reference aggregates or system variables**. This guarantees an acyclic
evaluation model:

`raw data -> derived columns -> graph -> aggregates -> styling`

Expressions **may not** reference computed style properties. Each property
is evaluated independently — no cross-property dependencies are permitted.

### 2.3 System Variables

System variables reflect the **structural state** of the canonical graph,
not the current rendered state. Visibility, collapse state, and manual
overrides have no effect on system variable values.

Available in all node contexts:

|Variable           |Type   |Description                                                     |
|-------------------|-------|----------------------------------------------------------------|
|`@is_leaf`         |boolean|True if the node has no children in the canonical graph         |
|`@child_count`     |number |Number of **direct** children in the canonical graph            |
|`@descendant_count`|number |Number of **all** descendants (recursive) in the canonical graph|
|`@depth`           |number |Depth in the hierarchy (`root = 0`)                             |

All counts are structural — they are computed from the canonical graph and
are unaffected by collapse state, visibility rules, or view configuration.

### 2.4 Edge Context and Symmetric Evaluation

Edge rules evaluate against a **dual endpoint context**. The two endpoints are
exposed as `a.` and `b.` prefixes — deliberately unordered labels that carry
no implication of direction or precedence.

Available in the predicate expression:

- `a.<column>` and `b.<column>` — source columns and derived columns for each
  endpoint node
- `a.@depth`, `b.@depth`, `a.@child_count`, etc. — system variables per endpoint
- `a.SUM(calls)`, `b.MAX(loc)`, etc. — aggregate values per endpoint subtree

**Symmetric evaluation.** An edge predicate `f(a, b)` is evaluated **twice**:
once with the endpoints in their natural assignment, once with them swapped.
The rule fires if and only if:

```
f(a,b) OR f(b,a)
```

using standard three-valued (SQL) OR semantics:

| f(a,b) | f(b,a) | result |
|--------|--------|--------|
| true   | any    | true   |
| any    | true   | true   |
| false  | false  | false  |
| null   | false  | null   |
| null   | null   | null   |

The rule fires on `true`. It does not fire on `false` or `null`. A `null`
result from one orientation does not block the rule if the other orientation
returns `true`. Symmetry is **guaranteed by construction**: the user writes
one predicate expression; the engine evaluates it in both orientations. The
user need not think about ordering at all.

Edge rules may **not** reference computed style properties. The `style`
property (line style) is reserved and never available in edge rule contexts.

### 2.5 Context Stability

The rule evaluator always sees a stable, precomputed context:

- Derived columns are already computed
- Aggregates are already attached
- System variables are already known
- No rule evaluation step is allowed to mutate the context for later rules

This ensures rule evaluation is deterministic and independent of batching or
incremental execution strategies.

-----

## 3. Aggregations (Bottom-Up Rollup)

Aggregate functions operate on the **subtree** of a node in the canonical graph.

### 3.1 Supported Functions

- `SUM(column)`
- `COUNT(column)` — counts non-null values
- `AVG(column)` — arithmetic mean of non-null values
- `MEDIAN(column)` — median of non-null values
- `MIN(column)`
- `MAX(column)`

### 3.2 Semantics

**Aggregations always reflect the canonical graph, not the current view.**
For nodes representing multiple rows (due to projection coalescing), aggregate
functions operate over all underlying rows — not just one representative row.
Hidden nodes, collapsed nodes, and rule-excluded nodes are all included in
aggregations. This is consistent with the principle that styling rules do not
depend on each other: if `SUM` excluded rule-hidden nodes, its value would
depend on the visibility rule, creating a cross-property dependency.

For example: if a visibility rule hides all test files, `COUNT(file)` on a
parent node still counts those test files. Users who want a “visible-only”
aggregate should create a derived boolean column (for example `is_test`) and
filter explicitly inside their expression.

Additional rules:

- Operate only on **valid values for the function**
- Ignore `null` values
- Never throw at runtime

Edge cases:

- `SUM(all_null)` -> `null`
- `SUM(non_numeric)` -> `null`
- `AVG(all_null)` -> `null`
- `MEDIAN(all_null)` -> `null`
- `MIN(all_null)` -> `null`
- `MAX(all_null)` -> `null`

Invalid or meaningless aggregations return `null`.

### 3.3 Leaf Node Behaviour

For leaf nodes, aggregate functions return the node’s own value:

- `SUM(x)` -> own value of `x`
- `MIN(x)` -> own value of `x`
- `MAX(x)` -> own value of `x`
- `AVG(x)` -> own value of `x`
- `MEDIAN(x)` -> own value of `x`
- `COUNT(x)` -> `1` if `x` is non-null, else `0`

### 3.4 Evaluation Mechanics

Aggregations are **precomputed** via a bottom-up rollup pass (Step 2 of the
render pipeline), before any styling is evaluated:

1. Traverse the hierarchy from leaves to root
1. Compute aggregate values for each node
1. Cache results on the node
1. During rule evaluation, aggregates are read in **O(1)**

The rollup stores sufficient intermediate state to compute each aggregate
efficiently. Implementation notes by function:

- `SUM`, `MIN`, `MAX`: store a running accumulator — O(1) space per node.
- `COUNT`: store a running integer — O(1) space per node.
- `AVG`: store sum + count — O(1) space per node.
- `MEDIAN`: Must be deterministic (same inputs always produce the same output).
  May use an approximate algorithm (e.g. t-digest or reservoir sampling) for
  scalability. Exact computation is allowed when feasible. The implementation
  strategy is engine-defined.

### 3.5 Aggregates Are View-Invariant

Aggregate values are properties of the canonical graph, not of a particular view.

That means:

- The same node has the same aggregate values in every view
- Aggregate results are unaffected by collapse, visibility, or manual styling
- A cached aggregate can be safely reused across views as long as the canonical
  graph and derived columns have not changed

-----

## 4. Visibility, Collapse, and Edges

Visibility and collapse are **independent concepts** with a defined interaction.

### 4.1 Visibility vs Collapse

|State                            |Behaviour                                                       |
|---------------------------------|----------------------------------------------------------------|
|Visible = true, Collapsed = false|Normal rendering                                                |
|Visible = true, Collapsed = true |Node rendered as collapsed; children hidden; edges lifted       |
|Visible = false                  |Node removed from render (`display: none`); layout is unaffected|

Hidden nodes use `display: none` semantics — they do not occupy space in the
rendered output. However, their positions are still computed and reserved during
the layout step, which runs before visibility is applied. This ensures that
toggling visibility does not cause unrelated nodes to shift.

### 4.2 Precedence Rule

> **Hidden overrides collapsed**

- Hidden nodes do **not** participate in edge lifting
- Hidden nodes are treated as if they do not exist in the rendered graph

### 4.3 Edge Visibility — No Ghost Edges

Edges are visible **only if both endpoints are visible**.

- If either endpoint is hidden, the edge is **removed**
- Edges connected to hidden nodes are **not lifted**
- No edge is rendered without two visible endpoints

### 4.4 Consequence for Collapsed Nodes with Hidden Descendants

If node `A` is collapsed and its child `Ca` is rule-hidden, the edge `Ca-B`
is culled before lifting. The lifting step therefore never lifts it to `A`.

This is intentional: a collapsed node appears unconnected via edges that belong
to hidden descendants. Users who want the edge to be visible should make the
descendant visible or draw a direct edge at the parent level.

-----


## 4.5 Node Reparenting

Reparenting is the act of dragging a node onto another node in the canvas,
making it a child of the target. This is a **structural mutation** of the
canonical dataset, not a view-level operation.

### 4.5.1 Semantics

Reparenting a node changes the values of its **grouping columns** in the
canonical dataset to match the new parent's path. If the node represents
multiple rows (due to coalescing), all underlying rows are updated consistently. For example, if the
projection groups by `(team, module, file)` and a file node is dragged from
team `platform` into team `product`, the row's `team` column is updated to
`product`.

Precise rules:

- The dragged node's grouping column values are updated to match the target
  parent's path at every level above the node's own level.
- Non-grouping columns (source data columns) are not affected.
- Derived columns are re-evaluated after the mutation, since they may depend
  on the updated grouping columns.
- Aggregates are recomputed bottom-up from the affected subtrees.
- All views re-render from the updated canonical graph.

### 4.5.2 Intermediate Node Lifecycle

Reparenting may create or destroy intermediate grouping nodes:

- If the target parent is a new grouping value that no other row belongs to,
  a new intermediate node is created automatically.
- If the source parent loses all its children as a result of the move, the
  source intermediate node is removed from the graph.
- These structural changes propagate to all views.

### 4.5.3 Reversibility

Reparenting is undoable via the undo stack. A single undo step restores:

- The original grouping column values in the canonical dataset
- The original graph structure (including any intermediate nodes that were
  created or destroyed)
- All derived column values and aggregates
- **All manual overrides that were discarded due to coalescing** — the undo
  entry stores a pre-coalesce snapshot of override state for all affected nodes

The entire reparenting operation (which may touch hundreds of rows) counts as
**one undo step**. The undo stack is transactional: one user gesture, one
undo entry.

### 4.5.4 Projection Semantics: Row Coalescing

The projection defines a **many-to-one mapping** from rows to nodes.

Multiple rows may share the same values for all grouping columns. When they do,
they are **coalesced into a single node** in the graph. A node therefore
represents:

- **exactly one row** — if its grouping values are unique in the dataset, or
- **a set of rows** — if multiple rows share the same grouping values

All operations on a node apply to all underlying rows:

- **Aggregates** operate over all rows represented by the node (this is
  already the natural behaviour of the bottom-up rollup)
- **Reparenting** updates the grouping column values of all underlying rows
- **Manual overrides** apply visually to the node, not individually to rows
- **Derived columns** are re-evaluated for all affected rows after mutation

This model matches real-world data: duplicate grouping paths are common and
are a valid, expected input. The projection squashes them into a single
visual node rather than rejecting them.

**Node as the smallest addressable unit.** A node is the smallest addressable
unit in the graph. Individual rows within a node are not independently
addressable in the UI. All operations — styling, overrides, reparenting,
selection — apply to the node as a whole and therefore apply to all underlying
rows equally. This is a fundamental constraint of the coalescing model: once
rows are projected into a node, they are indistinguishable from each other
within the graph.

**Manual override collision resolution.** When a reparenting operation causes
two previously distinct nodes to coalesce into one (because their grouping
column values become identical), any manual style overrides on either of the
source nodes are **discarded**. The coalesced node starts with no overrides
and takes its style entirely from rule evaluation.

Rationale: a manual override is a property of a specific node identity. When
that identity ceases to exist as a distinct entity, the override has no
coherent meaning. Keeping one arbitrarily would produce non-deterministic,
flickering state depending on operation order. Discarding is the only policy
that is both deterministic and semantically honest.

### 4.5.5 Constraints

- A node cannot be reparented onto one of its own descendants (cycle prevention).
- A node cannot be reparented onto itself.
- If the dragged node has collapsed or hidden descendants, the UI must display
  a warning during the drag gesture: "This node has hidden descendants.
  Reparenting will move them too." The move proceeds normally — hidden
  descendants move with the node in the canonical dataset — but the user must
  be aware that invisible rows are being relocated.
- Reparenting a non-leaf (grouping) node moves the **entire subtree**. This is
  intentionally a bulk data mutation: all underlying rows' grouping column
  values are updated to reflect the new path. If the node represents multiple
  rows, all are updated consistently.
- If reparenting causes multiple rows to share identical grouping column values,
  those rows are coalesced into a single node after the operation. This is
  allowed and expected behaviour, not an error.
- **If coalescing will occur, the UI must show a confirmation dialog** before
  executing the reparent, warning the user that manual overrides on the
  affected nodes will be discarded (and can be restored via undo). The user
  must explicitly confirm before the operation proceeds.


### 4.5.6 Relationship to Views

Reparenting mutates the canonical graph, which is shared across all views.
The structural change is therefore visible in every view immediately. Layout
positions for the moved node and its descendants are reset to auto-layout in
all views, since their previous positions no longer correspond to a valid
location in the updated hierarchy.

## 4.6 Lifted Edge Style Inheritance

A lifted edge is always rendered **dashed** — this is a semantic encoding
reserved by the system and not overridable by user rules. However, the colour
and width of a lifted edge are derived from the underlying direct edges it
represents.

### 4.6.1 Homogeneous case

If all underlying direct edges that map to a given lifted edge have
**identical** computed colour and width, the lifted edge inherits those values
and is rendered as a dashed line in that colour and width.

### 4.6.0 Colour distance precomputation

Because all colours are drawn from a fixed palette (section 7.1), the pairwise
perceptual distance between every pair of palette colours can be computed
**once at startup** and stored in a lookup table. Finding the most visually
distinct pair in any edge bundle is then O(N) lookups into this table, where N
is the number of distinct colours in the bundle. No runtime colour parsing or
O(N²) distance matrix computation is required during the render cycle.

### 4.6.2 Heterogeneous case

If the underlying direct edges have **differing** computed colour or width, the
lifted edge must signal this heterogeneity to the user. The rendering must be:

- **Truthful** — it must not imply that one style dominates. "Most common
  colour wins" is explicitly rejected as it would mislead the user.
- **Informative** — the user must be able to tell at a glance that this lifted
  edge represents multiple differently-styled connections.

The specific visual treatment is a rendering decision specified in section 11.5.
The semantic requirement is only that the heterogeneous state be visibly
distinguishable from the homogeneous state.

### 4.6.3 Style reservation

The `style` property (solid/dashed/dotted) is **never** user-configurable for
edges. Its only meaning in the system is:

- **Solid** — direct edge between two visible nodes
- **Dashed** — lifted edge (one or both endpoints are collapsed ancestors)

User-authored edge rules may target Colour, Width, and Visibility only.

## 5. Render Pipeline

To ensure deterministic behaviour, rendering follows this exact sequence.

### Step 1 — Parse & Group

- Load source data
- Evaluate derived columns (in topological order)
- Build hierarchical graph
- **Garbage-collect orphaned manual overrides** — for every view, remove any
  keys from `manualOverrides` whose node or edge ID no longer exists in the
  newly-built graph. This must run before layout and styling so that stale
  overrides never influence any downstream step. Without this pass, aggressive
  reparenting and renaming will bloat the `.buda.zip` file with orphaned
  override entries indefinitely.

### Step 2 — Aggregate

- Perform bottom-up rollup across the canonical graph
- Compute `SUM`, `COUNT`, `AVG`, `MEDIAN`, `MIN`, `MAX` for every node
- Attach results to nodes
- This step is unaffected by visibility, collapse, or view configuration

### Step 3 — Layout

- Compute node positions and layout topology
- **Ignore styling** during layout, including Size and Visibility
- All nodes participate in layout regardless of their eventual visibility
- This ensures toggling visibility does not cause layout shifts

### Step 4 — Style (Eager Evaluation)

For each property, per node or edge:

```text
value = default

for rule in rules:              # top to bottom, no short-circuit
    result = evaluate(rule, context)
    if result is valid and non-null:
        value = result

if manual_override exists:
    value = manual_override

write value to node_or_edge
```

All rules are always evaluated. There is no short-circuiting.

### Step 5 — Cull Edges

- Remove edges where `source.visible == false` or `target.visible == false`
- Culled edges do not participate in lifting

### Step 6 — Lift Edges

- Apply collapse lifting to remaining (non-culled) edges
- Only visible nodes participate in lifting
- For each lifted edge, collect the computed styles (colour, width) of all
  underlying direct edges it represents, then apply **lifted edge style
  inheritance** (see section 4.6)

### Step 7 — Render

- Push final state to Cytoscape

### 5.1 Why This Order Matters

This order is not an implementation detail; it is part of the semantics.

- Aggregates must happen before styling so aggregate functions are stable
- Layout must happen before visibility so hidden nodes leave spatial gaps
- Edge culling must happen before lifting so hidden descendants do not create
  ghost edges through visible collapsed ancestors

Changing the order would change the meaning of the system.

-----

## 6. Design Constraints & Invariants

### 6.1 Unidirectional Data Flow

Styling is a pure projection:

```text
Data -> Graph -> Aggregates -> Layout -> Styling -> Edge Culling -> Edge Lifting -> Render
```

Invariants:

- Styling never mutates graph structure
- Renderer does not influence rule evaluation
- Aggregates are computed from canonical graph data only, never from rendered state
- Orphaned manual overrides are garbage-collected at Step 1, before any other
  step reads override data. No stale override may influence layout, styling,
  or aggregation.

### 6.2 No Cross-Property Dependencies

- Rules for a property cannot depend on other computed properties
- Each property is evaluated independently
- This guarantees that rule evaluation order across properties is irrelevant

### 6.3 Layout Independence

- Layout is computed before styling and is unaffected by it
- Size rules are purely visual and do not influence node positions
- Visibility rules do not cause layout reflow

### 6.4 Total Evaluation

- All rules are always evaluated for every node and edge
- No short-circuiting is permitted
- This ensures the last-match-wins model is consistent and predictable
- **Evaluation cost scales as O(nodes x rules x expression complexity).** This
  is intentional. Implementations must account for this cost explicitly;
  rules are not free. Phase 6 addresses mitigation strategies.

### 6.5 Null as Universal “No Value”

- `null` represents absence or invalidity
- Invalid operations degrade to `null`
- Rules rely on `null` for pass-through behaviour

### 6.6 Structural Counts Are View-Invariant

- `@child_count`, `@descendant_count`, and all aggregate functions reflect the
  canonical graph
- They are identical across all views and unaffected by collapse, visibility,
  or any styling decision

### 6.10 Projection Edits Are Destructive

Editing the projection (adding, removing, or reordering hierarchy columns or
changing the edge rule) rebuilds the canonical graph from scratch. This has
the following consequences across all views simultaneously:

- All view **layouts are reset** to auto-layout, since existing node positions
  no longer correspond to valid nodes in the rebuilt graph
- All **aggregates are recomputed**
- Orphaned **manual overrides are garbage-collected** (Step 1)
- **Derived columns are re-evaluated**

The UI must show a confirmation dialog before any projection edit: *"Editing
the projection will reset all view layouts and recompute all aggregates. This
affects all views. Proceed?"* The operation is undoable as a single undo step.

### 6.7 Determinism

Given identical canonical graph data and rule sets, evaluation produces identical
results independent of execution order or batching.

### 6.11 Manual Overrides Are Tied to Node Identity

Manual overrides are properties of a specific node identity (its grouping column
path). They are not stable under structural edits that change that identity:

- Reparenting a node may cause it to coalesce with another node, discarding
  all overrides from both source nodes (section 4.5.4).
- Editing the projection rebuilds the graph; if a node's identity changes (its
  grouping path no longer maps to the same node), its overrides are
  garbage-collected as orphaned (Step 1).

This is a user-facing invariant, not just an implementation detail. Users should
be aware that manual overrides are not permanent: structural edits can discard
them. Undo restores them; projection edits do not.

### 6.8 No Renderer-Owned Semantics

The renderer is a sink, not a source of meaning.

- Cytoscape fallback behaviour is not part of rule semantics
- Rule validity is decided by the styling engine, not by Cytoscape parsing
- Nothing that matters semantically may live only in the rendering layer

### 6.9 Caching is Non-Semantic

Any caching or memoization applied during rule evaluation is strictly an
internal implementation detail:

- Caching must be semantically transparent — identical inputs must always
  produce identical outputs regardless of whether a cached path was taken.
- Cache structures must be flushed or safely isolated between full render
  pipeline passes to prevent stale state.
- No caching strategy may be visible to the user or affect the rule
  authoring model.
- `@` system variables are **node-constant** (same value for a given node
  across all rules in a pass) but **not pass-constant** (they differ between
  nodes). Do not treat `@is_leaf` or `@depth` as pass-invariant constants.
  Only expressions with zero column references and zero `@` references
  (e.g. `TODAY()`, `DATE_ADD(TODAY(), -30)`) are genuinely pass-invariant.

-----

## 7. Discrete Style Token Sets

All styleable properties use named tokens drawn from fixed sets defined here.
No continuous or free-form values are permitted. The exact tokens are a design
decision; the mechanism — discrete, named, fixed at build time — is
architectural and normative.

### 7.1 Colour Palette

Exactly **16 named colours** are available for all colour properties (node
colour and edge colour). Custom hex values, RGB strings, CSS colour names, and
any other colour format are not permitted.

The palette is defined once at build time and shared across the entire
application. No view, rule, or override may reference a colour outside this
set.

**Normative constraints:**

- Exactly 16 colours
- Each colour has a stable machine name (e.g. `red`, `blue`, `slate`) used
  in rule definitions and persisted JSON
- Each colour has a display label and a hex value for rendering
- The palette must include sufficient contrast between all pairs to support
  legible lifted edge stripe rendering
- Pairwise perceptual distances between all palette colours are precomputed
  at startup (120 pairs) using a standard colour distance metric
  (CIEDE2000 or Euclidean distance in HSL space) and cached as a lookup table

**Reference palette (non-normative — exact values are a design decision):**

| Token    | Display name | Reference hex |
|----------|-------------|---------------|
| `slate`  | Slate        | `#64748b`     |
| `grey`   | Grey         | `#6b7280`     |
| `red`    | Red          | `#ef4444`     |
| `orange` | Orange       | `#f97316`     |
| `amber`  | Amber        | `#f59e0b`     |
| `yellow` | Yellow       | `#eab308`     |
| `lime`   | Lime         | `#84cc16`     |
| `green`  | Green        | `#22c55e`     |
| `teal`   | Teal         | `#14b8a6`     |
| `cyan`   | Cyan         | `#06b6d4`     |
| `blue`   | Blue         | `#3b82f6`     |
| `indigo` | Indigo       | `#6366f1`     |
| `violet` | Violet       | `#8b5cf6`     |
| `purple` | Purple       | `#a855f7`     |
| `pink`   | Pink         | `#ec4899`     |
| `white`  | White        | `#f8fafc`     |

### 7.2 Node Size Tokens

Exactly **5 named sizes** are available for the node Size property.

**Normative constraints:**

- Exactly 5 sizes
- Each size has a stable machine name used in rule definitions and persisted JSON
- Actual pixel dimensions are a rendering decision, not part of this spec
- Sizes must be visually distinguishable at typical zoom levels

| Token | Display name |
|-------|-------------|
| `xs`  | Extra small  |
| `s`   | Small        |
| `m`   | Medium (default) |
| `l`   | Large        |
| `xl`  | Extra large  |

### 7.3 Edge Width Tokens

Exactly **5 named widths** are available for the edge Width property.

**Normative constraints:**

- Exactly 5 widths
- Each width has a stable machine name used in rule definitions and persisted JSON
- Actual pixel stroke widths are a rendering decision

| Token      | Display name |
|------------|-------------|
| `hairline` | Hairline     |
| `thin`     | Thin         |
| `medium`   | Medium (default) |
| `thick`    | Thick        |
| `heavy`    | Heavy        |

### 7.4 Visibility Tokens

| Token     | Display name |
|-----------|-------------|
| `visible` | Visible (default) |
| `hidden`  | Hidden       |

---

## 8. Future Extensions (Explicitly Supported by This Model)

*Note: style-related extensions are constrained to the discrete token sets defined in section 7. Any new property or token must be added to section 7 before it can be referenced in rules.*

The model supports the following, even if not immediately implemented:

- Edge styling rules (colour, width, style, visibility)
- Additional aggregate functions
- Additional system variables
- Rule debugging UI (trace which rules matched and which value won)
- Per-node rule override inspection (“why is this node red?”)
- Auto-layout rules (separate from styling, not yet designed)

-----

## 9. Phased Implementation Plan

This plan is ordered by dependency and by risk reduction. The aim is to get
correct semantics early, then layer UI and performance improvements on top.

### Phase 0 — Foundations and data model

Goal: introduce the core data structures needed to support styling without yet
building the full user-facing rule system.

Deliverables:

- Extend the canonical node model to hold:
  - derived column values
  - system variables
  - cached aggregate values
  - computed style outputs per property
  - manual overrides (per-node, per-view)
- Define the view model:
  - `id`
  - `name` (user-defined string)
  - `layout` (node positions, collapsed state, viewport)
  - `ruleSets`: per target property, an ordered list of rule definitions
    (`{ id, expression, targetProperty }`)
  - `manualOverrides`: map of node/edge id → per-property override values
- Define internal types for:
  - target properties
  - rule results
  - validation status
  - evaluation context
- Decide the persisted JSON shape for:
  - per-view rule sets (ordered arrays, one per target property)
  - per-view manual overrides
  - cached vs non-cached computed values
- Define the undo/redo stack model:
  - **Transactional undo**: every user gesture produces exactly one undo step,
    regardless of how many underlying mutations it triggers. A reparent of a
    500-node subtree is one undo step, not 500. A bulk style override applied
    to 100 selected nodes is one undo step, not 100.
  - **Pre-coalesce snapshots**: when a reparenting operation triggers coalescing,
    the undo entry must store the pre-coalesce override state for all affected
    nodes so that undoing the reparent fully restores those overrides.
  - **View-scoped history**: undo/redo operates within the context of the
    canonical graph and all views simultaneously. View switches do not clear
    the undo stack.

**Technology decisions (see Annex A for full rationale):**

- **State management: Zustand.** Single coherent store matching ALAN's
  top-down data model. Selector-based subscriptions prevent unnecessary
  re-renders. Natural Immer integration for structural sharing.
- **Undo/redo: Immer patches via `produceWithPatches`.** Memory-efficient
  patch pairs for most operations. Pre-coalesce override snapshots stored
  as a side-channel field in the undo entry:

  ```typescript
  type UndoEntry = {
    patches: Patch[];
    inversePatches: Patch[];
    preCoalesceSnapshot?: {
      nodeId: string;
      overrides: Record<TargetProperty, StyleToken>;
    }[];
  };
  ```

- **Volatile cache: `RuntimeRenderState` singleton — `Map<string, CachedValues>`
  outside the React/Zustand state tree.** Keyed on stable node ID strings.
  Cleared entirely at the start of Step 1 of every render pipeline pass.
  Never persisted. Mutations to this cache do not trigger React re-renders.

  ```typescript
  class RuntimeRenderState {
    static aggregates   = new Map<string, Record<string, number | null>>();
    static computedStyles = new Map<string, Record<TargetProperty, StyleToken>>();
    static systemVars   = new Map<string, SystemVariables>();
    static clear() {
      RuntimeRenderState.aggregates.clear();
      RuntimeRenderState.computedStyles.clear();
      RuntimeRenderState.systemVars.clear();
    }
  }
  ```

Tests:

**Data model:**
- Serialization/deserialization round trips for the full view model (rule sets,
  manual overrides, layout, activation flags)
- Backward compatibility: files with no rules, files from earlier schema
  versions load without error
- Type-level and pure-function tests for all internal model helpers

**Undo/redo — core mechanics:**
- Undo/redo a rule add, edit, delete, and reorder — state fully restored
- Undo/redo a manual override set and clear — state fully restored
- Undo/redo a visibility toggle — state fully restored
- Multiple sequential undos restore state in correct reverse order
- Redo after undo re-applies correctly; redo stack clears on new gesture
- View switch does not clear undo stack

**Undo/redo — reparenting (highest risk):**
- Reparent a single leaf node: undo restores original grouping column values,
  original graph structure, derived column values, and aggregates
- Reparent a non-leaf grouping node (subtree move): all descendants restored,
  intermediate nodes recreated or removed correctly
- Reparent that triggers coalescing: undo restores pre-coalesce override state
  for all affected nodes from the stored snapshot
- Reparent with hidden descendants: hidden rows move and are restored correctly
- Reparent then edit a rule then undo twice: state correct at each step

**Undo/redo — derived columns:**
- After reparent, derived columns re-evaluate for affected rows; undo restores
  original derived column values
- A derived column that references a grouping column (e.g. `CONCAT(team, '/',
  module)`) re-evaluates correctly after reparent and after undo
- Derived column evaluation failure (null input) does not corrupt undo state

**Undo/redo — bulk operations:**
- Bulk override on 100 nodes: one undo step restores all 100 nodes
- Bulk override followed by reparent: two undo steps, each correct

Exit criteria:

- The in-memory and persisted data model can represent the full spec
- All undo/redo test cases pass, including all reparenting and derived column
  scenarios above
- A reparent that triggers coalescing followed by undo fully restores all
  discarded manual overrides
- No undo operation leaves derived columns or aggregates in a stale state

### Phase 1 — Rule evaluator core (no UI)

Goal: implement the rule engine semantics in isolation, before wiring it into
rendering or editing flows.

Deliverables:

- Property-specific rule evaluator with:
  - last-match-wins semantics
  - `null` passthrough
  - invalid-as-null semantics
  - manual override precedence
- Validation layer for target-property-specific outputs
- Deterministic evaluation over node and edge contexts
- Basic rule trace object for debugging and tests

Tests:

- Pure-function tests for:
  - rule ordering
  - invalid values
  - manual override precedence
  - no short-circuit behaviour
- Property-based tests for determinism and invariants
- Snapshot-style tests for rule traces

Exit criteria:

- Given a context and a rule list, the engine produces the correct final value
  and diagnostics without involving Cytoscape

### Phase 2 — Aggregation engine

Goal: implement the bottom-up rollup and make aggregate values available to the
rule evaluator.

Deliverables:

- Bottom-up rollup traversal over the canonical graph
- Cached support for:
  - `SUM`
  - `COUNT`
  - `MIN`
  - `MAX`
  - `AVG`
  - `MEDIAN`
- Leaf-node aggregate semantics
- Structural system variables:
  - `@is_leaf`
  - `@child_count`
  - `@descendant_count`
  - `@depth`

**Technology decision — MEDIAN (see Annex A for full rationale):**

Implement `MEDIAN` using **exact sort** for Phase 2. Collect all leaf values
into an array during rollup; sort and return the middle value. Simple,
correct, and fast enough for the primary use case (Mistral codebase,
< 10,000 nodes).

Add a console warning when a `MEDIAN` subtree exceeds 10,000 leaf nodes:
`"MEDIAN on large subtree (N nodes) — consider switching to t-digest in
Phase 6."` This is the instrumented trigger for the Phase 6 decision point.

If Phase 6 profiling confirms `MEDIAN` is a bottleneck, switch to **t-digest**
with a fixed merge order (left child before right child) to preserve
determinism. See Annex A section A.3 for the full algorithm comparison.

Tests:

- Pure-function tests on small hand-built hierarchies
- Edge-case tests for null-heavy and non-numeric data
- `MEDIAN` correctness tests against known sorted arrays
- `MEDIAN` determinism tests (same input always produces same output)
- Property-based tests comparing aggregate outputs against a simple reference implementation
- Cross-view invariance tests

Exit criteria:

- Aggregate and structural values are correct, cached, and accessible in O(1)
  from the evaluator
- `MEDIAN` produces correct results for all test cases and is deterministic

### Phase 3 — Render pipeline integration (internal only)

Goal: wire the evaluator and rollup into the render pipeline without yet adding
a rich editor UI.

Deliverables:

- Update the render pipeline to follow the specified order:
1. Parse & Group
1. Aggregate
1. Layout
1. Style
1. Cull Edges
1. Lift Edges
1. Render
- Write computed values onto node/edge data
- Ensure hidden-before-lifting semantics are enforced
- Keep layout unaffected by styling

Tests:

- Integration tests on the render pipeline
- Regression tests for:
  - hidden nodes not lifting edges
  - collapsed visible parents preserving lifted edges for visible descendants
  - visibility not causing layout reflow
- Renderer-structure tests in Cytoscape headless mode

Exit criteria:

- A hardcoded rule set can drive real rendering correctly
- Hidden nodes do not lift edges under any combination of collapse and visibility state
- Collapsing a node whose hidden descendants have edges leaves those edges absent from the render
- Toggling visibility on a node does not cause unrelated nodes to shift position

### Phase 4 — Minimal rule editing UI for nodes

Goal: make the system usable for node styling first, with the smallest practical UI.

Deliverables:

- Three-panel layout (left / middle / canvas), all resizable
- Left panel:
  - Projection section (hierarchy columns, edge rule)
  - View list: named views, click to switch, double-click to rename,
    duplicate on hover, delete with confirmation, [+ New] button
  - Rules panel (current view): ordered list with drag-to-reorder, property
    icon, truncated expression (first+last chars), [+ Add] button
- Middle panel:
  - Tree: always visible, synced with canvas collapse/expand state,
    colour indicators (reflecting computed colour for this view), manual override markers
  - Inspector: appears below tree when a node, edge, or rule is selected;
    tree takes full height when nothing is selected
- Node inspector: DATA / AGGREGATES / SYSTEM / STYLE OVERRIDE sections,
  per-property override widgets, Reset and Reset all buttons
- Rule editor in inspector: target property picker, predicate expression
  input (boolean, live type-check on blur), discrete value picker (colour swatch, size selector, or
  visibility toggle from the fixed token sets in section 7), Cancel and Apply
- Manual override UI: 16-colour palette swatch picker, size selector
  (xs/s/m/l/xl), visibility toggle — all from discrete token sets,
  reset per-property and reset all
- Override indicator: small ◆ marker on nodes in canvas and tree

Tests:

- UI integration tests for:
  - create/edit/delete/reorder rules
  - warnings for invalid rules
  - view-specific rule isolation
  - manual override precedence
- Persistence tests for saved rule sets

Exit criteria:

- Users can create and manage node styling rules end to end

### Phase 5 — Edge rules and diagnostics

Goal: extend the rule system to edges, implement lifted edge style inheritance,
and add rule debugging tools.

Deliverables:

- **Dual endpoint evaluation context** — expose `a.` and `b.` prefixes in
  the expression evaluator, giving predicates access to source columns,
  derived columns, aggregates, and system variables for both endpoints.
- **Symmetric predicate evaluation** — implement `f(a,b) OR f(b,a)` using
  three-valued SQL OR semantics (section 2.4). A `true` from either
  orientation fires the rule; `null OR true = true`.
- **Edge rule editor** — extend the rule editor (section 12.3.5) to support
  edge rules. Target property picker offers Colour, Width, Visibility (not
  Style, which is reserved). Predicate editor accepts `a.` / `b.` prefixed
  expressions. Value pickers use the discrete token sets from section 7.
- **Lifted edge style inheritance** (section 4.6):
  - Homogeneous case: inherit computed colour and width from underlying edges,
    render dashed.
  - Heterogeneous case: paired offset dashed strokes in the two most visually
    distinct colours + ⚠ warning icon + count badge. Rendering policy per
    section 11.5; alternatives considered in Annex A.7.

**Technology decision -- colour distance metric (see Annex A section A.4):**

Use **CIEDE2000** to compute pairwise perceptual distances between all 16
palette colours. Precompute at application startup (120 pairs, < 1ms). Store
as a lookup table keyed by colour token pair. Use the 3KB public-domain
JavaScript reference implementation from
`github.com/michel-leonard/ciede2000-color-matching`.

- **Edge inspector** — section 11.3.4: shows edge attributes, derived edge
  attributes, and style overrides for Colour, Width, Visibility. Style
  (dashed/solid) shown as read-only semantic indicator, not an override.
- **Rule trace / diagnostics** — "Why is this node/edge styled this way?"
  panel showing for each property: which rules were evaluated, which predicates
  fired, which literal value won, and whether a manual override is active.

Tests:

- Pure-function tests for symmetric predicate evaluation:
  - `f(a,b)=true, f(b,a)=false` → fires
  - `f(a,b)=null, f(b,a)=true` → fires
  - `f(a,b)=null, f(b,a)=false` → does not fire
  - `f(a,b)=null, f(b,a)=null` → does not fire
  - `f(a,b)=false, f(b,a)=false` → does not fire
- Integration tests for edge rule evaluation and rendering
- Lifted edge inheritance tests:
  - Homogeneous underlying edges → inherited colour and width
  - Heterogeneous underlying edges → heterogeneous signal rendered
- Regression tests: mixed node/edge rules, hidden descendants not lifting,
  lifted edges not exposing Style as a user property
- Diagnostics tests for rule traces

Exit criteria:

- Edge styling works end-to-end with correct symmetric evaluation semantics
- Lifted edge style inheritance is correct for both homogeneous and
  heterogeneous cases
- Users can inspect why any node or edge is styled the way it is
### Phase 6 — Performance and incremental recomputation

Goal: make the engine fast enough for realistic datasets without changing semantics.

Deliverables:

- Dirty-region recomputation for:
  - rule edits
  - view switches
  - manual overrides
  - data changes
- Cache invalidation rules for:
  - derived columns
  - aggregates
  - computed styles
- Profiling and optimization of hot paths
- Optional memoization for repeated rule contexts

Tests:

- Performance benchmarks
- Correctness tests ensuring incremental recomputation matches full recomputation
- Stress tests on larger graphs

Techniques to explore (profile first, implement only where bottlenecks are confirmed):
- Pass-invariant constant folding: AST branches with no column or `@` references
  (e.g. `TODAY()`, pure arithmetic) evaluated once per pass, not once per node.
- Cross-rule sub-expression caching: memoize deterministic AST branch results
  per node across rules in the same pass (e.g. `SPLIT(tags, ';')` computed once
  per node even if referenced by three rules).
- Value-keyed memoization: for categorical columns, cache branch results keyed
  on column value rather than node ID, reducing O(N) to O(U unique values).

All caching must satisfy invariant 6.9: semantically transparent and flushed per pass.

Exit criteria:

- The engine remains semantically identical while scaling to expected workloads

### Phase 7 — Advanced authoring and polish

Goal: improve usability once semantics and performance are stable.

Possible deliverables:

- Rule grouping and comments
- Rule enable/disable toggles — a per-view authoring convenience: a toggled-
  off rule always returns `null` without being deleted, collapsing it out of
  the evaluation result without removing it. This is a property of the rule
  within the view, not a shared activation state across views.
- Copy rules between views
- Rule templates / snippets
- Better explanation UI for aggregates and structural variables
- Bulk manual override tools
- Rich import/export support for rule sets

Exit criteria:

- The rule system is ergonomic enough for regular analytical use, not just technically correct

-----

## 10. Testing Strategy

The styling system should follow the same architecture and testing discipline as
the rest of ALAN/BuDa: pure logic first, renderer integration second, UI wiring last.

### 10.1 Pure-function layers

Use pure-function tests for:

- rule evaluation
- validation
- aggregate rollups
- structural variable computation
- edge culling
- edge lifting

These should be the bulk of the test suite.

### 10.2 Property-based testing

Use property-based tests for invariants such as:

- deterministic evaluation
- aggregate cross-view invariance
- hidden nodes never contributing lifted edges
- manual overrides always winning over rule outputs
- invalid results never crashing evaluation

### 10.3 Renderer integration

Use Cytoscape headless mode to verify:

- correct computed values are written
- visible vs hidden elements match expectations
- lifted edges appear only where allowed

### 10.4 UI and event wiring

Use UI integration tests for:

- rule editing flows
- validation warnings
- per-view isolation
- override inspection
- persistence round trips

-----

## 11. Open Questions Explicitly Deferred

These are intentionally left out of this spec and can be designed later
without invalidating the core model:

- Exact rule editor UX
- Integration between the expression evaluator and the styling engine’s
  evaluation context: specifically, how aggregates and `@` system variables
  are injected into the expression evaluator’s runtime scope. The expression
  language itself is fully specified in the companion document and the parser
  is implemented; what remains is the scope-binding contract between the two
  engines.
- Exact persistence format for diagnostics/traces
- Advanced performance strategies for very large graphs
- Auto-layout rule language

---

## 12. User Interface

### 11.1 Layout Overview

The application uses a three-panel layout, all panels resizable by dragging
the dividers between them:

```
┌──────────────┬──────────────────┬────────────────────────┐
│  Left panel  │  Middle panel    │                        │
│  (stable)    │  (split)         │        Canvas          │
│              │                  │                        │
│  Projection  │  Tree            │                        │
│  Views       │  (always)        │                        │
│  Rules       │  ─────────────── │                        │
│  (cur. view) │                  │                        │
│              │  Inspector       │                        │
│              │  (when selected) │                        │
└──────────────┴──────────────────┴────────────────────────┘
```

- **Left panel** — stable. Contains projection config, view list, and the
  rules panel for the current view. Does not change based on selection.
- **Middle panel** — split vertically. Tree always occupies the top portion.
  Inspector appears below when something is selected; when nothing is selected
  the tree takes the full height. The divider between tree and inspector is
  draggable.
- **Canvas** — always visible, full height. The primary surface.

### 11.2 Left Panel

#### 11.2.1 Projection Section

Collapsible section at the top of the left panel.

Contains:
- Ordered list of hierarchy columns (drag to reorder, click to remove)
- Edge rule definition (which column defines connections)
- An "Edit projection" affordance that opens the data source tab

Projection changes rebuild the graph and reset all view layouts. A
confirmation dialog warns the user if views exist with manual overrides.

#### 11.2.2 View List

```
VIEWS                              [+ New]
────────────────────────────────────────────
● Coupling
○ Ownership
○ Coverage
```

- Bullet `●` indicates the active view; `○` for inactive.
```
VIEWS                              [+ New]
────────────────────────────────────────────
● Coupling                    [⧉] [×]
○ Ownership                   [⧉] [×]
○ Coverage                    [⧉] [×]
```

- `●` = active view; `○` = inactive.
- **Click** a view name → switch active view (canvas updates instantly, no animation).
- **Double-click** a view name → rename inline (confirm with Enter, cancel with Escape).
- **`[+ New]`** → creates a new view, prompts for a name immediately, blank
  layout and no rules.
- **`[⧉]`** (revealed on hover) → duplicate. Creates a copy with name + " copy",
  same layout, same rule sets. Diverges independently from that point.
- **`[×]`** (revealed on hover) → delete. Requires confirmation dialog. Cannot
  delete the last remaining view.

Switching views updates the canvas and middle panel instantly with no
animation.

#### 11.2.3 Rules (Current View)

The rule list shows only the rules belonging to the **active view**.

```
RULES (Coupling)               [+ Add]
────────────────────────────────────────
⣿ 🔴  SUM(calls) > … END
⣿ 🎨  CASE owner W… END
⣿ 🟠  DATEDIFF(TO… 90
⣿ 📐  @is_leaf AND… ze
```

**Columns:**
- `⣿` — drag handle. Reordering affects **only this view**.
- Property icon — target property indicator:
  - 🔴 colour swatch (actual computed colour if known, else neutral)
  - 📐 size
  - 👁 visibility
- Predicate — truncated showing first ~12 and last ~8 characters of the
  predicate expression. Full predicate in tooltip on hover.
- Value — the literal value shown as a colour swatch, number, or boolean
  indicator next to the predicate.

**Interactions:**
- **Click a rule row** → opens the expression editor in the middle panel.
- **`[+ Add]`** → appends a new empty rule at the bottom of this view's list,
  opens the expression editor immediately.
- **Drag handle** → reorder within this view. Does not affect other views.
- **Delete a rule** → removes it from this view only.
- **Hover** on expression → tooltip showing full expression text.

A rule with a type error shows a ⚠ indicator instead of the property icon.

Duplicating a view (from the view list) copies all rules and the current layout.


### 11.3 Middle Panel

#### 11.3.1 Tree

Always visible. Occupies full height when nothing is selected; shrinks to the
top portion when the inspector is active. Divider between tree and inspector
is user-draggable.

- Indented hierarchy mirroring the canvas structure.
- Collapse/expand arrows synced bidirectionally with the canvas: collapsing
  in the tree collapses in the canvas and vice versa.
- Selected node or edge highlighted; clicking a row selects it and pans the
  canvas to bring it into view.
- Each row shows a small colour indicator reflecting the node's current
  computed colour for the current view (neutral dot if no colour rule applies).
- Nodes with active manual style overrides show a small `◆` marker.

#### 11.3.2 Inspector — Node Selected

```
NODE  A.core.rx                [◆ overrides active]
────────────────────────────────────────────────────
DATA
  directory      src/mistral_inference
  module         core
  function       rx
  calls          142
  owner          platform

AGGREGATES
  SUM(calls)     142
  COUNT(calls)   1

SYSTEM
  @is_leaf       true
  @depth         3
  @child_count   0
  @descendant_count  0

STYLE OVERRIDE                 [Reset all]
  Colour    [ red       ▾ ]  [Reset]
  Size      [— default  ]
  Visibility [● visible  ]
```

- **DATA** — source column values and derived column values for this node's
  row. Null values shown as `—`.
- **AGGREGATES** — precomputed aggregate values for this node's subtree.
- **SYSTEM** — system variable values for this node.
- **STYLE OVERRIDE** — shows the current computed value for each property.
  Clicking the value widget opens an inline discrete picker (16-colour
  palette swatch, size selector xs--xl, or visibility toggle). Changing a value creates a manual override.
  - `[Reset]` removes the override for that property and returns it to the
    **rule-computed value** (not the base stylesheet default). If no rule
    produces a value, the base stylesheet default is used.
  - `[Reset all]` removes all overrides for this node.
  - A `◆` in the section header indicates at least one override is active.

  The distinction between "reset to rule value" and "reset to default" is
  surfaced in the tooltip on the `[Reset]` button: if a rule is currently
  producing a value, the tooltip reads *"Reset to rule value: red"*; if
  no rule applies, it reads *"Reset to default"*.

#### 11.3.3 Inspector — Multi-Select

When multiple nodes are selected, the STYLE panel aggregates their states:

- **Homogeneous values** (all selected nodes have the same computed value or
  same override) — behaves exactly like single-node selection.
- **Heterogeneous values** (mixed computed styles) — the value field shows a
  `[ Multiple values ]` placeholder.
- **Heterogeneous override state** (some have override, some don't) — the
  Override checkbox enters an **indeterminate** state `[-]`. Clicking `[-]`
  checks it `[x]`, applying that override value to all selected nodes.

#### 11.3.4 Inspector — Edge Selected

Shows edge attributes, derived edge attributes, and style overrides for edge
properties (Colour, Width, Visibility). Layout mirrors the node inspector.
The `Style` property (dashed/solid) is reserved and not shown as an override.


#### 11.3.5 Inspector — Rule Being Edited

When a rule is clicked in the left panel or `[+ Add]` is pressed, the
inspector shows the rule editor. The editor has two distinct fields:
a boolean predicate and a literal value.

Node rule example:

```
RULE  Colour                             [x Close]
---------------------------------------------------
Target property:  [Colour v]

Predicate (boolean expression):
.------------------------------------------.
| SUM(calls) > 1000                       |
'------------------------------------------'
Type: boolean  [ok]

Value (discrete token):
[ red  v ]  [16-colour palette picker]

                           [Cancel]  [Apply]
```

Edge rule example (`a.` and `b.` are unordered endpoint prefixes):

```
RULE  Colour                             [x Close]
---------------------------------------------------
Target property:  [Colour v]

Predicate (boolean expression):
.------------------------------------------.
| a.owner != b.owner                      |
'------------------------------------------'
Type: boolean  [ok]

Value (discrete token):
[ red  v ]  [16-colour palette picker]

                           [Cancel]  [Apply]
```

- **Target property picker** — Colour / Size / Visibility for nodes; Colour /
  Width / Visibility for edges. Changing the property updates the value picker.
- **Predicate editor** — single or multi-line boolean expression. Type-checked
  on blur. Must return `boolean`. Errors underlined with message below.
- **Type indicator** — `[ok]` when valid, `[!]` with message on type error.
- **Value picker** — a discrete selector from the fixed token set for the
  chosen property (section 7). No free-form input:
  - Colour → 16-swatch palette picker
  - Size → xs / s / m / l / xl
  - Width → hairline / thin / medium / thick / heavy
  - Visibility → visible / hidden toggle
- **Cancel / x Close** — discards changes.
- **Apply** — saves the rule and triggers re-evaluation for the active view.

### 11.4 Canvas

The canvas is the primary surface and is always full height.

Node selection:
- **Click** → select node (deselects others), middle panel shows inspector.
- **Shift+click** → add to / remove from selection.
- **Click empty canvas** → deselect all, middle panel returns to tree-only.
- **Double-click node** → collapse / expand.
- **Drag node** → reposition (updates layout for current view only).
- **Drag node onto another node** → reparent. The target node flickers to
  confirm it will receive the drop. On release, the dragged node becomes a
  child of the target; the canonical graph and all view layouts update.
- **Drag node onto another** → reparent (target flickers; on drop, layout
  and hierarchy update).

Nodes with active manual style overrides show a small `◆` marker in their
top-right corner on the canvas.

### 11.5 Lifted Edge Visual Rendering

This section specifies the rendering treatment for lifted edges, as referenced
by the semantic requirement in section 4.6.

**Homogeneous lifted edge** — all underlying direct edges share the same
computed colour and width. The lifted edge is rendered as a dashed line
inheriting that colour and width. Visually indistinguishable from a styled
direct edge except for the dashing.

**Heterogeneous lifted edge** — underlying direct edges differ in colour or
width. The lifted edge must signal this clearly and truthfully via **three
simultaneous visual channels**:

- **Paired offset dashed strokes** — instead of a single dashed edge, two
  dashed strokes are rendered coincident along the edge path, offset by a few
  pixels perpendicular to it. Each stroke takes one of the two most visually
  distinct colours among the underlying edges (see Annex A.4 for the CIEDE2000
  pair-picking). This is derived mechanically from the underlying edges and is
  not user-controllable. "Most common colour wins" is explicitly not used —
  the most distinct pair conveys the disagreement more honestly.
- **Warning icon** — a small ⚠ glyph rendered at the midpoint of the edge,
  making the heterogeneous state readable even at zoom levels where the two
  offset strokes visually merge.
- **Count badge** — a small label near the warning icon showing the number of
  underlying direct edges (e.g. `×3`).

The three channels are redundant by design: the user picks up the signal from
whichever one is most legible at the current zoom. Annex A.7 records the
alternatives considered (single stripe, colour-alternating dashes, muted grey
with a tooltip) and why this combination won.

Because all colours are drawn from the fixed 16-colour palette (section 7.1),
the pairwise distance table between all palette colours is precomputed at
startup (120 pairs, see Annex A.4). Finding the most distinct pair in any edge
bundle is therefore O(N) lookups into this table, where N is the number of
distinct colours in the bundle. No runtime colour parsing or O(N²) computation
is required during the render cycle.

These rendering choices may evolve. The invariant that must be preserved is the
semantic requirement from section 4.6.2: the heterogeneous state must be
visibly distinguishable from the homogeneous state and must not mislead the
user about which style dominates.

### 11.6 Interaction Invariants

- **Rule edits are per-view.** Editing a rule's expression or target property
  affects only the active view. Rules in other views are unaffected.
- **Rule order is per-view.** Drag-reordering affects the cascade for the
  active view only.
- **Layout is per-view.** Node positions, collapsed state, and viewport are
  saved independently per view.
- **Manual overrides are per-node per-view.** An override on a node in the
  Coupling view does not affect the same node in the Ownership view.
- **View switch is instant.** Switching views does not animate; the canvas
  cuts directly to the new layout and styling.
- **Double-click to rename.** Both view names and node labels are renamed by
  double-clicking. No separate rename button.

---

## Annex A — Technology Decision Log

This annex records the options considered for each technology decision and the
reasoning behind each choice. It is not normative — the decisions themselves
are stated in the implementation plan. This log exists so that future
contributors understand why alternatives were rejected and what conditions
might trigger a revisit.

---

### A.1 State Management (Decision 4)

**Decision: Zustand**

**Options considered:**

**Zustand** (~3KB) — Single store, module-first. State and updaters defined
together with no action/reducer split. Hook-based API with selector
subscriptions: components only re-render when their selected slice changes.
Works naturally with Immer for structural sharing. `zustand-travel` middleware
provides direct undo/redo integration.

**Jotai** (~4KB) — Atom-based, bottom-up. Each piece of state is an
independent atom with automatic dependency tracking. Surgical re-renders by
default — only components subscribed to a changed atom re-render.

**Redux Toolkit** (~15KB) — Centralized store, explicit actions and reducers.
Excellent DevTools with time-travel debugging. Immer built in. Strictest
patterns of the three.

**Why Zustand:**
The canonical graph + views is a single coherent object, not a collection of
independent atoms. Zustand's top-down single-store model maps naturally onto
this. Jotai's atomic model creates coordination problems for operations like
reparenting that mutate many things simultaneously (dataset, all view layouts,
derived columns, aggregates, multiple override maps). Redux is overkill for a
solo project — the boilerplate overhead adds maintenance cost without benefit.

**Why not Jotai:**
Undo/redo across many Jotai atoms requires custom coordination that is not
natively supported. Modelling a transactional reparent operation as an atomic
mutation across dozens of atoms is complex and fragile.

**Why not Redux Toolkit:**
15KB bundle penalty for a tool used by one developer. Boilerplate overhead
for a well-scoped, well-understood state shape.

**Revisit if:** The project grows to a multi-developer team, or if Redux
DevTools' time-travel debugging is needed for complex state debugging.

---

### A.2 Undo/Redo Mechanism (Decision 5)

**Decision: Immer patches via `produceWithPatches`, augmented with
pre-coalesce snapshots**

**Options considered:**

**Full snapshots (memento pattern)** — Store the entire application state as
JSON on each mutation. Undo = replace with previous snapshot. Trivially correct
but O(history\_depth × state\_size) memory. For a 50k-node graph with 50-step
history: potentially hundreds of MB.

**Immer patches** — `produceWithPatches` generates a forward patch and inverse
patch for every mutation. History stores patch pairs, not full state. Memory
cost is proportional to the size of the change, not the size of the state.
Transactional grouping: wrap multiple mutations in one `produce` call to get
one patch pair.

**`travels` library** (Nov 2025) — Built on Mutative (claimed 10× faster than
Immer). True RFC-6902 JSON Patches. `zustand-travel` middleware. Supports
`maxHistory` and persistence.

**Command pattern** — Explicit `Command` objects with `execute()` and `undo()`
methods. One class per operation type. Maximum control; pre-coalesce snapshot
is naturally stored in the command object.

**Why Immer patches:**
Natural fit alongside Zustand. Memory-efficient for surgical mutations.
Transactional via a single `produce` call. The pre-coalesce snapshot is a
small augmentation to the undo entry type, not an architectural change. The
command pattern's explicitness is appealing but adds upfront implementation
cost for every new operation type.

**Why not `travels`:**
Very new (Nov 2025). Fewer production deployments. Not worth introducing a
new dependency for a library without a track record.

**Why not full snapshots:**
Memory cost is unacceptable at scale.

**Revisit if:** Immer patch memory becomes measurable (profiling in Phase 6).
`travels` matures and gains production deployments. Switch to t-digest could
happen at the same time.

---

### A.3 MEDIAN Algorithm (Decision 7)

**Decision: Exact sort for Phase 2; t-digest if Phase 6 profiling
shows it is a bottleneck**

**Options considered:**

**Exact sort** — Collect all leaf values during rollup, sort, return middle.
O(N log N) time and O(N) memory at the root. Perfectly accurate and
deterministic.

**t-digest** — Mergeable quantile sketch. O(log N) insertion, O(1) merge,
O(1) query. ~2-3KB per node regardless of subtree size. Excellent median
accuracy in practice. Deterministic if merge order is fixed.

**Reservoir sampling** — Fixed-size reservoir of uniform random samples.
Median estimated from sorted reservoir. Not naturally mergeable. Requires
seeded RNG for determinism. Inferior to t-digest for the same memory budget.

**Why exact sort first:**
Simple, correct, zero approximation error. The primary use case (Mistral
codebase) is well below the 10,000-node threshold where memory becomes
problematic. Premature optimisation here adds implementation complexity
without measurable benefit.

**Why t-digest later (not now):**
More complex to implement correctly. The determinism guarantee requires fixing
the merge order, which must then be documented as a spec constraint. Not worth
the complexity until profiling confirms it is needed.

**Why not reservoir sampling:**
t-digest is strictly better for this use case: more accurate, naturally
mergeable, widely deployed in production systems.

**Switching trigger:** Console warning when MEDIAN subtree > 10,000 leaf
nodes. If this warning appears frequently in practice, implement t-digest
with left-before-right merge order in Phase 6.

---

### A.4 Colour Distance Metric (Decision 8)

**Decision: CIEDE2000 via reference JavaScript implementation**

**Options considered:**

**Euclidean RGB** — sqrt((R2-R1)^2 + (G2-G1)^2 + (B2-B1)^2). Trivial but
perceptually meaningless. RGB is not a perceptually uniform colour space.

**Euclidean HSL** — Slightly better than RGB but still not perceptually
uniform. Hue is circular, making naive Euclidean distance incorrect for hue
differences across the 0/360 boundary.

**CIE76 (Euclidean in Lab space)** — Approximately perceptually uniform. Known
non-uniformities in saturated blues. Good enough for most purposes.

**CIEDE2000** — Current CIE standard. Five correction terms beyond CIE76.
Industry standard for colour matching and quality control. A 3KB public-domain
JavaScript reference implementation exists, tested to 10 decimal places against
reference implementations. Computes 1,000,000 comparisons in ~500ms on modern
browsers; 120 palette pairs at startup is < 1ms.

**Why CIEDE2000:**
The accuracy advantage costs nothing — the computation is one-time at startup,
a reference implementation exists, and the 3KB dependency is trivial. Using the
industry standard eliminates any future question about whether the
"most distinct pair" result is correct. No reason to use a less accurate metric
when accuracy is free.

---

### A.5 Volatile Cache Strategy (Decision 9)

**Decision: `Map<string, CachedValues>` singleton (`RuntimeRenderState`)
outside the React/Zustand state tree**

**Options considered:**

**WeakMap keyed on node object references** — Automatic garbage collection when
nodes are dereferenced. Bypasses React reactivity. Cache is inherently tied to
node object identity.

Critical constraint: requires stable object references across graph rebuilds.
If the canonical graph layer creates new node objects on every rebuild, all
cache entries are orphaned. This creates fragile coupling between the cache
and the graph layer's internal implementation.

**Map keyed on node ID strings** — Stable IDs survive graph rebuilds
(reparenting does not change a node's ID). Simple to reason about. Manual
eviction required for deleted nodes — handled by the full clear at Step 1.

**Plain object outside React state** — Maximum performance, direct property
access. Requires completely manual lifecycle management. Module-level state
is global and can be hard to reset in tests.

**Zustand store slice (non-persistent)** — Fits existing architecture but
defeats the purpose: volatile state mutations would trigger Zustand's internal
diffing and potentially React re-renders.

**Why Map over WeakMap:**
Node IDs are already stable (reparenting preserves identity). WeakMap's
automatic GC advantage is offset by its requirement for stable object
references, which creates a coupling between the cache and the graph layer.
A Map with a full clear at Step 1 achieves the same lifecycle guarantee more
simply and robustly.

**Why outside React state:**
The entire point of the volatile cache is to avoid React re-renders during
the render pipeline. Putting it in Zustand or React context would trigger
the diffing machinery the cache is designed to bypass.

**Revisit if:** The graph layer is refactored to maintain stable object
references across rebuilds, at which point WeakMap becomes attractive again
for its automatic GC semantics.

---

### A.6 Edge-Context Lexer Syntax (Decision 10)

**Decision: `a.column` and `b.column` are tokenised as single identifiers
whose text contains a dot.**

**Options considered:**

**Flat identifier** — extend the lexer to accept `.` as a mid-word character
inside an `IDENT` token. `a.owner` becomes one token whose value is the
string `"a.owner"`. The evaluator, type-checker, and EvaluationContext all
key off that full string. Zero new AST nodes.

**Member-access operator** — introduce a new `DOT` token and a new
`MemberAccess` AST node: `a.owner` parses as `{ kind: 'member', object:
col('a'), property: 'owner' }`. The evaluator resolves the object to an
object-typed value and reads the property. More expressive long-term; opens
the door to nested context objects.

**Tagged column prefix** — treat `a.`/`b.` as a single lexer state change:
`a` followed by `.` produces a `PREFIXED_IDENT` token with fields `{prefix:
'a', name: 'owner'}`. Middle ground.

**Why flat identifier:**

The EvaluationContext is a flat `Record<string, RuntimeValue>` by design
(section 2). It already carries keys with punctuation: `"@is_leaf"`,
`"SUM(calls)"`. Adding `"a.owner"` to that same flat namespace is
architecturally consistent and requires no change to the evaluator, the
type-checker, or the rollup cache wiring. The only change is one character in
the identifier-continuation predicate.

**Why not member-access:**

Introducing an object-typed runtime value complicates the RuntimeValue union
(currently flat: string | number | boolean | RtDate | RtDatetime | string[] |
null), requires type-checking rules for `object.property` access, and adds a
new AST node kind that every existing AST walker (`resolve`, `typecheck`,
`eval`, `unparse`) must handle. No user-facing benefit at this phase —
`a.owner` and `b.owner` are the only two prefixes in the model.

**Why not tagged prefix:**

Same drawback as member-access (new token + new AST node) without the
long-term benefits.

**Revisit if:** Edge predicates grow to need nested context (`a.parent.owner`)
or structured data values. At that point, member-access becomes unavoidable
and the flat-identifier approach would not extend.

---

### A.7 Heterogeneous Lifted Edge Rendering (Decision 11)

**Decision: Paired offset dashed strokes in the two most visually distinct
colours, plus a ⚠ icon and a count badge.**

**Options considered:**

**Single stripe** — one dashed edge whose individual dashes alternate between
the two most distinct colours. Compact and elegant in mockups. In Cytoscape,
`line-color` takes a single value per edge; there is no native "alternating
colours along a dashed line" primitive. Simulating it requires a custom
renderer or per-dash SVG overlays — a disproportionate engineering cost for
one visual detail.

**Paired offset strokes** — two dashed edges coincident along the same path,
each in one of the two distinct colours, offset by a few pixels perpendicular
to the path. Natively expressible in Cytoscape (two edge elements with the
same source/target and a `control-point-distance` or per-edge offset). The
visual reads as "two edges that disagree", which matches the semantic
exactly.

**Muted grey with tooltip** — render heterogeneous lifted edges in a neutral
grey-dashed style and surface the colour disagreement in the inspector on
hover/selection. Minimal visual noise, but heterogeneity is only discoverable
via interaction — the user has to know to look.

**Why paired offset strokes:**

Addresses the spec's truthfulness requirement (§4.6.2: "must not imply that
one style dominates") with a native Cytoscape primitive. At close zoom the
two colours are distinguishable; at far zoom the strokes visually merge but
the ⚠ icon + count badge remain legible. Three redundant channels: no single
zoom level suppresses the signal.

This is the same visual pattern used for disagreeing coupling edges in the
SIREHNA system-architecture tooling — battle-tested at the intended scale
(hundreds of lifted edges on screen).

**Why not single stripe:**

Would require a custom Cytoscape renderer or SVG overlay. High implementation
cost, fragile across browsers, and the visual difference from offset strokes
is marginal at realistic zoom levels.

**Why not muted grey + tooltip:**

Fails the "visibly distinguishable from the homogeneous state" requirement
for a user scanning the canvas. Heterogeneity is a signal worth making
visually loud; hiding it behind a hover is a regression.

**Revisit if:** Profiling in Phase 6 shows the paired-edge rendering is a
bottleneck at scale (it doubles the edge count for every heterogeneous
lifted edge), or if user feedback indicates the offset strokes read as two
unrelated edges rather than one disagreeing edge.
