import React, { useEffect, useState } from "react";
import { BatteryCharging, FileText, RefreshCw } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { BatteryDetails } from "../../types";
import { formatDuration } from "../../utils/format";

export const BatteryHealthPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const refreshCounter = useAppStore((s) => s.refreshCounter);
  const [battery, setBattery] = useState<BatteryDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setBattery(await api.getBatteryHealth());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshCounter]);

  const generateReport = async () => {
    setReportMsg(null);
    try {
      const path = await api.createBatteryReport(settings.reportExportDir || null);
      setReportMsg(`Native Windows battery report generated at: ${path}`);
    } catch (err) {
      setReportMsg(String(err));
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Battery Health & Power</h1>
          <p className="text-xs text-text-secondary">
            Real Windows power status, ACPI static/full capacity, cycle count, and powercfg battery
            reports (unavailable metrics are never fabricated)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            onClick={() => void generateReport()}
            className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            <FileText className="h-3.5 w-3.5" /> Generate Windows Battery Report
          </button>
        </div>
      </div>

      {reportMsg && (
        <div className="rounded-xl border border-border-strong bg-bg-card px-4 py-3 text-xs text-text-primary selectable">
          {reportMsg}
        </div>
      )}

      {battery && (
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <BatteryCharging className="h-6 w-6" />
            </div>
            <div>
              <div className="text-base font-bold text-text-primary">
                {battery.present
                  ? battery.deviceName ?? "System Battery"
                  : "No System Battery Present"}
              </div>
              <div className="text-xs text-text-secondary">{battery.statusMessage}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Current Charge</div>
              <div className="mt-1 text-xl font-bold text-text-primary">
                {battery.chargePct !== null ? `${battery.chargePct}%` : "Unavailable"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Power Source & State</div>
              <div className="mt-1 text-sm font-semibold text-text-primary">
                {battery.powerSource} · {battery.chargingState}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Estimated Battery Health</div>
              <div className="mt-1 text-xl font-bold text-emerald-400">
                {battery.estimatedHealthPct !== null
                  ? `${battery.estimatedHealthPct.toFixed(1)}%`
                  : "Unavailable"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Cycle Count</div>
              <div className="mt-1 text-xl font-bold text-text-primary">
                {battery.cycleCount !== null ? battery.cycleCount : "Unsupported / Unavailable"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Design Capacity</div>
              <div className="mt-1 text-sm font-semibold text-text-primary">
                {battery.designCapacityMwh !== null
                  ? `${battery.designCapacityMwh.toLocaleString()} mWh`
                  : "Unavailable"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Full Charged Capacity</div>
              <div className="mt-1 text-sm font-semibold text-text-primary">
                {battery.fullChargedCapacityMwh !== null
                  ? `${battery.fullChargedCapacityMwh.toLocaleString()} mWh`
                  : "Unavailable"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Chemistry / Voltage</div>
              <div className="mt-1 text-sm font-semibold text-text-primary">
                {battery.chemistry ?? "Unavailable"} ·{" "}
                {battery.voltageMv !== null ? `${battery.voltageMv} mV` : "Voltage N/A"}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3.5">
              <div className="text-text-muted">Estimated Time Remaining</div>
              <div className="mt-1 text-sm font-semibold text-text-primary">
                {battery.remainingSeconds !== null
                  ? formatDuration(battery.remainingSeconds)
                  : "On AC / Calculating"}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
