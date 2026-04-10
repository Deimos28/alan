import { useEffect, useRef } from "react";
import "./ContextMenu.css";

interface MenuItem {
  label: string;
  action: () => void;
}

interface Props {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

export default function ContextMenu({ x, y, items, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", handleDown);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleDown);
      window.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      style={{
        position: "fixed",
        top: y,
        left: x,
        background: "#fff",
        border: "1px solid #e5e7eb",
        borderRadius: 6,
        boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
        padding: "4px 0",
        minWidth: 160,
        zIndex: 1000,
      }}
    >
      {items.map((item) => (
        <div
          key={item.label}
          onMouseDown={(e) => {
            e.stopPropagation();
            item.action();
            onClose();
          }}
          style={{
            padding: "7px 14px",
            fontSize: 13,
            color: "#111827",
            cursor: "default",
          }}
          className="context-menu-item"
        >
          {item.label}
        </div>
      ))}
    </div>
  );
}
