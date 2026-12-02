import React, { useEffect, useState } from "react";
import { BellRing, CheckCheck, Play } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { AlertRule } from "../../types";
import { formatTimestamp } from "../../utils/format";

const RULE_LABELS: Record<string, { label: string; unit: string }> = {
  low_disk_gb: { label: "Low Disk Space Threshold", unit: "GB free minimum" },
  high_ram_pct: { label: "High RAM Usage Threshold", unit: "% memory" },
  high_cpu_pct: { label: "High CPU Usage Threshold", unit: "% CPU" },
  low_battery_pct: { label: "Low Battery Level Threshold", unit: "% charge" },
  storage_health_warn: { label: "Storage Health SMART Warning", unit: "1 = active" },
};

export const AlertsPage: React.FC = () => {
  const alertEvents = useAppStore((s) => s.alertEvents);
  const refreshAlerts = useAppStore((s) => s.refreshAlerts);
  const acknowledgeAlerts = useAppStore((s) => s.acknowledgeAlerts);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadRules = async () => {
    try {
      setRules(await api.getAlertRules());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadRules();
  }, []);

  const saveRule = async (rule: AlertRule) => {
    await api.saveAlertRule(rule);
    setStatusMsg(`Saved alert rule: ${RULE_LABELS[rule.ruleType]?.label ?? rule.ruleType}`);
    await loadRules();
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Storage & System Alerts</h1>
          <p className="text-xs text-text-secondary">
            Configure real-time Windows notification thresholds for disk space, RAM, CPU, battery,
            and drive health
          </p>
        </div>
        <button
          onClick={() => void refreshAlerts()}
          className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white"
        >
          <Play className="h-3.5 w-3.5" /> Evaluate Rules Now
        </button>
      </div>

      {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}

      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <h2 className="text-sm font-semibold text-text-primary">Alert Rules</h2>
        <div className="space-y-2.5 text-xs">
          {rules.map((r) => {
            const meta = RULE_LABELS[r.ruleType] ?? { label: r.ruleType, unit: "" };
            return (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-primary/60 p-3.5"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => void saveRule({ ...r, enabled: e.target.checked })}
                  />
                  <div>
                    <div className="font-semibold text-text-primary">{meta.label}</div>
                    <div className="text-[11px] text-text-muted">Target: {r.target}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {r.ruleType === "low_disk_gb" && (
                    <input
                      type="text"
                      value={r.target}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, target: e.target.value } : x)),
                        )
                      }
                      className="w-20 rounded-lg border border-border-subtle bg-bg-card px-2 py-1 font-mono text-text-primary"
                    />
                  )}
                  <input
                    type="number"
                    value={r.threshold}
                    onChange={(e) =>
                      setRules((prev) =>
                        prev.map((x) =>
                          x.id === r.id ? { ...x, threshold: Number(e.target.value) } : x,
                        ),
                      )
                    }
                    className="w-24 rounded-lg border border-border-subtle bg-bg-card px-2 py-1 font-mono text-text-primary"
                  />
                  <span className="text-text-secondary">{meta.unit}</span>
                  <button
                    onClick={() => void saveRule(r)}
                    className="rounded-lg bg-accent/15 px-3 py-1 font-semibold text-accent hover:bg-accent/25"
                  >
                    Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <BellRing className="h-4 w-4 text-amber-400" /> Triggered Alert History
          </div>
          <button
            onClick={() => void acknowledgeAlerts()}
            className="flex items-center gap-1 text-xs text-accent hover:underline"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Acknowledge All
          </button>
        </div>

        {alertEvents.length === 0 ? (
          <div className="py-6 text-center text-xs text-text-muted">
            No threshold alerts have fired yet.
          </div>
        ) : (
          <div className="divide-y divide-border-subtle text-xs">
            {alertEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between py-2.5 gap-3">
                <div>
                  <div className="font-semibold text-text-primary">{ev.title}</div>
                  <div className="text-text-secondary">{ev.message}</div>
                </div>
                <div className="text-right text-[11px] text-text-muted shrink-0">
                  {formatTimestamp(ev.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
