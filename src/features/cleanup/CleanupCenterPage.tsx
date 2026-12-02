import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type {
  CleanupExecutionResult,
  CleanupReportRecord,
  CleanupScanResult,
} from "../../types";
import { formatBytes, formatTimestamp } from "../../utils/format";

export const CleanupCenterPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const [scan, setScan] = useState<CleanupScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedCat, setExpandedCat] = useState<string | null>("user_temp");
  const [running, setRunning] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<CleanupExecutionResult | null>(null);
  const [lastResult, setLastResult] = useState<CleanupExecutionResult | null>(null);
  const [reports, setReports] = useState<CleanupReportRecord[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadReports = async () => {
    try {
      setReports(await api.getCleanupReports());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadReports();
  }, []);

  const runScan = async () => {
    setScanning(true);
    setDryRunResult(null);
    setLastResult(null);
    try {
      const res = await api.scanCleanup();
      setScan(res);
      // Preselect safe temp/cache items only (never Recycle Bin or Update Cache by default!)
      const safeDefaults = new Set<string>();
      for (const cat of res.categories) {
        if (cat.id === "user_temp" || cat.id === "thumbnail_cache" || cat.id === "app_logs") {
          cat.items.forEach((i) => safeDefaults.add(i.id));
        }
      }
      setSelectedIds(safeDefaults);
    } finally {
      setScanning(false);
    }
  };

  const selectedItems = useMemo(() => {
    if (!scan) return [];
    return scan.categories.flatMap((c) => c.items.filter((i) => selectedIds.has(i.id)));
  }, [scan, selectedIds]);

  const selectedBytes = useMemo(
    () => selectedItems.reduce((acc, i) => acc + i.sizeBytes, 0),
    [selectedItems],
  );

  const toggleCategory = (catId: string) => {
    if (!scan) return;
    const cat = scan.categories.find((c) => c.id === catId);
    if (!cat) return;
    const allSelected = cat.items.length > 0 && cat.items.every((i) => selectedIds.has(i.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const i of cat.items) {
        if (allSelected) next.delete(i.id);
        else next.add(i.id);
      }
      return next;
    });
  };

  const executeDryRun = async () => {
    if (selectedItems.length === 0) return;
    setRunning(true);
    try {
      const res = await api.runCleanup(selectedItems, true, settings.useRecycleBinOnCleanup);
      setDryRunResult(res);
      await loadReports();
    } finally {
      setRunning(false);
    }
  };

  const executeRealCleanup = async () => {
    setConfirmOpen(false);
    if (selectedItems.length === 0) return;
    setRunning(true);
    try {
      const res = await api.runCleanup(selectedItems, false, settings.useRecycleBinOnCleanup);
      setLastResult(res);
      await runScan();
      await loadReports();
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Windows Cleanup Center</h1>
            <p className="text-xs text-text-secondary">
              Safely inspect and clean temporary files, caches, logs, and crash dumps — with dry-run
              preview and zero automatic deletions
            </p>
          </div>
          <button
            onClick={() => void runScan()}
            disabled={scanning}
            className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {scanning ? "Scanning Safe Targets..." : "Scan Cleanup Candidates"}
          </button>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-300">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Safety Guarantees:</strong> Windows system directories, installed programs,
            registry settings, personal Documents/Media, and files currently open by running apps are
            strictly excluded. Non-Recycle-Bin files default to Windows Recycle Bin ({settings.useRecycleBinOnCleanup ? "Enabled" : "Permanent Delete Mode"}).
          </div>
        </div>

        {scan && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-subtle bg-bg-primary/60 p-4 text-xs">
            <div className="flex flex-wrap gap-6">
              <div>
                <div className="text-text-muted">Total Recoverable Found</div>
                <div className="text-lg font-bold text-text-primary">
                  {formatBytes(scan.totalRecoverableBytes)}
                </div>
              </div>
              <div>
                <div className="text-text-muted">Selected for Cleanup</div>
                <div className="text-lg font-bold text-accent">
                  {formatBytes(selectedBytes)} ({selectedItems.length} items)
                </div>
              </div>
              <div>
                <div className="text-text-muted">Locked / In-Use Skipped</div>
                <div className="text-lg font-bold text-text-secondary">
                  {scan.lockedSkippedCount}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => void executeDryRun()}
                disabled={selectedItems.length === 0 || running}
                className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3.5 py-2 font-medium text-text-primary disabled:opacity-40"
              >
                <Eye className="h-3.5 w-3.5" /> Dry-Run Preview
              </button>
              <button
                onClick={() => setConfirmOpen(true)}
                disabled={selectedItems.length === 0 || running}
                className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clean Selected
              </button>
            </div>
          </div>
        )}

        {dryRunResult && (
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3.5 text-xs text-blue-200">
            <strong>Dry-Run Preview Complete:</strong> {dryRunResult.filesProcessed} items verified,{" "}
            <strong>{formatBytes(dryRunResult.recoveredBytes)}</strong> would be recovered. Zero files
            were modified.
          </div>
        )}

        {lastResult && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Cleanup completed: processed {lastResult.filesProcessed} items, recovered{" "}
              <strong>{formatBytes(lastResult.recoveredBytes)}</strong> ({lastResult.failedCount}{" "}
              skipped/failed).
            </span>
          </div>
        )}
      </div>

      {/* Category Cards */}
      {scan && (
        <div className="space-y-3">
          {scan.categories.map((cat) => {
            const checkedCount = cat.items.filter((i) => selectedIds.has(i.id)).length;
            const allChecked = cat.items.length > 0 && checkedCount === cat.items.length;
            const isExpanded = expandedCat === cat.id;

            return (
              <div
                key={cat.id}
                className="rounded-2xl border border-border-subtle bg-bg-card overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={allChecked}
                      disabled={cat.items.length === 0}
                      onChange={() => toggleCategory(cat.id)}
                      className="mt-1"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-text-primary">{cat.name}</span>
                        {!cat.accessible && (
                          <span className="rounded bg-slate-500/20 px-2 py-0.5 text-[10px] text-text-muted">
                            Inaccessible / Not Present
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-text-secondary mt-0.5">{cat.description}</p>
                      <p className="text-[11px] text-text-muted mt-0.5">{cat.safetyNote}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-sm font-bold text-text-primary">
                        {formatBytes(cat.totalBytes)}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {checkedCount}/{cat.items.length} selected ({cat.fileCount} files)
                      </div>
                    </div>
                    <button
                      onClick={() => setExpandedCat(isExpanded ? null : cat.id)}
                      className="rounded-xl border border-border-subtle px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary"
                    >
                      {isExpanded ? "Hide Files" : "Inspect Files"}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-border-subtle bg-bg-primary/40 max-h-60 overflow-y-auto divide-y divide-border-subtle px-4">
                    {cat.items.length === 0 ? (
                      <div className="py-4 text-xs text-text-muted">
                        No cleanable items found in this category.
                      </div>
                    ) : (
                      cat.items.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-center justify-between py-2 text-xs cursor-pointer gap-3"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(item.id)}
                              onChange={() => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                });
                              }}
                            />
                            <span className="truncate font-mono text-[11px] text-text-secondary">
                              {item.path}
                            </span>
                          </span>
                          <span className="font-mono text-text-primary shrink-0">
                            {formatBytes(item.sizeBytes, 1)}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Cleanup Reports History */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
        <h2 className="text-sm font-semibold text-text-primary mb-3">Cleanup Execution History</h2>
        {reports.length === 0 ? (
          <div className="text-xs text-text-muted">No cleanup runs recorded yet.</div>
        ) : (
          <div className="divide-y divide-border-subtle text-xs">
            {reports.map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-semibold text-text-primary">
                    {r.dryRun ? "Dry-Run Preview" : "Cleanup Run"}
                  </span>{" "}
                  · <span className="text-text-secondary">{formatTimestamp(r.createdAt)}</span>
                </div>
                <div className="font-mono text-text-primary">
                  {r.filesCount} items · {formatBytes(r.recoveredBytes)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Windows Cleanup"
        description={`Proceed with cleaning ${selectedItems.length} item(s) totaling ${formatBytes(
          selectedBytes,
        )}? Recycle Bin items will be permanently emptied if selected; other items ${
          settings.useRecycleBinOnCleanup
            ? "will be moved to the Recycle Bin."
            : "will be permanently deleted."
        }`}
        details={selectedItems.map((i) => `${i.path} (${formatBytes(i.sizeBytes, 1)})`)}
        confirmLabel="Execute Cleanup"
        onConfirm={() => void executeRealCleanup()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
