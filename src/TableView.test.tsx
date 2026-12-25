// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import TableView from "./TableView";
import { emptyGraph } from "./graph";
import { withRowIds } from "./projection";
import type { InMemoryDataSource } from "./projection";

afterEach(() => { cleanup(); });

function makeRawData(): InMemoryDataSource {
  return {
    kind: "inmemory",
    rows: withRowIds([
      { dept: "Engineering", name: "Alice", reports_to: "" },
      { dept: "Engineering", name: "Bob",   reports_to: "" },
      { dept: "Design",      name: "Carol", reports_to: "" },
    ]),
    allColumns: ["dept", "name"],
    connectedCol: "reports_to",
    separator: ";",
  };
}

describe("TableView — raw table display", () => {
  it("renders column headers and cell values", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);
    expect(screen.getByText("dept")).toBeTruthy();
    expect(screen.getByText("name")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getAllByText("Engineering")).toHaveLength(2);
  });
});

describe("TableView — selection highlight", () => {
  it("rows in highlightedRowIds get the selection class + aria-selected", () => {
    const data = makeRawData();
    const targetId = data.rows[0].__rowId;
    render(
      <TableView
        graph={emptyGraph()}
        rawData={data}
        highlightedRowIds={new Set([targetId])}
      />,
    );
    const row = screen.getByTestId(`row-${targetId}`);
    expect(row.className).toMatch(/table-view__row--selected/);
    expect(row.getAttribute("aria-selected")).toBe("true");
  });

  it("rows NOT in highlightedRowIds do not carry the selection class or aria-selected", () => {
    const data = makeRawData();
    const targetId = data.rows[0].__rowId;
    const otherId  = data.rows[1].__rowId;
    render(
      <TableView
        graph={emptyGraph()}
        rawData={data}
        highlightedRowIds={new Set([targetId])}
      />,
    );
    const otherRow = screen.getByTestId(`row-${otherId}`);
    expect(otherRow.className).not.toMatch(/table-view__row--selected/);
    expect(otherRow.getAttribute("aria-selected")).toBeNull();
  });

  it("renders all rows un-highlighted when highlightedRowIds is omitted", () => {
    const data = makeRawData();
    render(<TableView graph={emptyGraph()} rawData={data} />);
    for (const r of data.rows) {
      const row = screen.getByTestId(`row-${r.__rowId}`);
      expect(row.className).not.toMatch(/table-view__row--selected/);
    }
  });
});

