// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ViewSwitcher from "./ViewSwitcher";
import { createView, emptyGraph, type View } from "./graph";

afterEach(() => { cleanup(); });

function makeView(id: string, name: string): View {
  return { ...createView(name, [], emptyGraph()), id };
}

const A = makeView("v1", "Alpha");
const B = makeView("v2", "Beta");

describe("ViewSwitcher", () => {
  it("dropdown lists every view and reflects the active one", () => {
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    const select = screen.getByLabelText<HTMLSelectElement>("Current Projection");
    expect(select.value).toBe("v1");
    expect(Array.from(select.options).map(o => o.value)).toEqual(["v1", "v2"]);
  });

  it("changing the dropdown calls onSwitch with the new id", () => {
    const onSwitch = vi.fn();
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={onSwitch} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText("Current Projection"), { target: { value: "v2" } });
    expect(onSwitch).toHaveBeenCalledWith("v2");
  });

  it("Add Projection button calls onAdd", () => {
    const onAdd = vi.fn();
    render(
      <ViewSwitcher views={[A]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={onAdd} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Projection" }));
    expect(onAdd).toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Menu open/close — including the outside-click handler.
  // -------------------------------------------------------------------------

  it("clicking the ⋯ button opens the menu", () => {
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("clicking outside the menu closes it (outside-click handler)", () => {
    render(
      <div>
        <div data-testid="outside" style={{ width: 100, height: 100 }} />
        <ViewSwitcher views={[A, B]} activeViewId="v1"
          onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    // mousedown is what the handler listens for (not click).
    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("clicking inside the menu does NOT close it", () => {
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    const menu = screen.getByRole("menu");
    fireEvent.mouseDown(menu);
    // Still open.
    expect(screen.queryByRole("menu")).toBeTruthy();
  });

  // -------------------------------------------------------------------------
  // Rename flow
  // -------------------------------------------------------------------------

  it("Rename → Enter commits the new name via onRename", () => {
    const onRename = vi.fn();
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={onRename} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByLabelText("Rename projection");
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("v1", "Renamed");
  });

  it("Rename → Escape cancels without calling onRename", () => {
    const onRename = vi.fn();
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={onRename} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByLabelText("Rename projection");
    fireEvent.change(input, { target: { value: "ignored" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
  });

  it("Rename → blur with whitespace-only text does NOT call onRename", () => {
    const onRename = vi.fn();
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={onRename} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByLabelText("Rename projection");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.blur(input);
    expect(onRename).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Delete flow
  // -------------------------------------------------------------------------

  it("Delete is disabled when only one view remains", () => {
    render(
      <ViewSwitcher views={[A]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    const del = screen.getByRole<HTMLButtonElement>("menuitem", { name: "Delete" });
    expect(del.disabled).toBe(true);
  });

  it("Delete → confirm calls onDelete", () => {
    const onDelete = vi.fn();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={onDelete} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith("v1");
    confirmSpy.mockRestore();
  });

  it("Delete → cancel does NOT call onDelete", () => {
    const onDelete = vi.fn();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <ViewSwitcher views={[A, B]} activeViewId="v1"
        onSwitch={vi.fn()} onAdd={vi.fn()} onRename={vi.fn()} onDelete={onDelete} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});
