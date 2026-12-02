import React, { useEffect, useMemo, useState } from "react";
import { FolderOpen, Power, RefreshCw } from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { StartupEntry } from "../../types";

export const StartupManagerPage: React.FC = () => {
  const globalSearch = useAppStore((s) => s.globalSearch);
  const refreshCounter = useAppStore((s) => s.refreshCounter);

  const [entries, setEntries] = useState<StartupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingToggle, setPendingToggle] = useState<{ entry: StartupEntry; enable: boolean } | null>(
    null,
  );
  const [detailEntry, setDetailEntry] = useState<StartupEntry | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setEntries(await api.getStartupItems());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshCounter]);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return entries.filter(
      (e) =>
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.command.toLowerCase().includes(q) ||
        e.source.toLowerCase().includes(q),
    );
  }, [entries, globalSearch]);

  const confirmToggle = async () => {
    if (!pendingToggle) return;
    const { entry, enable } = pendingToggle;
    setPendingToggle(null);
    setStatusMsg(null);
    try {
      await api.setStartupItemEnabled(entry, enable);
      setStatusMsg(`${enable ? "Enabled" : "Disabled"} startup entry "${entry.name}".`);
      await load();
    } catch (err) {
      setStatusMsg(String(err));
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Startup Application Manager</h1>
          <p className="text-xs text-text-secondary">
            Manage Windows Run keys and Startup folders using Windows StartupApproved flags (entries
            are never silently removed)
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-border-strong bg-bg-card px-4 py-2.5 text-xs text-amber-300">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-2xl border border-border-subtle bg-bg-card overflow-hidden">
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-bg-elevated text-text-secondary border-b border-border-subtle">
                <tr>
                  <th className="p-3">Application</th>
                  <th className="p-3">Startup Source</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => setDetailEntry(item)}
                    className="cursor-pointer hover:bg-bg-elevated/60"
                  >
                    <td className="p-3 max-w-sm">
                      <div className="font-semibold text-text-primary truncate">{item.name}</div>
                      <div className="font-mono text-[10px] text-text-muted truncate">
                        {item.exePath ?? item.command}
                      </div>
                    </td>
                    <td className="p-3 text-text-secondary">{item.source}</td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          item.enabled
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-slate-500/20 text-slate-400"
                        }`}
                      >
                        {item.enabled ? "Enabled" : "Disabled"}
                      </span>
                    </td>
                    <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {item.exePath && (
                          <button
                            onClick={() => void api.openInExplorer(item.exePath!)}
                            className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary"
                            title="Open file location"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() =>
                            setPendingToggle({ entry: item, enable: !item.enabled })
                          }
                          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            item.enabled
                              ? "border border-amber-500/40 bg-amber-500/10 text-amber-400"
                              : "bg-accent text-white"
                          }`}
                        >
                          <Power className="h-3 w-3" />
                          {item.enabled ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-3 text-xs">
          <div className="text-sm font-semibold text-text-primary">Startup Item Details</div>
          {!detailEntry ? (
            <div className="py-12 text-center text-text-muted">
              Select a startup entry to inspect its registry hive, command line, and executable
              location.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-base font-bold text-text-primary">{detailEntry.name}</div>
              <div className="rounded-xl bg-bg-primary p-3 space-y-1.5">
                <div>Source: {detailEntry.source}</div>
                <div>Hive: {detailEntry.registryHive ?? "Folder"}</div>
                <div>Publisher: {detailEntry.publisher ?? "Unavailable"}</div>
                <div>Status: {detailEntry.enabled ? "Enabled" : "Disabled"}</div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted mb-1">Command Line</div>
                <div className="font-mono text-[11px] text-text-secondary break-all selectable">
                  {detailEntry.command}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingToggle)}
        danger={false}
        title={`${pendingToggle?.enable ? "Enable" : "Disable"} Startup Entry "${pendingToggle?.entry.name}"?`}
        description="DiskPilot will update Windows' StartupApproved registry setting without deleting the startup registration."
        confirmLabel={pendingToggle?.enable ? "Enable Startup Item" : "Disable Startup Item"}
        onConfirm={() => void confirmToggle()}
        onCancel={() => setPendingToggle(null)}
      />
    </div>
  );
};
