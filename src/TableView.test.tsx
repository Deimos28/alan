// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import TableView from "./TableView";
import { emptyGraph } from "./graph";
import { withRowIds } from "./projection";
import type { RawData } from "./projection";

afterEach(() => { cleanup(); });

function makeRawData(): RawData {
  return {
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

  it("cells are not editable when onEditCell is not provided", () => {
    render(<TableView graph={emptyGraph()} rawData={makeRawData()} />);

    fireEvent.click(screen.getByText("Alice"));

    // No input should appear — cell remains a plain text cell
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
