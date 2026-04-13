// ---------------------------------------------------------------------------
// Minimal Cytoscape mock for App integration tests.
//
// Only covers the API surface App.tsx uses for event registration and the
// basic stubs needed to prevent errors. renderGraph is vi.mock'd out in tests
// so the renderer's API surface is not needed here.
// ---------------------------------------------------------------------------

export interface MockEvent {
  target: MockElement | MockCy;
  originalEvent?: Partial<MouseEvent>;
  position?: { x: number; y: number };
}

type Handler = (e: MockEvent) => void;

// ---------------------------------------------------------------------------
// MockElement — stub for a single Cytoscape node or edge element
// ---------------------------------------------------------------------------

export class MockElement {
  private _id: string;
  private _data: Record<string, unknown>;
  private _classes = new Set<string>();
  private _styles: Record<string, string> = {};
  private _position = { x: 0, y: 0 };
  private _selected = false;
  length = 1;

  constructor(id: string, data: Record<string, unknown> = {}) {
    this._id = id;
    this._data = { id, ...data };
  }

  id() { return this._id; }
  data(key: string, val?: unknown) {
    if (val !== undefined) { this._data[key] = val; return this; }
    return this._data[key];
  }
  addClass(cls: string) { this._classes.add(cls); return this; }
  removeClass(cls: string) { this._classes.delete(cls); return this; }
  hasClass(cls: string) { return this._classes.has(cls); }
  select() { this._selected = true; return this; }
  unselect() { this._selected = false; return this; }
  selected() { return this._selected; }
  style(prop: string, val?: string) {
    if (val !== undefined) { this._styles[prop] = val; return this; }
    return this._styles[prop] ?? '';
  }
  position(pos?: { x: number; y: number }) {
    if (pos !== undefined) { this._position = { ...pos }; return this; }
    return { ...this._position };
  }
  isParent() { return false; }
  remove() {}
  boundingBox() { return { x1: -60, y1: -24, x2: 60, y2: 24 }; }
}

// ---------------------------------------------------------------------------
// MockCollection — stub for a Cytoscape collection
// ---------------------------------------------------------------------------

class MockCollection {
  length = 0;
  forEach() {}
  map() { return []; }
  first() { return new MockElement('__empty__'); }
  id() { return ''; }
  select() { return this; }
  unselect() { return this; }
  addClass() { return this; }
  removeClass() { return this; }
}

// ---------------------------------------------------------------------------
// MockCy — stub for the Cytoscape core instance
// ---------------------------------------------------------------------------

export class MockCy {
  private _handlers = new Map<string, Array<{ selector: string | null; fn: Handler }>>();
  private _emptyEl = new MockElement('__empty__');
  private _emptyCollection = new MockCollection();

  on(event: string, selectorOrFn: string | Handler, fn?: Handler) {
    const selector = typeof selectorOrFn === 'string' ? selectorOrFn : null;
    const handler = (typeof selectorOrFn === 'function' ? selectorOrFn : fn)!;
    const entries = this._handlers.get(event) ?? [];
    entries.push({ selector, fn: handler });
    this._handlers.set(event, entries);
    return this;
  }

  /**
   * Fire all handlers registered for `event`.
   * Handlers registered with a selector (e.g. "node") only fire when
   * e.target is a MockElement. Handlers with no selector always fire.
   * This mirrors Cytoscape's selector-filtered delegation.
   */
  trigger(event: string, e: MockEvent) {
    const isElementTarget = e.target instanceof MockElement;
    for (const { selector, fn } of this._handlers.get(event) ?? []) {
      if (selector && !isElementTarget) continue;
      fn(e);
    }
  }

  nodes() { return this._emptyCollection; }
  edges() { return this._emptyCollection; }
  elements() { return this._emptyCollection; }
  getElementById(_id: string) { return this._emptyEl; }
  $(_selector: string) { return this._emptyCollection; }
  add(_def: unknown) { return this._emptyEl; }
  collection() { return this._emptyCollection; }
  pan() { return { x: 0, y: 0 }; }
  zoom() { return 1; }
  viewport() {}
  boxSelectionEnabled() {}
  userPanningEnabled() {}
  destroy() {}
}
