import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CopyCheck,
  Eye,
  FolderOpen,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api, pickFolderDialog } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { DuplicateGroup, FilePreviewResult, ScanProgressPayload } from "../../types";
import { formatBytes, formatTimestamp } from "../../utils/format";

const CATEGORIES = ["All", "Images", "Documents", "Videos", "Audio", "Archives"];

export const DuplicateFinderPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const globalSearch = useAppStore((s) => s.globalSearch);
  const result = useAppStore((s) => s.duplicateResult);
  const setResult = useAppStore((s) => s.setDuplicateResult);

  const [rootPath, setRootPath] = useState("C:\\Users");
  const [minKb, setMinKb] = useState(10);
  const [category, setCategory] = useState("All");
  const [quickPrefilter, setQuickPrefilter] = useState(true);
  const [requireSameName, setRequireSameName] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<ScanProgressPayload | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<FilePreviewResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.listenDupScanProgress((p) => setProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const runScan = async () => {
    setScanning(true);
    setPaused(false);
    setStatusMsg(null);
    setSelectedPaths(new Set());
    setPreview(null);
    try {
      const res = await api.findDuplicateFiles({
        rootPath,
        minSizeBytes: Math.max(1, minKb) * 1024,
        categoryFilter: category === "All" ? null : category,
        quickPrefilter,
        requireSameName,
        exclusions: settings.scanExclusions,
      });
      setResult(res);
    } catch (err) {
      setStatusMsg(`Scan error: ${String(err)}`);
    } finally {
      setScanning(false);
      setPaused(false);
    }
  };

  const filteredGroups = useMemo(() => {
    if (!result) return [];
    const q = globalSearch.trim().toLowerCase();
    if (!q) return result.groups;
    return result.groups.filter((g) =>
      g.files.some((f) => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)),
    );
  }, [result, globalSearch]);

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const selectDuplicatesKeeping = (mode: "oldest" | "newest") => {
    if (!result) return;
    const next = new Set<string>();
    for (const g of filteredGroups) {
      if (g.files.length < 2) continue;
      const sorted = [...g.files].sort((a, b) => (a.modifiedMs ?? 0) - (b.modifiedMs ?? 0));
      const keeper = mode === "oldest" ? sorted[0] : sorted[sorted.length - 1];
      for (const f of g.files) {
        if (f.path !== keeper.path) next.add(f.path);
      }
    }
    setSelectedPaths(next);
  };

  const keepSpecificFileInGroup = (group: DuplicateGroup, keepPath: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      for (const f of group.files) {
        if (f.path === keepPath) next.delete(f.path);
        else next.add(f.path);
      }
      return next;
    });
  };

  const handleDeleteConfirmed = async () => {
    setConfirmOpen(false);
    const paths = Array.from(selectedPaths);
    if (paths.length === 0) return;
    try {
      const count = await api.deleteFsEntries(paths, false);
      if (result) {
        const updatedGroups = result.groups
          .map((g) => ({
            ...g,
            files: g.files.filter((f) => !selectedPaths.has(f.path)),
          }))
          .filter((g) => g.files.length >= 2);
        setResult({
          ...result,
          groups: updatedGroups,
          totalReclaimableBytes: updatedGroups.reduce((a, b) => a + b.reclaimableBytes, 0),
        });
      }
      setSelectedPaths(new Set());
      setStatusMsg(`Safely moved ${count} duplicate copy(ies) to Windows Recycle Bin.`);
    } catch (err) {
      setStatusMsg(`Failed to recycle duplicates: ${String(err)}`);
    }
  };

  const confirmationDetails = useMemo(() => {
    if (!result) return [];
    const lines: string[] = [];
    for (const g of result.groups) {
      const deletingInGroup = g.files.filter((f) => selectedPaths.has(f.path));
      if (deletingInGroup.length === 0) continue;
      const keepingInGroup = g.files.filter((f) => !selectedPaths.has(f.path));
      lines.push(`[Group ${formatBytes(g.fileSize)}] Keeping ${keepingInGroup.length} copy(ies):`);
      keepingInGroup.forEach((k) => lines.push(`  KEEP: ${k.path}`));
      deletingInGroup.forEach((d) => lines.push(`  RECYCLE: ${d.path}`));
    }
    return lines;
  }, [result, selectedPaths]);

  // Safety guard: ensure at least 1 copy remains in every group unless user explicitly checks all
  const groupsWithAllSelected = useMemo(() => {
    if (!result) return 0;
    return result.groups.filter((g) => g.files.every((f) => selectedPaths.has(f.path))).length;
  }, [result, selectedPaths]);

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Duplicate File Finder</h1>
            <p className="text-xs text-text-secondary">
              Content-verified SHA-256 detection — files with identical names are never assumed equal
              without matching size & cryptographic hash
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-400">
            <ShieldCheck className="h-4 w-4" /> Manual Review & Recycle Bin Only
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={rootPath}
            onChange={(e) => setRootPath(e.target.value)}
            className="flex-1 min-w-[240px] rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs font-mono text-text-primary"
            placeholder="Folder or Drive (e.g. C:\Users)"
          />
          <button
            onClick={async () => {
              const p = await pickFolderDialog("Choose Folder for Duplicate Scan");
              if (p) setRootPath(p);
            }}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Browse
          </button>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                Category: {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={minKb}
            onChange={(e) => setMinKb(Number(e.target.value) || 1)}
            className="w-28 rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
            title="Minimum file size (KB)"
          />
          <span className="text-xs text-text-muted">KB min</span>

          {!scanning ? (
            <button
              onClick={() => void runScan()}
              className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <Play className="h-3.5 w-3.5" /> Find Duplicates
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  const next = !paused;
                  await api.controlDuplicateScan(next ? "pause" : "resume");
                  setPaused(next);
                }}
                className="flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-400"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {paused ? "Resume" : "Pause"}
              </button>
              <button
                onClick={() => void api.controlDuplicateScan("cancel")}
                className="flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white"
              >
                <Square className="h-3.5 w-3.5" /> Cancel
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs text-text-secondary">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={quickPrefilter}
              onChange={(e) => setQuickPrefilter(e.target.checked)}
            />
            Quick partial-hash prefilter before full SHA-256 verification
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={requireSameName}
              onChange={(e) => setRequireSameName(e.target.checked)}
            />
            Also require matching filename (still verified via SHA-256)
          </label>
        </div>

        {scanning && progress && (
          <div className="rounded-xl border border-accent/30 bg-accent/10 p-2.5 text-xs font-mono text-accent truncate">
            {progress.kind === "duplicate_hash" ? "SHA-256 Hashing: " : "Collecting: "}
            {progress.currentPath}
          </div>
        )}
        {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}
      </div>

      {result && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-bg-card px-4 py-3 text-xs">
              <div className="flex flex-wrap gap-4">
                <span>
                  Groups: <strong className="text-text-primary">{filteredGroups.length}</strong>
                </span>
                <span>
                  Hashed: <strong className="text-text-primary">{result.hashedFiles}</strong>
                </span>
                <span>
                  Reclaimable:{" "}
                  <strong className="text-amber-400">
                    {formatBytes(result.totalReclaimableBytes)}
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => selectDuplicatesKeeping("oldest")}
                  className="rounded-lg border border-border-strong bg-bg-elevated px-2.5 py-1 text-text-primary hover:border-accent"
                >
                  Select Duplicates (Keep Oldest)
                </button>
                <button
                  onClick={() => selectDuplicatesKeeping("newest")}
                  className="rounded-lg border border-border-strong bg-bg-elevated px-2.5 py-1 text-text-primary hover:border-accent"
                >
                  Select Duplicates (Keep Newest)
                </button>
                <button
                  onClick={() => setSelectedPaths(new Set())}
                  className="rounded-lg border border-border-subtle px-2.5 py-1 text-text-secondary"
                >
                  Clear
                </button>
                <button
                  onClick={() => setConfirmOpen(true)}
                  disabled={selectedPaths.size === 0}
                  className="flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Recycle Selected ({selectedPaths.size})
                </button>
              </div>
            </div>

            {groupsWithAllSelected > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
                Warning: You currently have ALL copies selected in {groupsWithAllSelected} group(s).
                Uncheck at least one original per group if you want to preserve a copy.
              </div>
            )}

            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {filteredGroups.length === 0 ? (
                <div className="rounded-2xl border border-border-subtle bg-bg-card p-10 text-center text-xs text-text-muted">
                  <CopyCheck className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  No duplicate files found matching your criteria.
                </div>
              ) : (
                filteredGroups.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-accent/15 px-2 py-0.5 font-semibold text-accent">
                          {g.category}
                        </span>
                        <span className="font-semibold text-text-primary">
                          {g.files.length} identical copies · {formatBytes(g.fileSize)} each
                        </span>
                        <span className="text-text-muted font-mono text-[10px]">
                          SHA-256: {g.hash.slice(0, 14)}…
                        </span>
                      </div>
                      <span className="text-amber-400 font-semibold">
                        Reclaimable: {formatBytes(g.reclaimableBytes)}
                      </span>
                    </div>

                    <div className="divide-y divide-border-subtle">
                      {g.files.map((f) => {
                        const checked = selectedPaths.has(f.path);
                        return (
                          <div
                            key={f.path}
                            className="flex items-center justify-between py-2 gap-2 text-xs"
                          >
                            <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePath(f.path)}
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-text-primary truncate">
                                  {f.name}
                                </div>
                                <div className="font-mono text-[10px] text-text-muted truncate selectable">
                                  {f.path}
                                </div>
                              </div>
                            </label>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-text-secondary">
                                {formatTimestamp(f.modifiedMs)}
                              </span>
                              <button
                                onClick={() => keepSpecificFileInGroup(g, f.path)}
                                className="flex items-center gap-1 rounded-lg border border-border-subtle px-2 py-1 text-[10px] text-emerald-400 hover:bg-emerald-500/10"
                                title="Preserve this copy and select all other copies"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Keep This
                              </button>
                              <button
                                onClick={async () => {
                                  const p = await api.previewFile(f.path);
                                  setPreview(p);
                                }}
                                className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-elevated"
                                title="Preview file"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => void api.openInExplorer(f.path)}
                                className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-elevated"
                                title="Show in Windows Explorer"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Preview Panel */}
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-4 flex flex-col">
            <h3 className="text-sm font-semibold text-text-primary mb-2">Copy Preview</h3>
            {!preview ? (
              <div className="flex-1 flex items-center justify-center text-center text-xs text-text-muted p-6">
                Click the eye icon on any duplicate file to preview images or inspect document
                metadata before deciding which copy to keep.
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="font-semibold text-text-primary break-all">{preview.name}</div>
                <div className="font-mono text-[10px] text-text-muted break-all selectable">
                  {preview.path}
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-bg-primary p-2.5 text-[11px]">
                  <div>Size: {formatBytes(preview.size)}</div>
                  <div>Category: {preview.category}</div>
                  <div className="col-span-2">Modified: {formatTimestamp(preview.modifiedMs)}</div>
                </div>
                {preview.previewType === "image" && preview.imageDataUri && (
                  <img
                    src={preview.imageDataUri}
                    alt={preview.name}
                    className="max-h-72 w-full rounded-xl object-contain bg-black/30"
                  />
                )}
                {preview.previewType === "text" && preview.textContent && (
                  <pre className="max-h-72 overflow-auto rounded-xl bg-bg-primary p-3 font-mono text-[11px] text-text-secondary whitespace-pre-wrap">
                    {preview.textContent}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Move Selected Duplicates to Recycle Bin?"
        description="Review all copies below. Selected duplicates will be moved to the Windows Recycle Bin; preserved copies remain untouched."
        details={confirmationDetails}
        confirmLabel={`Move ${selectedPaths.size} Duplicate(s) to Recycle Bin`}
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
};
