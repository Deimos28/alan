// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

afterEach(() => { cleanup(); });
import CsvImportDialog from "./CsvImportDialog";

const COLUMNS = ["dept", "name", "reports_to"];

describe("CsvImportDialog", () => {
  it("renders all columns as available initially", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);
    for (const col of COLUMNS) {
      expect(screen.getByRole("button", { name: `Add ${col} to hierarchy` })).toBeTruthy();
    }
  });

  it("moves a column from available to hierarchy when clicked", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));

    // dept no longer in available
    expect(screen.queryByRole("button", { name: "Add dept to hierarchy" })).toBeNull();
    // dept appears in hierarchy list
    expect(screen.getByRole("button", { name: "Remove dept from hierarchy" })).toBeTruthy();
  });

  it("removes a column from hierarchy back to available when × is clicked", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove dept from hierarchy" }));

    expect(screen.getByRole("button", { name: "Add dept to hierarchy" })).toBeTruthy();
  });

  it("reorders hierarchy columns with up/down buttons", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);

    // Add two columns in order: dept, name
    fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));
    fireEvent.click(screen.getByRole("button", { name: "Add name to hierarchy" }));

    // Move "name" up (it's at index 1 → goes to index 0)
    fireEvent.click(screen.getByRole("button", { name: "Move name up" }));

    // Verify order: the first span text in hierarchy should now be "name"
    const spans = screen.getAllByText(/^(dept|name)$/);
    expect(spans[0].textContent).toBe("name");
    expect(spans[1].textContent).toBe("dept");
  });

  it("move up is disabled for the first item, move down is disabled for the last", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));

    const upBtn = screen.getByRole("button", { name: "Move dept up" }) as HTMLButtonElement;
    const downBtn = screen.getByRole("button", { name: "Move dept down" }) as HTMLButtonElement;
    expect(upBtn.disabled).toBe(true);
    expect(downBtn.disabled).toBe(true);
  });

  it("calls onImport with the configured options", () => {
    const onImport = vi.fn();
    render(
      <CsvImportDialog columns={COLUMNS} onImport={onImport} onCancel={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));
    fireEvent.click(screen.getByRole("button", { name: "Add name to hierarchy" }));

    // Change edge column
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "reports_to" } });

    // Change separator
    const separatorInput = screen.getByDisplayValue(";");
    fireEvent.change(separatorInput, { target: { value: "," } });

    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    expect(onImport).toHaveBeenCalledWith({
      hierarchy: ["dept", "name"],
      edgeCol: "reports_to",
      separator: ",",
    });
  });

  it("calls onCancel when Cancel is clicked", () => {
    const onCancel = vi.fn();
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={onCancel} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Import button is disabled when no hierarchy columns are selected", () => {
    render(<CsvImportDialog columns={COLUMNS} onImport={vi.fn()} onCancel={vi.fn()} />);

    const importBtn = screen.getByRole<HTMLButtonElement>("button", { name: "Import" });
    expect(importBtn.disabled).toBe(true);
  });
});
