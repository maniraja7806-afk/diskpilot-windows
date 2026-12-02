import React, { useState } from "react";
import type { FolderNode } from "../types";
import { formatBytes } from "../utils/format";

const COLORS = [
  "#3b82f6",
  "#06b6d4",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#6366f1",
  "#14b8a6",
  "#f97316",
];

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeArcSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = Math.min(endAngle - startAngle, Math.PI * 1.999);
  const adjustedEnd = startAngle + sweep;
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, adjustedEnd);
  const p3 = polarToCartesian(cx, cy, innerR, adjustedEnd);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = sweep > Math.PI ? 1 : 0;

  return [
    `M ${p1.x} ${p1.y}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
    `L ${p3.x} ${p3.y}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x} ${p4.y}`,
    "Z",
  ].join(" ");
}

interface SunburstChartProps {
  node: FolderNode;
  onSelectNode: (node: FolderNode) => void;
}

interface ArcItem {
  node: FolderNode;
  start: number;
  end: number;
  innerR: number;
  outerR: number;
  color: string;
}

export const SunburstChart: React.FC<SunburstChartProps> = ({ node, onSelectNode }) => {
  const [hovered, setHovered] = useState<FolderNode | null>(null);

  const cx = 140;
  const cy = 140;
  const arcs: ArcItem[] = [];

  const level1 = node.children.filter((c) => c.size > 0).slice(0, 14);
  const total1 = level1.reduce((acc, c) => acc + c.size, 0);

  if (total1 > 0) {
    let angle = -Math.PI / 2;
    level1.forEach((child, idx) => {
      const span = (child.size / total1) * Math.PI * 2;
      const color = COLORS[idx % COLORS.length];
      if (span > 0.02) {
        arcs.push({
          node: child,
          start: angle,
          end: angle + span,
          innerR: 52,
          outerR: 90,
          color,
        });

        const level2 = child.children.filter((c) => c.size > 0).slice(0, 8);
        const total2 = level2.reduce((a, c) => a + c.size, 0);
        if (total2 > 0) {
          let subAngle = angle;
          level2.forEach((grand) => {
            const subSpan = (grand.size / total2) * span;
            if (subSpan > 0.015) {
              arcs.push({
                node: grand,
                start: subAngle,
                end: subAngle + subSpan,
                innerR: 93,
                outerR: 128,
                color,
              });
            }
            subAngle += subSpan;
          });
        }
      }
      angle += span;
    });
  }

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4 h-72 justify-center">
      <svg viewBox="0 0 280 280" className="h-64 w-64 shrink-0">
        {arcs.map((a, i) => (
          <path
            key={`${a.node.path}-${i}`}
            d={describeArcSlice(cx, cy, a.innerR, a.outerR, a.start, a.end)}
            fill={a.color}
            fillOpacity={hovered?.path === a.node.path ? 1 : a.innerR > 90 ? 0.65 : 0.88}
            stroke="var(--bg-card)"
            strokeWidth={1.2}
            className="cursor-pointer transition-opacity"
            onMouseEnter={() => setHovered(a.node)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => onSelectNode(a.node)}
          />
        ))}
        <circle cx={cx} cy={cy} r={46} fill="var(--bg-elevated)" />
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize={11}
          fontWeight={600}
        >
          {(hovered ? hovered.name : node.name).slice(0, 14)}
        </text>
        <text
          x={cx}
          y={cy + 13}
          textAnchor="middle"
          fill="var(--text-secondary)"
          fontSize={10}
        >
          {formatBytes(hovered ? hovered.size : node.size, 1)}
        </text>
      </svg>

      <div className="flex-1 min-w-0 max-h-60 overflow-y-auto space-y-1.5 pr-1">
        {level1.map((c, idx) => (
          <button
            key={c.path + idx}
            onClick={() => onSelectNode(c)}
            onMouseEnter={() => setHovered(c)}
            onMouseLeave={() => setHovered(null)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-bg-elevated transition-colors"
          >
            <span className="flex items-center gap-2 truncate">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: COLORS[idx % COLORS.length] }}
              />
              <span className="truncate text-text-primary font-medium">{c.name}</span>
            </span>
            <span className="ml-2 shrink-0 text-text-secondary font-mono text-[11px]">
              {formatBytes(c.size, 1)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