describe("TableView — inline editing", () => {
  it("clicking a cell opens an input pre-filled with the cell value", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onEditCell={vi.fn()} />);

    fireEvent.click(screen.getByText("Alice"));

    const input = screen.getByDisplayValue("Alice");
    expect(input.tagName).toBe("INPUT");
  });

  it("pressing Enter commits the new value and calls onEditCell", () => {
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onEditCell={onEditCell} />);

    fireEvent.click(screen.getByText("Alice"));
    const input = screen.getByDisplayValue("Alice");
    fireEvent.change(input, { target: { value: "Alicia" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onEditCell).toHaveBeenCalledWith(
      expect.stringContaining("row-"),
      "name",
      "Alicia",
    );
    // Input gone, cell shows new value
    expect(screen.queryByDisplayValue("Alicia")).toBeNull();
  });

  it("pressing Escape cancels the edit without calling onEditCell", () => {
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onEditCell={onEditCell} />);

    fireEvent.click(screen.getByText("Alice"));
    const input = screen.getByDisplayValue("Alice");
    fireEvent.change(input, { target: { value: "Alicia" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(onEditCell).not.toHaveBeenCalled();
    expect(screen.getByText("Alice")).toBeTruthy();
  });

  it("blurring the input commits the edit", () => {
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onEditCell={onEditCell} />);

    fireEvent.click(screen.getByText("Bob"));
    const input = screen.getByDisplayValue("Bob");
    fireEvent.change(input, { target: { value: "Robert" } });
    fireEvent.blur(input);

    expect(onEditCell).toHaveBeenCalledWith(expect.any(String), "name", "Robert");
  });

  it("only one cell is in edit mode at a time", () => {
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onEditCell={onEditCell} />);

    fireEvent.click(screen.getByText("Alice"));
    expect(screen.getByDisplayValue("Alice")).toBeTruthy();

    // Clicking a different cell commits the first and opens the second
    fireEvent.blur(screen.getByDisplayValue("Alice"));
    fireEvent.click(screen.getByText("Bob"));
    expect(screen.queryByDisplayValue("Alice")).toBeNull();
    expect(screen.getByDisplayValue("Bob")).toBeTruthy();
  });

  it("cells are not editable when onEditCell is not provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);

    fireEvent.click(screen.getByText("Alice"));

    // No input should appear — cell remains a plain text cell
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("TableView — add / delete rows", () => {
  it("shows '+ Add row' button when onAddRow is provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onAddRow={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Add row/ })).toBeTruthy();
  });

  it("does not show '+ Add row' button when onAddRow is not provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);
    expect(screen.queryByRole("button", { name: /Add row/ })).toBeNull();
  });

  it("clicking '+ Add row' calls onAddRow", () => {
    const onAddRow = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onAddRow={onAddRow} />);
    fireEvent.click(screen.getByRole("button", { name: /Add row/ }));
    expect(onAddRow).toHaveBeenCalledTimes(1);
  });

  it("shows a delete button for each row when onDeleteRow is provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onDeleteRow={vi.fn()} />);
    const deleteBtns = screen.getAllByRole("button", { name: /Delete row/ });
    expect(deleteBtns).toHaveLength(3); // one per row
  });

  it("does not show delete buttons when onDeleteRow is not provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);
    expect(screen.queryByRole("button", { name: /Delete row/ })).toBeNull();
  });

  it("delete button is the first cell in each row", () => {
    const { container } = render(
      <TableView graph={emptyGraph()} rawData={makeRawData()} onDeleteRow={vi.fn()} />,
    );
    const firstRow = container.querySelector("tbody tr")!;
    const firstCell = firstRow.querySelector("td")!;
    expect(firstCell.querySelector("button[aria-label^='Delete row']")).not.toBeNull();
  });

  it("clicking a delete button calls onDeleteRow with that row's id", () => {
    const onDeleteRow = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onDeleteRow={onDeleteRow} />);
    const deleteBtns = screen.getAllByRole("button", { name: /Delete row/ });
    fireEvent.click(deleteBtns[0]);
    expect(onDeleteRow).toHaveBeenCalledTimes(1);
    expect(onDeleteRow).toHaveBeenCalledWith(expect.stringContaining("row-"));
  });
});

