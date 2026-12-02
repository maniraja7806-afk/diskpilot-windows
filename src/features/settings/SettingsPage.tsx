import React, { useState } from "react";
import { FolderOpen, ShieldCheck, SunMoon } from "lucide-react";
import { pickFolderDialog } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";

export const SettingsPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const navigate = useAppStore((s) => s.navigate);

  const [newExclusion, setNewExclusion] = useState("");
  const [newLocation, setNewLocation] = useState("");

  return (
    <div className="space-y-5 pb-8">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
        <h1 className="text-lg font-bold text-text-primary">DiskPilot Settings</h1>
        <p className="text-xs text-text-secondary">
          Configure appearance, monitoring intervals, scan exclusions, export locations, and privacy
          controls
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
        {/* Theme & Monitoring */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <SunMoon className="h-4 w-4 text-accent" /> Appearance & Telemetry
          </div>

          <div className="space-y-1.5">
            <label className="text-text-secondary font-medium">Theme</label>
            <div className="flex gap-2">
              {(["dark", "light", "system"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => void updateSettings({ theme: t })}
                  className={`flex-1 rounded-xl border py-2 capitalize font-semibold ${
                    settings.theme === t
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border-subtle bg-bg-primary text-text-secondary"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-text-secondary font-medium">
              Monitoring Refresh Rate ({settings.refreshRateMs} ms)
            </label>
            <select
              value={settings.refreshRateMs}
              onChange={(e) => void updateSettings({ refreshRateMs: Number(e.target.value) })}
              className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
            >
              <option value={1000}>Fast (1.0 second)</option>
              <option value={1500}>Balanced (1.5 seconds)</option>
              <option value={3000}>Power Saver (3.0 seconds)</option>
              <option value={5000}>Low Overhead (5.0 seconds)</option>
            </select>
          </div>

          <label className="flex items-center justify-between rounded-xl bg-bg-primary p-3 cursor-pointer">
            <span>Enable Windows Threshold Notifications</span>
            <input
              type="checkbox"
              checked={settings.notificationsEnabled}
              onChange={(e) => void updateSettings({ notificationsEnabled: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl bg-bg-primary p-3 cursor-pointer">
            <span>Move Cleaned Files to Recycle Bin by Default</span>
            <input
              type="checkbox"
              checked={settings.useRecycleBinOnCleanup}
              onChange={(e) => void updateSettings({ useRecycleBinOnCleanup: e.target.checked })}
            />
          </label>
        </div>

        {/* Report Export & Scheduled Scans */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
          <div className="text-sm font-semibold text-text-primary">
            Reports, Cache & Automation
          </div>

          <div className="space-y-1.5">
            <label className="text-text-secondary font-medium">Report Export Folder</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={settings.reportExportDir}
                onChange={(e) => void updateSettings({ reportExportDir: e.target.value })}
                className="flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 font-mono text-text-primary"
              />
              <button
                onClick={async () => {
                  const p = await pickFolderDialog("Choose Default Reports Folder");
                  if (p) void updateSettings({ reportExportDir: p });
                }}
                className="flex items-center gap-1 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-text-primary"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Browse
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-text-secondary font-medium">
              Telemetry History Retention (Minutes)
            </label>
            <select
              value={settings.keepTelemetryHistoryMinutes}
              onChange={(e) =>
                void updateSettings({ keepTelemetryHistoryMinutes: Number(e.target.value) })
              }
              className="w-full rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
            >
              <option value={15}>15 Minutes</option>
              <option value={60}>1 Hour (Recommended)</option>
              <option value={180}>3 Hours</option>
            </select>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              onClick={() => navigate("scheduler")}
              className="flex-1 rounded-xl border border-border-strong bg-bg-elevated py-2 font-semibold text-text-primary hover:border-accent"
            >
              Manage Scheduled Scans
            </button>
            <button
              onClick={() => navigate("alerts")}
              className="flex-1 rounded-xl border border-border-strong bg-bg-elevated py-2 font-semibold text-text-primary hover:border-accent"
            >
              Configure Alert Rules
            </button>
          </div>
        </div>

        {/* Scan Exclusions & Default Locations */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
          <div className="text-sm font-semibold text-text-primary">Scan Exclusions</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newExclusion}
              onChange={(e) => setNewExclusion(e.target.value)}
              placeholder="Add folder path to exclude..."
              className="flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 font-mono text-text-primary"
            />
            <button
              onClick={() => {
                if (!newExclusion.trim()) return;
                void updateSettings({
                  scanExclusions: [...settings.scanExclusions, newExclusion.trim()],
                });
                setNewExclusion("");
              }}
              className="rounded-xl bg-accent px-3 py-1.5 font-semibold text-white"
            >
              Add
            </button>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {settings.scanExclusions.map((ex, i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg bg-bg-primary px-3 py-1.5 font-mono"
              >
                <span className="truncate">{ex}</span>
                <button
                  onClick={() =>
                    void updateSettings({
                      scanExclusions: settings.scanExclusions.filter((_, idx) => idx !== i),
                    })
                  }
                  className="text-rose-400 hover:underline ml-2"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="pt-2 text-sm font-semibold text-text-primary">Default Scan Locations</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="e.g. D:\"
              className="flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 font-mono text-text-primary"
            />
            <button
              onClick={() => {
                if (!newLocation.trim()) return;
                void updateSettings({
                  defaultScanLocations: [...settings.defaultScanLocations, newLocation.trim()],
                });
                setNewLocation("");
              }}
              className="rounded-xl bg-accent px-3 py-1.5 font-semibold text-white"
            >
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {settings.defaultScanLocations.map((loc, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-lg bg-bg-primary px-2.5 py-1 font-mono"
              >
                {loc}
                <button
                  onClick={() =>
                    void updateSettings({
                      defaultScanLocations: settings.defaultScanLocations.filter(
                        (_, idx) => idx !== i,
                      ),
                    })
                  }
                  className="text-rose-400"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>

        {/* Privacy & About */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <ShieldCheck className="h-4 w-4 text-emerald-400" /> Privacy & About DiskPilot
          </div>
          <label className="flex items-center justify-between rounded-xl bg-bg-primary p-3 cursor-pointer">
            <span>Allow On-Demand Public IP Lookup (only when clicked)</span>
            <input
              type="checkbox"
              checked={settings.allowPublicIpLookupOnRequest}
              onChange={(e) =>
                void updateSettings({ allowPublicIpLookupOnRequest: e.target.checked })
              }
            />
          </label>
          <div className="rounded-xl bg-bg-primary p-3.5 space-y-1.5 text-text-secondary leading-relaxed">
            <div className="font-semibold text-text-primary">Local-First Privacy Guarantee</div>
            <p>
              DiskPilot runs 100% locally on your Windows PC. It never uploads files, never collects
              telemetry, never performs automatic deletions, and stores scan history strictly in your
              local SQLite database.
            </p>
            <div className="pt-1 text-text-muted">
              DiskPilot v1.0.0 · Tauri 2 + Rust + React + TypeScript + SQLite
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
