import React from "react";
import { motion } from "framer-motion";

interface MetricCardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: React.ReactNode;
  badge?: string;
  badgeTone?: "default" | "good" | "warn" | "bad" | "unavailable";
  progressPct?: number | null;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  badge,
  badgeTone = "default",
  progressPct,
}) => {
  const toneCls = {
    default: "bg-accent/15 text-blue-400 border-blue-500/20",
    good: "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
    warn: "bg-amber-500/15 text-amber-400 border-amber-500/20",
    bad: "bg-rose-500/15 text-rose-400 border-rose-500/20",
    unavailable: "bg-slate-500/15 text-slate-400 border-slate-500/20",
  }[badgeTone];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl border border-border-subtle bg-bg-card p-4 shadow-sm hover:border-border-strong transition-colors"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 text-text-secondary">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-bg-elevated text-accent">
            {icon}
          </div>
          <span className="text-xs font-medium tracking-wide uppercase">{title}</span>
        </div>
        {badge && (
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${toneCls}`}>
            {badge}
          </span>
        )}
      </div>
      <div className="mt-3 text-2xl font-semibold tracking-tight text-text-primary">{value}</div>
      {subtitle && <div className="mt-1 text-xs text-text-secondary truncate">{subtitle}</div>}
      {progressPct !== undefined && progressPct !== null && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              progressPct > 90
                ? "bg-rose-500"
                : progressPct > 75
                  ? "bg-amber-500"
                  : "bg-accent"
            }`}
            style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
          />
        </div>
      )}
    </motion.div>
  );
};
