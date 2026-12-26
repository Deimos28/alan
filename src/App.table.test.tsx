// @vitest-environment jsdom
//
// The data table is skipped on a render only if App hands it the props it
// handed it last time (TableView is a memo component; TableView.test.tsx
// covers that half). This file covers App's half: which interactions
// change which of the table's props.
//
// TableView is replaced by a recorder, so every call is a render the real
// table would have had to consider, with the props App passed.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, fireEvent } from "@testing-library/react";
import App from "./App";
import { MockCy, MockElement } from "./test-utils/mockCy";
import { resetStoreForTesting, useBudaStore } from "./store";

let mockCy: MockCy;
const tableProps: Record<string, unknown>[] = [];

vi.mock("./renderer", () => ({
  initCytoscape: () => mockCy,
  renderGraph: vi.fn(),
  applyRuleHighlight: vi.fn(),
  fitToContent: vi.fn(),
}));

vi.mock("./TableView", () => ({
  default: (props: Record<string, unknown>) => { tableProps.push(props); return null; },
}));

beforeEach(() => { mockCy = new MockCy(); resetStoreForTesting(); tableProps.length = 0; });
afterEach(() => { cleanup(); });

/** box › (a, b), plus a root leaf c. */
async function setup() {
  render(<App />);
  await act(async () => {
    useBudaStore.getState().mutate((draft) => {
      const at = { x: 0, y: 0 };
      draft.views[0].graph = {
        nodes: [
          { id: "box", label: "box", parent: null,  sourceRowId: null, position: at, annotation: false },
          { id: "a",   label: "a",   parent: "box", sourceRowId: "ra", position: at, annotation: false },
          { id: "b",   label: "b",   parent: "box", sourceRowId: "rb", position: at, annotation: false },
          { id: "c",   label: "c",   parent: null,  sourceRowId: "rc", position: at, annotation: false },
        ],
        edges: [{ id: "e1", a: "a", b: "c" }],
        nextId: 10,
      };
    });
  });
}

/** Names of the props that differ, by identity, between the table's last
 *  render before `action` and its last render after it. Empty when App
 *  re-rendered with the same props, which the memo turns into no render. */
async function propsChangedBy(action: () => void): Promise<string[]> {
  const before = tableProps.at(-1)!;
  const from = tableProps.length;
  await act(async () => { action(); });
  // App did re-render: otherwise "nothing changed" would prove nothing.
  expect(tableProps.length).toBeGreaterThan(from);
  const changed = new Set<string>();
  for (const after of tableProps.slice(from)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!Object.is(before[key], after[key])) changed.add(key);
    }
  }
  return [...changed].sort();
}

const chevronOf = (label: string) => {
  const row = [...document.querySelectorAll(".side-panel-node")].find((el) => el.textContent?.includes(label))!;
  return row.querySelector(".side-panel-node__chevron")!;
};

describe("App — what reaches the data table", () => {
  it("collapsing and expanding a container changes none of the table's props", async () => {
    await setup();
    expect(await propsChangedBy(() => { fireEvent.click(chevronOf("box")); })).toEqual([]);
    expect(await propsChangedBy(() => { fireEvent.click(chevronOf("box")); })).toEqual([]);
  });

  it("hovering a node changes none of the table's props", async () => {
    await setup();
    expect(await propsChangedBy(() => {
      mockCy.trigger("mouseover", { target: new MockElement("c"), originalEvent: {} });
    })).toEqual([]);
    expect(await propsChangedBy(() => {
      mockCy.trigger("mouseout", { target: new MockElement("c"), originalEvent: {} });
    })).toEqual([]);
  });

  it("selecting a node changes the highlighted rows and nothing else", async () => {
    await setup();
    expect(await propsChangedBy(() => {
      mockCy.trigger("tap", { target: new MockElement("box"), originalEvent: {} });
    })).toEqual(["highlightedRowIds"]);
    // A container highlights the rows of every leaf under it.
    expect(tableProps.at(-1)!.highlightedRowIds).toEqual(new Set(["ra", "rb"]));
  });

  it("an edit of the graph does reach the table", async () => {
    await setup();
    const changed = await propsChangedBy(() => {
      useBudaStore.getState().mutate((draft) => { draft.views[0].graph.nodes[3].label = "renamed"; });
    });
    expect(changed).toContain("graph");
    expect(changed).toContain("rawData");
  });
});
