import React from "react";
import { ResponsiveContainer, Tooltip, Treemap } from "recharts";
import type { FolderNode } from "../types";
import { formatBytes } from "../utils/format";

const PALETTE = [
  "#3b82f6",
  "#06b6d4",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#6366f1",
  "#14b8a6",
  "#f97316",
  "#0ea5e9",
];

interface TreemapChartProps {
  node: FolderNode;
  onSelectNode: (node: FolderNode) => void;
}

interface CustomCellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  name?: string;
  size?: number;
  rawNode?: FolderNode;
  onSelectNode: (node: FolderNode) => void;
}

const TreemapCell: React.FC<CustomCellProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  name = "",
  size = 0,
  rawNode,
  onSelectNode,
}) => {
  if (width < 4 || height < 4) return null;
  const color = PALETTE[index % PALETTE.length];
  const showLabel = width > 68 && height > 34;

  return (
    <g
      onClick={() => rawNode && onSelectNode(rawNode)}
      style={{ cursor: rawNode ? "pointer" : "default" }}
    >
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={6}
        fill={color}
        fillOpacity={0.82}
        stroke="rgba(15, 23, 42, 0.55)"
        strokeWidth={1.5}
      />
      {showLabel && (
        <>
          <text
            x={x + 8}
            y={y + 18}
            fill="#ffffff"
            fontSize={11}
            fontWeight={600}
            style={{ pointerEvents: "none" }}
          >
            {name.length > Math.floor(width / 7)
              ? `${name.slice(0, Math.max(4, Math.floor(width / 7) - 1))}…`
              : name}
          </text>
          {height > 44 && (
            <text
              x={x + 8}
              y={y + 34}
              fill="rgba(255,255,255,0.85)"
              fontSize={10}
              style={{ pointerEvents: "none" }}
            >
              {formatBytes(size, 1)}
            </text>
          )}
        </>
      )}
    </g>
  );
};

export const TreemapChart: React.FC<TreemapChartProps> = ({ node, onSelectNode }) => {
  const items = node.children
    .filter((c) => c.size > 0)
    .slice(0, 24)
    .map((c) => ({
      name: c.name,
      size: c.size,
      rawNode: c,
    }));

  if (items.length === 0) {
    return (
      <div className="flex h-72 items-center justify-center text-xs text-text-muted">
        No child items with non-zero size in this folder.
      </div>
    );
  }

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={items}
          dataKey="size"
          aspectRatio={4 / 3}
          isAnimationActive={false}
          content={<TreemapCell onSelectNode={onSelectNode} />}
        >
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as { name: string; size: number; rawNode: FolderNode };
              return (
                <div className="rounded-xl border border-border-strong bg-bg-card px-3 py-2 text-xs shadow-xl">
                  <div className="font-semibold text-text-primary">{d.name}</div>
                  <div className="text-text-secondary mt-0.5">
                    {formatBytes(d.size)} · {d.rawNode.isDir ? "Folder (click to drill down)" : "File (click to open in Explorer)"}
                  </div>
                </div>
              );
            }}
          />
        </Treemap>
      </ResponsiveContainer>
    </div>
  );
};
