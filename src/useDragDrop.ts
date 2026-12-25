import { useEffect, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Core } from "cytoscape";
import { moveNode, reparentNode, type AppState, type Graph } from "./graph";

interface UseDragDropOptions {
  cy: Core | null;
  graphRef: MutableRefObject<Graph>;
  appStateRef: MutableRefObject<AppState>;
  setGraph: Dispatch<SetStateAction<Graph>>;
  setAppState: Dispatch<SetStateAction<AppState>>;
  setIsDragging: Dispatch<SetStateAction<boolean>>;
}

export function useDragDrop({
  cy,
  graphRef,
  appStateRef,
  setGraph,
  setAppState,
  setIsDragging,
}: UseDragDropOptions): void {
  const dragSelectionRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!cy) return;

    let dropTargetId: string | null = null;
    let blinkInterval: ReturnType<typeof setInterval> | null = null;
    let clearDropTimer: ReturnType<typeof setTimeout> | null = null;
    let dragStarted = false;

    const cancelClearTimer = () => {
      if (clearDropTimer !== null) {
        clearTimeout(clearDropTimer);
        clearDropTimer = null;
      }
    };

    const clearDropTarget = () => {
      cancelClearTimer();
      if (blinkInterval !== null) {
        clearInterval(blinkInterval);
        blinkInterval = null;
      }
      if (dropTargetId) {
        cy.getElementById(dropTargetId).removeClass("cy-drop-target");
        dropTargetId = null;
      }
    };

    const handleGrabify = () => {
      setIsDragging(true);
    };

    // Where each grabbed node was on the canvas and in the canonical graph
    // when the drag began. Cytoscape fires `grab` for every node that will
    // move with the drag. A box drawn without children — a collapsed
    // container — is not drawn at its own canonical position (see
    // displayPosition in visibleGraph.ts), and an expanded compound is
    // placed by Cytoscape from its children, so the drop is applied as
    // "canonical start + how far the box travelled", never as an absolute
    // canvas position.
    const dragStart = new Map<string, { canvas: { x: number; y: number }; canonical: { x: number; y: number } }>();
    const handleGrab = (e: { target: { id(): string; position(): { x: number; y: number } } }) => {
      const id = e.target.id();
      const canonical = graphRef.current.nodes.find((node) => node.id === id)?.position;
      const canvas = e.target.position();
      if (canonical && canvas) dragStart.set(id, { canvas: { ...canvas }, canonical: { ...canonical } });
    };

    const handleDrag = (e: {
      target: { id(): string; boundingBox(): { x1: number; x2: number; y1: number; y2: number } };
    }) => {
      setIsDragging(true);
      if (!dragStarted) {
        dragStarted = true;
        dragSelectionRef.current = new Set(appStateRef.current.selected);
        setAppState((prev) => ({ ...prev, selected: new Set() }));
      }

      const draggingNodeId = e.target.id();
      const selected = appStateRef.current.selected;
      const excluded = new Set([...selected, draggingNodeId]);

      let changed = true;
      while (changed) {
        changed = false;
        graphRef.current.nodes.forEach((node) => {
          if (node.parent !== null && excluded.has(node.parent) && !excluded.has(node.id)) {
            excluded.add(node.id);
            changed = true;
          }
        });
      }

      for (const nodeId of [...selected, draggingNodeId]) {
        const node = graphRef.current.nodes.find((candidate) => candidate.id === nodeId);
        let ancestorId = node?.parent ?? null;
        while (ancestorId !== null) {
          excluded.add(ancestorId);
          ancestorId = graphRef.current.nodes.find((candidate) => candidate.id === ancestorId)?.parent ?? null;
        }
      }

      const dragBb = e.target.boundingBox();
      let nextTargetId: string | null = null;
      let smallestArea = Infinity;

      cy.nodes().forEach((node) => {
        if (excluded.has(node.id())) return;
        const bb = node.boundingBox();
        const overlaps =
          dragBb.x1 < bb.x2 && dragBb.x2 > bb.x1 &&
          dragBb.y1 < bb.y2 && dragBb.y2 > bb.y1;

        if (!overlaps) return;

        const area = (bb.x2 - bb.x1) * (bb.y2 - bb.y1);
        if (area < smallestArea) {
          smallestArea = area;
          nextTargetId = node.id();
        }
      });

      const target = nextTargetId !== null ? cy.getElementById(nextTargetId) : cy.collection();
      const newTargetId = target.length ? target.id() : null;

      if (newTargetId) {
        cancelClearTimer();
        if (newTargetId === dropTargetId) return;
        clearDropTarget();
        dropTargetId = newTargetId;
        let blinkOn = true;
        cy.getElementById(newTargetId).addClass("cy-drop-target");
        blinkInterval = setInterval(() => {
          if (!dropTargetId) return;
          blinkOn = !blinkOn;
          const node = cy.getElementById(dropTargetId);
          if (blinkOn) node.addClass("cy-drop-target");
          else node.removeClass("cy-drop-target");
        }, 120);
        return;
      }

      if (dropTargetId && clearDropTimer === null) {
        clearDropTimer = setTimeout(() => {
          clearDropTarget();
          clearDropTimer = null;
        }, 200);
      }
    };

    const handleDragFree = (e: { target: { id(): string } }) => {
      setIsDragging(false);
      dragStarted = false;
      const id = e.target.id();
      const targetId = dropTargetId;
      clearDropTarget();

      const selected = dragSelectionRef.current;
      const nodesToProcess = selected.has(id) ? [...selected] : [id];

      setGraph((prev) => {
        let nextGraph = prev;
        for (const nodeId of nodesToProcess) {
          const fallbackPos = prev.nodes.find((node) => node.id === nodeId)?.position;
          // A selected node that is not on the canvas (hidden under a
          // collapsed ancestor) has no canvas position and does not move.
          const el = cy.getElementById(nodeId);
          const pos = (el.length > 0 ? el.position() : undefined) ?? fallbackPos;
          if (!pos) continue;
          const start = dragStart.get(nodeId);
          const target = start
            ? { x: start.canonical.x + pos.x - start.canvas.x, y: start.canonical.y + pos.y - start.canvas.y }
            : pos;
          nextGraph = moveNode(nextGraph, nodeId, target);
          if (targetId && targetId !== nodeId) {
            nextGraph = reparentNode(nextGraph, nodeId, targetId);
          }
        }
        return nextGraph;
      });

      setAppState((prev) => ({ ...prev, selected: new Set() }));
    };

    cy.on("grabify", "node", handleGrabify);
    cy.on("grab", "node", handleGrab);
    cy.on("drag", "node", handleDrag);
    cy.on("dragfree", "node", handleDragFree);

    return () => {
      cancelClearTimer();
      clearDropTarget();
      cy.off("grabify", "node", handleGrabify);
      cy.off("grab", "node", handleGrab);
      cy.off("drag", "node", handleDrag);
      cy.off("dragfree", "node", handleDragFree);
    };
  }, [appStateRef, cy, graphRef, setAppState, setGraph, setIsDragging]);
}
