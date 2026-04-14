import { useEffect, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Core } from "cytoscape";
import {
  copyElements,
  deleteElements,
  pasteElements,
  type AppState,
  type Clipboard,
  type Graph,
} from "./graph";

interface UseKeyboardOptions {
  cyRef: MutableRefObject<Core | null>;
  graphRef: MutableRefObject<Graph>;
  appStateRef: MutableRefObject<AppState>;
  fileInputRef: MutableRefObject<HTMLInputElement | null>;
  setGraph: Dispatch<SetStateAction<Graph>>;
  setAppState: Dispatch<SetStateAction<AppState>>;
  /** Called when Cmd/Ctrl+S is pressed. App owns the save logic. */
  onSave?: () => void;
}

export function useKeyboard({
  cyRef,
  graphRef,
  appStateRef,
  fileInputRef,
  setGraph,
  setAppState,
  onSave,
}: UseKeyboardOptions): void {
  const clipboardRef = useRef<Clipboard | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        const { selected } = appStateRef.current;
        if (selected.size === 0) return;
        setGraph((prev) => deleteElements(prev, selected));
        setAppState((prev) => ({ ...prev, selected: new Set() }));
        return;
      }

      if (mod && e.key === "c") {
        clipboardRef.current = copyElements(graphRef.current, appStateRef.current.selected);
        return;
      }

      if (mod && e.key === "x") {
        const { selected } = appStateRef.current;
        if (selected.size === 0) return;
        clipboardRef.current = copyElements(graphRef.current, selected);
        setGraph((prev) => deleteElements(prev, selected));
        setAppState((prev) => ({ ...prev, selected: new Set() }));
        return;
      }

      if (mod && e.key === "v") {
        if (clipboardRef.current) {
          setGraph((prev) => pasteElements(prev, clipboardRef.current!));
        }
        return;
      }

      if (mod && e.key === "o") {
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }

      if (mod && e.key === "s") {
        e.preventDefault();
        onSave?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [appStateRef, cyRef, fileInputRef, graphRef, onSave, setAppState, setGraph]);
}
