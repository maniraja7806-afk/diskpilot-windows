import React, { useRef, useState } from "react";

interface ResizableSplitPaneProps {
  left: React.ReactNode;
  right: React.ReactNode;
  initialLeftPct?: number;
  minLeftPct?: number;
  maxLeftPct?: number;
}

export const ResizableSplitPane: React.FC<ResizableSplitPaneProps> = ({
  left,
  right,
  initialLeftPct = 62,
  minLeftPct = 35,
  maxLeftPct = 80,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [leftPct, setLeftPct] = useState(initialLeftPct);
  const dragging = useRef(false);

  const onMouseDown = () => {
    dragging.current = true;
    const onMove = (ev: MouseEvent) => {
      if (!dragging.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.min(maxLeftPct, Math.max(minLeftPct, pct)));
    };
    const onUp = () => {
      dragging.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div ref={containerRef} className="flex h-full w-full min-h-0 overflow-hidden">
      <div style={{ width: `${leftPct}%` }} className="h-full min-w-0 overflow-hidden flex flex-col">
        {left}
      </div>
      <div
        onMouseDown={onMouseDown}
        title="Drag to resize panels"
        className="w-1.5 cursor-col-resize bg-border-subtle hover:bg-accent/70 transition-colors shrink-0"
      />
      <div style={{ width: `${100 - leftPct}%` }} className="h-full min-w-0 overflow-hidden flex flex-col">
        {right}
      </div>
    </div>
  );
};
