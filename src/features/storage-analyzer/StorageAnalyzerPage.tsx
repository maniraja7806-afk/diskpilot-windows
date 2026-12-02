import React, { useEffect, useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  GitCompare,
  HardDrive,
  Pause,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { SunburstChart } from "../../components/SunburstChart";
import { TreemapChart } from "../../components/TreemapChart";
import { api, pickFolderDialog } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type {
  FolderNode,
  SavedScanSummary,
  ScanComparisonResult,
  ScanProgressPayload,
  StorageScanResult,
} from "../../types";
import { formatBytes, formatSignedBytes, formatTimestamp } from "../../utils/format";

const CAT_COLORS = ["#3b82f6", "#06b6d4", "#8b5cf6", "#10b981", "#f59e0b", "#ec4899", "#64748b"];

export const StorageAnalyzerPage: React.FC = () => {
  const drives = useAppStore((s) => s.drives);
  const refreshDrives = useAppStore((s) => s.refreshDrives);
  const settings = useAppStore((s) => s.settings);
  const globalSearch = useAppStore((s) => s.globalSearch);
  const scanResult = useAppStore((s) => s.storageScanResult);
  const setScanResult = useAppStore((s) => s.setStorageScanResult);
  const openExplorerAt = useAppStore((s) => s.openExplorerAt);

  const [targetPath, setTargetPath] = useState("C:\\");
  const [scanning, setScanning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<ScanProgressPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [drillStack, setDrillStack] = useState<FolderNode[]>([]);
  const [chartTab, setChartTab] = useState<"treemap" | "sunburst" | "donut">("treemap");
  const [savedScans, setSavedScans] = useState<SavedScanSummary[]>([]);
  const [compareBaseId, setCompareBaseId] = useState("");
  const [compareTargetId, setCompareTargetId] = useState("");
  const [comparison, setComparison] = useState<ScanComparisonResult | null>(null);

  const loadSaved = async () => {
    try {
      const list = await api.getSavedScans();
      setSavedScans(list);
      if (list.length >= 2 && !compareBaseId) {
        setCompareBaseId(list[1].id);
        setCompareTargetId(list[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshDrives();
    void loadSaved();
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.listenScanProgress((p) => setProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const startScan = async (pathOverride?: string) => {
    const pathToScan = pathOverride ?? targetPath;
    if (!pathToScan.trim()) return;
    setError(null);
    setScanning(true);
    setPaused(false);
    setProgress(null);
    setDrillStack([]);
    try {
      const res = await api.startStorageScan(pathToScan, settings.scanExclusions);
      setScanResult(res);
      setDrillStack([res.rootNode]);
      await loadSaved();
    } catch (err) {
      setError(String(err));
    } finally {
      setScanning(false);
      setPaused(false);
    }
  };

  const togglePause = async () => {
    const next = !paused;
    await api.controlStorageScan(next ? "pause" : "resume");
    setPaused(next);
  };

  const cancelScan = async () => {
    await api.controlStorageScan("cancel");
  };

  const pickFolder = async () => {
    const picked = await pickFolderDialog("Choose Drive or Folder to Analyze");
    if (picked) setTargetPath(picked);
  };

  const activeNode: FolderNode | null =
    drillStack.length > 0 ? drillStack[drillStack.length - 1] : scanResult?.rootNode ?? null;

  const handleSelectNode = (node: FolderNode) => {
    if (node.isDir && node.children.length > 0) {
      setDrillStack((prev) => [...prev, node]);
    } else if (node.path) {
      openExplorerAt(node.isDir ? node.path : node.path.replace(/\\[^\\]+$/, ""));
    }
  };

  const categoryDistribution = useMemo(() => {
    if (!scanResult) return [];
    const map = new Map<string, number>();
    for (const ext of scanResult.extensions) {
      map.set(ext.category, (map.get(ext.category) ?? 0) + ext.totalSize);
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [scanResult]);

  const filteredChildren = useMemo(() => {
    if (!activeNode) return [];
    const q = globalSearch.trim().toLowerCase();
    return activeNode.children.filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [activeNode, globalSearch]);

  const loadSavedScan = async (id: string) => {
    try {
      const rec = await api.getSavedScanDetail(id);
      const rootNode = JSON.parse(rec.treeJson) as FolderNode;
      const extensions = JSON.parse(rec.extensionsJson);
      const topFiles = JSON.parse(rec.topFilesJson);
      const loaded: StorageScanResult = {
        scanId: rec.summary.id,
        rootPath: rec.summary.rootPath,
        totalSize: rec.summary.totalSize,
        fileCount: rec.summary.fileCount,
        folderCount: rec.summary.folderCount,
        inaccessibleCount: rec.summary.inaccessibleCount,
        inaccessiblePaths: [],
        durationMs: rec.summary.durationMs,
        status: rec.summary.status,
        createdAt: rec.summary.createdAt,
        rootNode,
        topFolders: [],
        topFiles,
        extensions,
      };
      setScanResult(loaded);
      setDrillStack([rootNode]);
    } catch (err) {
      setError(String(err));
    }
  };

  const runComparison = async () => {
    if (!compareBaseId || !compareTargetId) return;
    try {
      const res = await api.compareScans(compareBaseId, compareTargetId);
      setComparison(res);
    } catch (err) {
      setError(String(err));
    }
  };

  const selectedDrive = drives.find((d) =>
    targetPath.toLowerCase().startsWith(d.path.toLowerCase()),
  );

  return (
    <div className="space-y-5 pb-6">
      {/* Drive Selector & Scan Controls */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Advanced Storage Analyzer</h1>
            <p className="text-xs text-text-secondary">
              Scan drives or folders asynchronously with interactive treemap, sunburst, and scan comparison
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {drives.map((d) => (
              <button
                key={d.path}
                onClick={() => setTargetPath(d.path)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  targetPath.toLowerCase() === d.path.toLowerCase()
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border-subtle bg-bg-primary text-text-secondary hover:text-text-primary"
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                {d.letter} ({formatBytes(d.freeBytes, 0)} free)
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            placeholder="Enter drive or folder path (e.g. C:\ or C:\Users)"
            className="flex-1 min-w-[260px] rounded-xl border border-border-subtle bg-bg-primary px-3.5 py-2 text-xs text-text-primary font-mono focus:border-accent focus:outline-none"
          />
          <button
            onClick={() => void pickFolder()}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-primary transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Browse Folder
          </button>

          {!scanning ? (
            <button
              onClick={() => void startScan()}
              className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover transition-colors"
            >
              <Play className="h-3.5 w-3.5" /> Analyze Storage
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => void togglePause()}
                className="flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-400"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {paused ? "Resume" : "Pause"}
              </button>
              <button
                onClick={() => void cancelScan()}
                className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5" /> Cancel
              </button>
            </div>
          )}
        </div>

        {selectedDrive && (
          <div className="flex flex-wrap gap-4 text-xs text-text-secondary pt-1">
            <span>
              Total Capacity:{" "}
              <strong className="text-text-primary">{formatBytes(selectedDrive.totalBytes)}</strong>
            </span>
            <span>
              Used:{" "}
              <strong className="text-text-primary">{formatBytes(selectedDrive.usedBytes)}</strong>
            </span>
            <span>
              Available:{" "}
              <strong className="text-emerald-400">{formatBytes(selectedDrive.freeBytes)}</strong>
            </span>
            <span>
              Filesystem: <strong className="text-text-primary">{selectedDrive.fileSystem}</strong>
            </span>
          </div>
        )}

        {scanning && progress && (
          <div className="rounded-xl border border-accent/30 bg-accent/10 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between font-semibold text-accent">
              <span>{paused ? "Scan Paused" : "Scanning directory tree..."}</span>
              <span>
                {formatBytes(progress.scannedBytes)} · {progress.fileCount.toLocaleString()} files ·{" "}
                {progress.folderCount.toLocaleString()} folders
              </span>
            </div>
            <div className="truncate font-mono text-[11px] text-text-secondary">
              {progress.currentPath}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
            {error}
          </div>
        )}
      </div>

      {/* Scan Results & Interactive Charts */}
      {scanResult && activeNode && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-3.5">
              <div className="text-[11px] text-text-muted uppercase">Scanned Size</div>
              <div className="mt-1 text-lg font-bold text-text-primary">
                {formatBytes(scanResult.totalSize)}
              </div>
            </div>
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-3.5">
              <div className="text-[11px] text-text-muted uppercase">Files</div>
              <div className="mt-1 text-lg font-bold text-text-primary">
                {scanResult.fileCount.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-3.5">
              <div className="text-[11px] text-text-muted uppercase">Folders</div>
              <div className="mt-1 text-lg font-bold text-text-primary">
                {scanResult.folderCount.toLocaleString()}
              </div>
            </div>
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-3.5">
              <div className="text-[11px] text-text-muted uppercase">Duration</div>
              <div className="mt-1 text-lg font-bold text-text-primary">
                {(scanResult.durationMs / 1000).toFixed(2)}s
              </div>
            </div>
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-3.5">
              <div className="text-[11px] text-text-muted uppercase">Inaccessible Items</div>
              <div
                className={`mt-1 text-lg font-bold ${
                  scanResult.inaccessibleCount > 0 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {scanResult.inaccessibleCount.toLocaleString()}
              </div>
            </div>
          </div>

          {scanResult.inaccessibleCount > 0 && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Scan completed with {scanResult.inaccessibleCount} inaccessible paths (Windows
                  system permissions / locked files).
                </div>
                {scanResult.inaccessiblePaths.length > 0 && (
                  <div className="mt-1 font-mono text-[11px] opacity-80">
                    Sample: {scanResult.inaccessiblePaths.slice(0, 3).join(" | ")}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Visualization + Drilldown */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2 rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {drillStack.length > 1 && (
                    <button
                      onClick={() => setDrillStack((s) => s.slice(0, -1))}
                      className="rounded-lg bg-bg-elevated p-1.5 text-text-secondary hover:text-text-primary"
                      title="Up one level"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {drillStack.map((n, idx) => (
                    <React.Fragment key={n.path + idx}>
                      {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-text-muted" />}
                      <button
                        onClick={() => setDrillStack((s) => s.slice(0, idx + 1))}
                        className="rounded-lg px-2 py-1 text-xs font-medium text-text-primary hover:bg-bg-elevated"
                      >
                        {n.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                <div className="flex rounded-xl border border-border-subtle bg-bg-primary p-1 text-xs">
                  {(["treemap", "sunburst", "donut"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setChartTab(t)}
                      className={`rounded-lg px-2.5 py-1 capitalize font-medium ${
                        chartTab === t ? "bg-accent text-white" : "text-text-secondary"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {chartTab === "treemap" && (
                <TreemapChart node={activeNode} onSelectNode={handleSelectNode} />
              )}
              {chartTab === "sunburst" && (
                <SunburstChart node={activeNode} onSelectNode={handleSelectNode} />
              )}
              {chartTab === "donut" && (
                <div className="h-72 flex items-center justify-center gap-6">
                  <ResponsiveContainer width="55%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryDistribution}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={58}
                        outerRadius={96}
                        paddingAngle={2}
                      >
                        {categoryDistribution.map((_, idx) => (
                          <Cell key={idx} fill={CAT_COLORS[idx % CAT_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatBytes(val)} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="space-y-1.5 text-xs">
                    {categoryDistribution.map((c, idx) => (
                      <div key={c.name} className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: CAT_COLORS[idx % CAT_COLORS.length] }}
                        />
                        <span className="text-text-primary font-medium">{c.name}:</span>
                        <span className="text-text-secondary font-mono">{formatBytes(c.value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* File Types Breakdown */}
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-4 flex flex-col">
              <h3 className="text-sm font-semibold text-text-primary mb-2">
                File Type Distribution
              </h3>
              <div className="flex-1 max-h-72 overflow-y-auto space-y-2 pr-1">
                {scanResult.extensions.slice(0, 20).map((ext) => {
                  const pct =
                    scanResult.totalSize > 0
                      ? (ext.totalSize / scanResult.totalSize) * 100
                      : 0;
                  return (
                    <div key={ext.extension} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-medium text-text-primary">
                          {ext.extension}{" "}
                          <span className="text-[10px] font-sans text-text-muted">
                            ({ext.category})
                          </span>
                        </span>
                        <span className="text-text-secondary font-mono">
                          {formatBytes(ext.totalSize, 1)} ({ext.fileCount.toLocaleString()})
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(1, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Folder Hierarchy + Largest Files */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
              <h3 className="text-sm font-semibold text-text-primary mb-3">
                Folder Contents ({activeNode.name})
              </h3>
              <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle">
                {filteredChildren.map((c, idx) => (
                  <div
                    key={c.path + idx}
                    onClick={() => handleSelectNode(c)}
                    className="flex items-center justify-between py-2 px-2 hover:bg-bg-elevated rounded-lg cursor-pointer text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Folder
                        className={`h-4 w-4 shrink-0 ${
                          c.isDir ? "text-amber-400" : "text-text-muted"
                        }`}
                      />
                      <span className="truncate font-medium text-text-primary">{c.name}</span>
                    </div>
                    <div className="ml-3 flex items-center gap-3 shrink-0">
                      <span className="font-mono text-text-secondary">{formatBytes(c.size)}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void api.openInExplorer(c.path);
                        }}
                        className="rounded px-1.5 py-0.5 text-[10px] bg-bg-elevated text-text-secondary hover:text-text-primary"
                      >
                        Explorer
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
              <h3 className="text-sm font-semibold text-text-primary mb-3">Largest Files Found</h3>
              <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle">
                {scanResult.topFiles.slice(0, 30).map((f) => (
                  <div
                    key={f.path}
                    className="flex items-center justify-between py-2 px-2 hover:bg-bg-elevated rounded-lg text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-text-primary">{f.name}</div>
                      <div className="truncate font-mono text-[10px] text-text-muted">
                        {f.parentDir}
                      </div>
                    </div>
                    <div className="ml-3 flex items-center gap-2 shrink-0">
                      <span className="font-mono font-semibold text-text-primary">
                        {formatBytes(f.size)}
                      </span>
                      <button
                        onClick={() => void api.openInExplorer(f.path)}
                        className="rounded px-1.5 py-0.5 text-[10px] bg-bg-elevated text-text-secondary hover:text-text-primary"
                      >
                        Locate
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Saved Scans & Scan Comparison */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Saved Scans & Comparison</h2>
            <p className="text-xs text-text-secondary">
              All completed scans are persisted in local SQLite for historical diffing
            </p>
          </div>
          {savedScans.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={compareBaseId}
                onChange={(e) => setCompareBaseId(e.target.value)}
                className="rounded-xl border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs text-text-primary"
              >
                {savedScans.map((s) => (
                  <option key={s.id} value={s.id}>
                    Base: {s.rootPath} ({formatTimestamp(s.createdAt)})
                  </option>
                ))}
              </select>
              <select
                value={compareTargetId}
                onChange={(e) => setCompareTargetId(e.target.value)}
                className="rounded-xl border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs text-text-primary"
              >
                {savedScans.map((s) => (
                  <option key={s.id} value={s.id}>
                    Target: {s.rootPath} ({formatTimestamp(s.createdAt)})
                  </option>
                ))}
              </select>
              <button
                onClick={() => void runComparison()}
                className="flex items-center gap-1.5 rounded-xl bg-accent/15 px-3 py-1.5 font-semibold text-accent hover:bg-accent/25"
              >
                <GitCompare className="h-3.5 w-3.5" /> Compare
              </button>
            </div>
          )}
        </div>

        {comparison && (
          <div className="rounded-xl border border-border-strong bg-bg-primary/60 p-4 text-xs space-y-2">
            <div className="flex flex-wrap gap-6">
              <span>
                Size Change:{" "}
                <strong
                  className={
                    comparison.sizeDeltaBytes > 0 ? "text-amber-400" : "text-emerald-400"
                  }
                >
                  {formatSignedBytes(comparison.sizeDeltaBytes)}
                </strong>
              </span>
              <span>
                File Count Delta:{" "}
                <strong>
                  {comparison.fileCountDelta >= 0 ? "+" : ""}
                  {comparison.fileCountDelta.toLocaleString()}
                </strong>
              </span>
              <span>
                Folder Count Delta:{" "}
                <strong>
                  {comparison.folderCountDelta >= 0 ? "+" : ""}
                  {comparison.folderCountDelta.toLocaleString()}
                </strong>
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {comparison.categoryDeltas.slice(0, 6).map((cd) => (
                <span
                  key={cd.category}
                  className="rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1"
                >
                  {cd.category}: {formatSignedBytes(cd.deltaBytes)}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="max-h-52 overflow-y-auto divide-y divide-border-subtle">
          {savedScans.length === 0 ? (
            <div className="py-6 text-center text-xs text-text-muted">
              No saved scan sessions yet. Run an analysis above to save one.
            </div>
          ) : (
            savedScans.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between py-2.5 text-xs gap-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-text-primary truncate">{s.rootPath}</div>
                  <div className="text-[11px] text-text-secondary">
                    {formatBytes(s.totalSize)} · {s.fileCount.toLocaleString()} files ·{" "}
                    {formatTimestamp(s.createdAt)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void loadSavedScan(s.id)}
                    className="rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1 text-text-primary hover:border-accent"
                  >
                    Load
                  </button>
                  <button
                    onClick={async () => {
                      await api.removeSavedScan(s.id);
                      await loadSaved();
                    }}
                    className="rounded-lg p-1.5 text-text-muted hover:text-rose-400"
                    title="Delete saved scan"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
