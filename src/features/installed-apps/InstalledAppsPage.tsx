import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, FolderOpen, Play, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { InstalledApp } from "../../types";
import { formatBytes } from "../../utils/format";

export const InstalledAppsPage: React.FC = () => {
  const globalSearch = useAppStore((s) => s.globalSearch);
  const refreshCounter = useAppStore((s) => s.refreshCounter);

  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [publisherFilter, setPublisherFilter] = useState("All");
  const [sortBy, setSortBy] = useState<"name" | "size">("size");
  const [selectedApp, setSelectedApp] = useState<InstalledApp | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState<InstalledApp | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setApps(await api.getInstalledApps());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshCounter]);

  const publishers = useMemo(() => {
    const set = new Set(apps.map((a) => a.publisher).filter(Boolean));
    return ["All", ...Array.from(set).sort()];
  }, [apps]);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return [...apps]
      .filter((a) => {
        if (publisherFilter !== "All" && a.publisher !== publisherFilter) return false;
        if (
          q &&
          !a.name.toLowerCase().includes(q) &&
          !a.publisher.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) =>
        sortBy === "size"
          ? (b.estimatedSizeBytes ?? 0) - (a.estimatedSizeBytes ?? 0)
          : a.name.localeCompare(b.name),
      );
  }, [apps, publisherFilter, globalSearch, sortBy]);

  const handleUninstall = async () => {
    if (!confirmUninstall?.uninstallString) return;
    const target = confirmUninstall;
    setConfirmUninstall(null);
    try {
      await api.uninstallApp(target.uninstallString!);
      setStatusMsg(`Launched Windows uninstaller for ${target.name}.`);
    } catch (err) {
      setStatusMsg(String(err));
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Installed Applications</h1>
            <p className="text-xs text-text-secondary">
              Enumerated from Windows Uninstall registry hives — uses official Windows uninstallers,
              never deletes program folders directly
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={publisherFilter}
              onChange={(e) => setPublisherFilter(e.target.value)}
              className="max-w-[200px] rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-text-primary"
            >
              {publishers.map((p) => (
                <option key={p} value={p}>
                  Publisher: {p}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "name" | "size")}
              className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-text-primary"
            >
              <option value="size">Sort by Size</option>
              <option value="name">Sort by Name</option>
            </select>
            <button
              onClick={() => void load()}
              className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-1.5 text-text-primary"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>
        {statusMsg && <div className="text-xs text-amber-300">{statusMsg}</div>}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-2xl border border-border-subtle bg-bg-card overflow-hidden">
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-bg-elevated text-text-secondary border-b border-border-subtle">
                <tr>
                  <th className="p-3">Application ({filtered.length})</th>
                  <th className="p-3">Publisher</th>
                  <th className="p-3">Version</th>
                  <th className="p-3">Est. Size</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((app) => (
                  <tr
                    key={app.id}
                    onClick={() => setSelectedApp(app)}
                    className={`cursor-pointer ${
                      selectedApp?.id === app.id ? "bg-accent/15" : "hover:bg-bg-elevated/60"
                    }`}
                  >
                    <td className="p-3 font-semibold text-text-primary">{app.name}</td>
                    <td className="p-3 text-text-secondary">{app.publisher}</td>
                    <td className="p-3 font-mono text-text-secondary">{app.version}</td>
                    <td className="p-3 font-mono text-text-primary">
                      {app.estimatedSizeBytes !== null
                        ? formatBytes(app.estimatedSizeBytes, 1)
                        : "Unavailable"}
                    </td>
                    <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {app.installLocation && (
                          <>
                            <button
                              onClick={async () => {
                                try {
                                  await api.launchInstalledApp(app.installLocation!);
                                } catch (err) {
                                  setStatusMsg(String(err));
                                }
                              }}
                              className="rounded-lg p-1.5 text-emerald-400 hover:bg-bg-primary"
                              title="Launch application"
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => void api.openInExplorer(app.installLocation!)}
                              className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary"
                              title="Open installation folder"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => setConfirmUninstall(app)}
                          disabled={!app.uninstallString}
                          className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15 disabled:opacity-30"
                          title="Open Windows uninstaller"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
          <div className="text-sm font-semibold text-text-primary">Application Details</div>
          {!selectedApp ? (
            <div className="py-12 text-center text-text-muted">
              Select an installed application to view publisher, install date, folder, and uninstall
              details.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-base font-bold text-text-primary">{selectedApp.name}</div>
              <div className="rounded-xl bg-bg-primary p-3 space-y-1.5">
                <div>Publisher: {selectedApp.publisher}</div>
                <div>Version: {selectedApp.version}</div>
                <div>Install Date: {selectedApp.installDate ?? "Unavailable"}</div>
                <div>
                  Estimated Size:{" "}
                  {selectedApp.estimatedSizeBytes !== null
                    ? formatBytes(selectedApp.estimatedSizeBytes)
                    : "Unavailable"}
                </div>
                <div>Registry Source: {selectedApp.sourceHive}</div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted mb-1">Installation Location</div>
                <div className="font-mono text-[11px] text-text-secondary break-all selectable">
                  {selectedApp.installLocation ?? "Unavailable"}
                </div>
              </div>
              {selectedApp.uninstallString && (
                <button
                  onClick={() => setConfirmUninstall(selectedApp)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2 font-semibold text-rose-400"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Launch Official Windows Uninstaller
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmUninstall)}
        title={`Uninstall "${confirmUninstall?.name}"?`}
        description="DiskPilot will launch the application's registered Windows uninstaller interface. You can follow or cancel the wizard there."
        confirmLabel="Open Uninstaller"
        onConfirm={() => void handleUninstall()}
        onCancel={() => setConfirmUninstall(null)}
      />
    </div>
  );
};
