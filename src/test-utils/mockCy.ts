// ---------------------------------------------------------------------------
// Minimal but stateful Cytoscape mock for interaction tests.
// ---------------------------------------------------------------------------

export interface MockEvent {
  target: MockElement | MockCy;
  originalEvent?: Partial<MouseEvent>;
  position?: { x: number; y: number };
}

type Handler = (e: MockEvent) => void;

interface HandlerEntry {
  selector: string | null;
  fn: Handler;
}

type Box = { x1: number; y1: number; x2: number; y2: number };

export class MockElement {
  private _id: string;
  private _data: Record<string, unknown>;
  private _classes = new Set<string>();
  private _styles: Record<string, string> = {};
  private _position = { x: 0, y: 0 };
  private _selected = false;
  private _boundingBox: Box = { x1: -60, y1: -24, x2: 60, y2: 24 };
  private _group: "node" | "edge";
  length = 1;

  constructor(id: string, data: Record<string, unknown> = {}, group: "node" | "edge" = "node") {
    this._id = id;
    this._data = { id, ...data };
    this._group = group;
  }

  id() { return this._id; }

  data(key: string, val?: unknown) {
    if (val !== undefined) {
      this._data[key] = val;
      return this;
    }
    return this._data[key];
  }

  addClass(cls: string) {
    this._classes.add(cls);
    return this;
  }

  removeClass(cls: string) {
    this._classes.delete(cls);
    return this;
  }

  hasClass(cls: string) {
    return this._classes.has(cls);
  }

  select() {
    this._selected = true;
    return this;
  }

  unselect() {
    this._selected = false;
    return this;
  }

  selected() {
    return this._selected;
  }

  style(prop: string, val?: string) {
    if (val !== undefined) {
      this._styles[prop] = val;
      return this;
    }
    return this._styles[prop] ?? "";
  }

  position(pos?: { x: number; y: number }) {
    if (pos !== undefined) {
      this._position = { ...pos };
      return this;
    }
    return { ...this._position };
  }

  setBoundingBox(box: Box) {
    this._boundingBox = { ...box };
    return this;
  }

  boundingBox() {
    return { ...this._boundingBox };
  }

  group() {
    return this._group;
  }

  isParent() { return false; }
  remove() {}
}

class MockCollection {
  private items: MockElement[];

  constructor(items: MockElement[] = []) {
    this.items = items;
  }

  get length() {
    return this.items.length;
  }

  forEach(fn: (el: MockElement) => void) {
    this.items.forEach(fn);
  }

  map<T>(fn: (el: MockElement) => T): T[] {
    return this.items.map(fn);
  }

  first() {
    return this.items[0] ?? new EmptyMockElement();
  }

  id() {
    return this.items[0]?.id() ?? "";
  }

  select() {
    this.items.forEach((item) => item.select());
    return this;
  }

  unselect() {
    this.items.forEach((item) => item.unselect());
    return this;
  }

  addClass(cls: string) {
    this.items.forEach((item) => item.addClass(cls));
    return this;
  }

  removeClass(cls: string) {
    this.items.forEach((item) => item.removeClass(cls));
    return this;
  }
}

class EmptyMockElement extends MockElement {
  constructor() {
    super("__empty__");
    this.length = 0;
  }
}

export class MockCy {
  private handlers = new Map<string, HandlerEntry[]>();
  private elementMap = new Map<string, MockElement>();
  private emptyElement = new EmptyMockElement();
  private boxSelection = false;
  private userPanning = true;
  private panValue = { x: 0, y: 0 };
  private zoomValue = 1;

  on(event: string, selectorOrFn: string | Handler, fn?: Handler) {
    const selector = typeof selectorOrFn === "string" ? selectorOrFn : null;
    const handler = (typeof selectorOrFn === "function" ? selectorOrFn : fn)!;
    const entries = this.handlers.get(event) ?? [];
    entries.push({ selector, fn: handler });
    this.handlers.set(event, entries);
    return this;
  }

  off(event: string, selectorOrFn?: string | Handler, fn?: Handler) {
    if (!this.handlers.has(event)) return this;

    if (selectorOrFn === undefined) {
      this.handlers.delete(event);
      return this;
    }

    const selector = typeof selectorOrFn === "string" ? selectorOrFn : null;
    const handler = typeof selectorOrFn === "function" ? selectorOrFn : fn;
    const entries = (this.handlers.get(event) ?? []).filter(
      (entry) => entry.selector !== selector || entry.fn !== handler,
    );
    this.handlers.set(event, entries);
    return this;
  }

  trigger(event: string, e: MockEvent) {
    const isElementTarget = e.target instanceof MockElement;
    for (const { selector, fn } of this.handlers.get(event) ?? []) {
      if (!selector) {
        fn(e);
        continue;
      }

      if (!isElementTarget) continue;
      const target = e.target as MockElement;
      if (selector === "node") {
        if (target.group() === "node") fn(e);
      }
      if (selector === "edge") {
        if (target.group() === "edge") fn(e);
      }
    }
  }

  registerElement(element: MockElement) {
    this.elementMap.set(element.id(), element);
    return element;
  }

  registerElements(elements: MockElement[]) {
    elements.forEach((element) => this.registerElement(element));
  }

  setSelectedIds(ids: string[]) {
    this.elementMap.forEach((element) => {
      if (ids.includes(element.id())) element.select();
      else element.unselect();
    });
  }

  setPan(pan: { x: number; y: number }) {
    this.panValue = { ...pan };
  }

  setZoom(zoom: number) {
    this.zoomValue = zoom;
  }

  nodes() {
    return new MockCollection([...this.elementMap.values()].filter((element) => element.group() === "node"));
  }

  edges() {
    return new MockCollection([...this.elementMap.values()].filter((element) => element.group() === "edge"));
  }

  elementsCollection() {
    return new MockCollection([...this.elementMap.values()]);
  }

  elements() {
    return this.elementsCollection();
  }

  getElementById(id: string) {
    return this.elementMap.get(id) ?? this.emptyElement;
  }

  $(selector: string) {
    if (selector === ":selected") {
      return new MockCollection([...this.elementMap.values()].filter((element) => element.selected()));
    }
    return new MockCollection([]);
  }

  add(def: unknown) {
    void def;
    return this.emptyElement;
  }

  collection() {
    return new MockCollection([]);
  }

  pan() {
    return { ...this.panValue };
  }

  extent() {
    return { x1: 0, y1: 0, x2: 800, y2: 600 };
  }

  zoom() {
    return this.zoomValue;
  }

  viewport() {}

  boxSelectionEnabled(value?: boolean) {
    if (value !== undefined) {
      this.boxSelection = value;
    }
    return this.boxSelection;
  }

  userPanningEnabled(value?: boolean) {
    if (value !== undefined) {
      this.userPanning = value;
    }
    return this.userPanning;
  }

  destroy() {
    this.handlers.clear();
    this.elementMap.clear();
  }
}
