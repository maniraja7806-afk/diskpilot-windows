import React, { useEffect, useState } from "react";
import { AlertTriangle, HardDrive, HeartPulse, Info, RefreshCw } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { StorageHealthDrive } from "../../types";
import { formatBytes } from "../../utils/format";

export const StorageHealthPage: React.FC = () => {
  const refreshCounter = useAppStore((s) => s.refreshCounter);
  const [drives, setDrives] = useState<StorageHealthDrive[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setDrives(await api.getStorageHealth());
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshCounter]);

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Storage Health & SMART Telemetry</h1>
          <p className="text-xs text-text-secondary">
            Physical drive status, NVMe/SATA reliability counters, and SMART failure prediction
            from Windows Storage APIs
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh SMART
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/25 bg-blue-500/10 p-3.5 text-xs text-blue-200">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <span>
          <strong>Diagnostic Note:</strong> SMART and Windows Storage Reliability Counters help
          surface reported drive warnings, temperature, and wear, but cannot guarantee predicting
          every sudden hardware failure. Always maintain regular backups. Unavailable metrics are
          marked honestly without fabricated percentages.
        </span>
      </div>

      {error && <div className="text-xs text-rose-400">{error}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {drives.map((d) => (
          <div
            key={d.deviceId + d.model}
            className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg-elevated text-accent">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-text-primary">{d.model}</div>
                  <div className="text-[11px] text-text-secondary">
                    {d.interfaceType} · {d.mediaType} · {formatBytes(d.sizeBytes, 1)} · FW{" "}
                    {d.firmware ?? "Unavailable"}
                  </div>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  d.warningMessage || d.predictFailure
                    ? "bg-rose-500/15 text-rose-400"
                    : "bg-emerald-500/15 text-emerald-400"
                }`}
              >
                <HeartPulse className="h-3 w-3" /> {d.healthStatus}
              </span>
            </div>

            {d.warningMessage && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{d.warningMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Temperature</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {d.temperatureC !== null ? `${d.temperatureC} °C` : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Power-On Hours</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {d.powerOnHours !== null ? `${d.powerOnHours} hrs` : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Wear Indicator</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {d.wearPct !== null ? `${d.wearPct}%` : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">SMART Failure Predict</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {d.predictFailure === null
                    ? "Restricted / N/A"
                    : d.predictFailure
                      ? "PREDICTED"
                      : "No Failure Predicted"}
                </div>
              </div>
            </div>

            {d.attributes.length > 0 ? (
              <div className="rounded-xl border border-border-subtle bg-bg-primary/40 divide-y divide-border-subtle">
                {d.attributes.map((a) => (
                  <div key={a.name} className="flex items-center justify-between px-3 py-2">
                    <span className="text-text-secondary">{a.name}</span>
                    <span className="font-mono text-text-primary">
                      {a.value} <span className="text-[10px] text-emerald-400">({a.status})</span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-text-muted">
                Extended NVMe/SMART reliability counters are unavailable for this controller or
                require elevated hardware driver access.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
