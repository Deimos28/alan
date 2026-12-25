import { useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Core } from "cytoscape";
import { addNode, type AppState, type Graph } from "./graph";

interface UseSelectionOptions {
  cy: Core | null;
  setGraph: Dispatch<SetStateAction<Graph>>;
  setAppState: Dispatch<SetStateAction<AppState>>;
}

export function useSelection({ cy, setGraph, setAppState }: UseSelectionOptions): void {
  useEffect(() => {
    if (!cy) return;

    const selectElement = (id: string, additive: boolean | undefined) => {
      setAppState((prev) => ({
        ...prev,
        selected: additive ? new Set([...prev.selected, id]) : new Set([id]),
      }));
    };

    const handleNodeTap = (e: {
      target: { id(): string; position(): { x: number; y: number } };
      originalEvent?: Partial<MouseEvent>;
    }) => {
      const me = e.originalEvent as MouseEvent | undefined;
      if (me?.metaKey || me?.ctrlKey) {
        const parentId = e.target.id();
        const { x, y } = e.target.position();
        setGraph((prev) => addNode(prev, { x: x + 40, y: y + 60 }, parentId).graph);
        return;
      }

      const id = e.target.id();
      selectElement(id, me?.shiftKey);
    };

    const handleEdgeTap = (e: {
      target: { id(): string };
      originalEvent?: Partial<MouseEvent>;
    }) => {
      const me = e.originalEvent as MouseEvent | undefined;
      selectElement(e.target.id(), me?.shiftKey);
    };

    const handleCanvasTap = (e: {
      target: unknown;
      originalEvent?: Partial<MouseEvent>;
      position?: { x: number; y: number };
    }) => {
      if (e.target !== cy) return;

      const me = e.originalEvent as MouseEvent | undefined;
      if (me?.metaKey || me?.ctrlKey) {
        const pos = e.position ?? { x: 0, y: 0 };
        setGraph((prev) => addNode(prev, { x: pos.x, y: pos.y }).graph);
        return;
      }

      setAppState((prev) => ({ ...prev, selected: new Set() }));
    };

    const handleDoubleTap = (e: { target: { id(): string } }) => {
      const id = e.target.id();
      setAppState((prev) => {
        const next = new Set(prev.collapsed);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { ...prev, collapsed: next };
      });
    };

    const handleMouseOver = (e: { target: { id(): string } }) => {
      setAppState((prev) => ({ ...prev, hoveredId: e.target.id() }));
    };

    const handleMouseOut = () => {
      setAppState((prev) => ({ ...prev, hoveredId: null }));
    };

    const enableBoxSelect = (e: KeyboardEvent) => {
      if (e.key !== "Shift") return;
      cy.boxSelectionEnabled(true);
      cy.userPanningEnabled(false);
    };

    const disableBoxSelect = (e: KeyboardEvent) => {
      if (e.key !== "Shift") return;
      cy.boxSelectionEnabled(false);
      cy.userPanningEnabled(true);
      const ids = new Set(cy.$(":selected").map((el) => el.id()));
      if (ids.size > 0) {
        // Cytoscape only holds what is visible. Selected elements that are
        // not on the canvas (hidden under a collapsed ancestor, say after a
        // search) cannot be read back from it, so they are carried over
        // from appState — box-select adds to a selection, it never drops
        // the part of it the user cannot see.
        setAppState((prev) => {
          const selected = new Set(ids);
          for (const id of prev.selected) {
            if (cy.getElementById(id).length === 0) selected.add(id);
          }
          return { ...prev, selected };
        });
      }
    };

    cy.on("tap", "node", handleNodeTap);
    cy.on("tap", "edge", handleEdgeTap);
    cy.on("tap", handleCanvasTap);
    cy.on("dbltap", "node", handleDoubleTap);
    cy.on("mouseover", "node", handleMouseOver);
    cy.on("mouseout", "node", handleMouseOut);
    window.addEventListener("keydown", enableBoxSelect);
    window.addEventListener("keyup", disableBoxSelect);

    return () => {
      cy.off("tap", "node", handleNodeTap);
      cy.off("tap", "edge", handleEdgeTap);
      cy.off("tap", handleCanvasTap);
      cy.off("dbltap", "node", handleDoubleTap);
      cy.off("mouseover", "node", handleMouseOver);
      cy.off("mouseout", "node", handleMouseOut);
      window.removeEventListener("keydown", enableBoxSelect);
      window.removeEventListener("keyup", disableBoxSelect);
    };
  }, [cy, setAppState, setGraph]);
}