describe("TableView — column operations", () => {
  it("shows '+ Add column' button in the header when onAddColumn is provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onAddColumn={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Add column" })).toBeTruthy();
  });

  it("does not show add column button when onAddColumn is not provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);
    expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
  });

  it("clicking add column calls onAddColumn", () => {
    const onAddColumn = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onAddColumn={onAddColumn} />);
    fireEvent.click(screen.getByRole("button", { name: "Add column" }));
    expect(onAddColumn).toHaveBeenCalledTimes(1);
  });

  it("shows a delete button for each column header when onDeleteColumn is provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onDeleteColumn={vi.fn()} />);
    // makeRawData has allColumns: ["dept","name"] + connectedCol: "reports_to" = 3 columns
    const deleteBtns = screen.getAllByRole("button", { name: /Delete column/ });
    expect(deleteBtns).toHaveLength(3);
  });

  it("clicking a column delete button calls onDeleteColumn with that column's name", () => {
    const onDeleteColumn = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onDeleteColumn={onDeleteColumn} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete column dept" }));
    expect(onDeleteColumn).toHaveBeenCalledWith("dept");
  });

  it("double-clicking a column header opens a rename input", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onRenameColumn={vi.fn()} />);
    fireEvent.dblClick(screen.getByText("dept"));
    expect(screen.getByDisplayValue("dept")).toBeTruthy();
  });

  it("Enter after typing commits the rename", () => {
    const onRenameColumn = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onRenameColumn={onRenameColumn} />);
    fireEvent.dblClick(screen.getByText("dept"));
    const input = screen.getByDisplayValue("dept");
    fireEvent.change(input, { target: { value: "department" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRenameColumn).toHaveBeenCalledWith("dept", "department");
  });

  it("Escape cancels the rename without calling onRenameColumn", () => {
    const onRenameColumn = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} onRenameColumn={onRenameColumn} />);
    fireEvent.dblClick(screen.getByText("dept"));
    const input = screen.getByDisplayValue("dept");
    fireEvent.change(input, { target: { value: "department" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRenameColumn).not.toHaveBeenCalled();
    expect(screen.getByText("dept")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// How much of the table renders
//
// The table is one <tr> per data row and one <td> per column — more than
// 100,000 cells on a 9,000-row import — and App re-renders on every expand,
// collapse, hover and selection. These tests count work, not time: each
// row object reports every time a column is read from it, which is what
// rendering a row does and nothing else does.
// ---------------------------------------------------------------------------

describe("TableView — how much renders", () => {
  /** Rows whose `name` column counts its reads, by row id. */
  function countedData(n = 5) {
    const reads = new Map<string, number>();
    const rows = withRowIds(Array.from({ length: n }, (_, i) => ({ dept: "D", name: `person${i}`, reports_to: "" })))
      .map((row) => {
        const name = row.name;
        const counted = { ...row };
        Object.defineProperty(counted, "name", {
          enumerable: true,
          get() { reads.set(row.__rowId, (reads.get(row.__rowId) ?? 0) + 1); return name; },
        });
        return counted;
      });
    const ids = rows.map((r) => r.__rowId);
    // The table walks the row list once each time it renders, whether or
    // not any row then does. Counting the walks tells the two apart.
    let walkCount = 0;
    const plainMap = rows.map;
    rows.map = function countedMap(this: typeof rows, ...args: Parameters<typeof plainMap>) {
      walkCount++;
      return plainMap.apply(this, args);
    } as typeof plainMap;
    const rawData: InMemoryDataSource = { kind: "inmemory", rows, allColumns: ["dept", "name"], connectedCol: "reports_to", separator: ";" };
    /** Row ids rendered since the last call, sorted. */
    const rendered = () => { const out = [...reads.keys()].sort(); reads.clear(); return out; };
    /** Renders of the table itself since the last call. */
    const walks = () => { const n = walkCount; walkCount = 0; return n; };
    return { rawData, ids, rendered, walks };
  }

  it("renders every row once on mount", () => {
    const { rawData, ids, rendered } = countedData();
    render(<TableView graph={emptyGraph()} rawData={rawData} />);
    expect(rendered()).toEqual([...ids].sort());
  });

  it("renders nothing when its parent re-renders with the same props", () => {
    // What a toggle or a hover is, seen from the table.
    const { rawData, rendered, walks } = countedData();
    const graph = emptyGraph();
    const props = { graph, rawData, onEditCell: vi.fn(), onDeleteRow: vi.fn(), readOnlyColumns: new Set<string>(), highlightedRowIds: new Set<string>() };
    const { rerender } = render(<TableView {...props} />);
    rendered();
    expect(walks()).toBe(1);

    rerender(<TableView {...props} />);
    rerender(<TableView {...props} />);
    // Not even the walk over the rows: the table is skipped as a whole.
    expect(walks()).toBe(0);
    expect(rendered()).toEqual([]);
  });

  it("a selection change renders only the rows whose highlight changed", () => {
    const { rawData, ids, rendered, walks } = countedData();
    const props = { graph: emptyGraph(), rawData, onEditCell: vi.fn() };
    const { rerender } = render(<TableView {...props} highlightedRowIds={new Set()} />);
    rendered();

    rerender(<TableView {...props} highlightedRowIds={new Set([ids[1]])} />);
    expect(rendered()).toEqual([ids[1]]);
    expect(screen.getByTestId(`row-${ids[1]}`).classList.contains("table-view__row--selected")).toBe(true);

    rerender(<TableView {...props} highlightedRowIds={new Set([ids[3]])} />);
    expect(rendered()).toEqual([ids[1], ids[3]].sort());
    expect(screen.getByTestId(`row-${ids[1]}`).classList.contains("table-view__row--selected")).toBe(false);
    expect(screen.getByTestId(`row-${ids[3]}`).classList.contains("table-view__row--selected")).toBe(true);

    // A new Set with the same members: the table renders, no row does.
    walks();
    rerender(<TableView {...props} highlightedRowIds={new Set([ids[3]])} />);
    expect(walks()).toBe(1);
    expect(rendered()).toEqual([]);
  });

  it("opening, typing in and committing a cell renders only that row", () => {
    const { rawData, ids, rendered } = countedData();
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={onEditCell} />);
    rendered();

    fireEvent.click(screen.getByText("person2"));
    expect(rendered()).toEqual([ids[2]]);

    const input = screen.getByDisplayValue("person2");
    fireEvent.change(input, { target: { value: "p" } });
    fireEvent.change(input, { target: { value: "pe" } });
    expect(rendered()).toEqual([ids[2]]);

    fireEvent.keyDown(input, { key: "Enter" });
    expect(rendered()).toEqual([ids[2]]);
    expect(onEditCell).toHaveBeenCalledTimes(1);
    expect(onEditCell).toHaveBeenCalledWith(ids[2], "name", "pe");
  });

  it("moving the edit to another row renders the two rows involved", () => {
    const { rawData, ids, rendered } = countedData();
    render(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={vi.fn()} />);
    fireEvent.click(screen.getByText("person0"));
    rendered();

    fireEvent.click(screen.getByText("person4"));
    expect(rendered()).toEqual([ids[0], ids[4]].sort());
    expect(screen.queryByDisplayValue("person0")).toBeNull();
    expect(screen.getByDisplayValue("person4")).toBeTruthy();
  });

  it("replacing one row object renders that row only", () => {
    // What an edit looks like when it comes back from the store: a new
    // rows array in which the untouched rows are the same objects.
    const { rawData, ids, rendered } = countedData();
    const { rerender } = render(<TableView graph={emptyGraph()} rawData={rawData} />);
    rendered();

    const rows = [...rawData.rows];
    rows[2] = { ...rows[2], dept: "Changed" };
    rendered(); // the copy above read the old row once; not a render
    rerender(<TableView graph={emptyGraph()} rawData={{ ...rawData, rows }} />);

    // The new row 2 is a plain copy without the counting getter, so it
    // reports nothing; what matters is that no other row was read.
    expect(rendered()).toEqual([]);
    expect(screen.getByTestId(`row-${ids[2]}`).textContent).toContain("Changed");
  });

  it("a handler replaced by the caller is the one that gets called", () => {
    // Stable handlers inside the table must not capture a stale callback.
    const { rawData, ids } = countedData();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={first} onDeleteRow={first} />);
    fireEvent.click(screen.getByText("person1"));
    fireEvent.change(screen.getByDisplayValue("person1"), { target: { value: "x" } });

    rerender(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={second} onDeleteRow={second} />);
    fireEvent.keyDown(screen.getByDisplayValue("x"), { key: "Enter" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(ids[1], "name", "x");

    fireEvent.click(screen.getByRole("button", { name: `Delete row ${ids[3]}` }));
    expect(second).toHaveBeenLastCalledWith(ids[3]);
  });

  it("commits an edit once when Enter is followed by a blur", () => {
    const { rawData } = countedData();
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={onEditCell} />);
    fireEvent.click(screen.getByText("person1"));
    const input = screen.getByDisplayValue("person1");
    // Both events reach the same handler before React re-renders.
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onEditCell).toHaveBeenCalledTimes(1);
  });

  it("does not commit when Escape is followed by a blur", () => {
    const { rawData } = countedData();
    const onEditCell = vi.fn();
    render(<TableView graph={emptyGraph()} rawData={rawData} onEditCell={onEditCell} />);
    fireEvent.click(screen.getByText("person1"));
    const input = screen.getByDisplayValue("person1");
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(onEditCell).not.toHaveBeenCalled();
  });
});
