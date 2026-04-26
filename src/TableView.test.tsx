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
