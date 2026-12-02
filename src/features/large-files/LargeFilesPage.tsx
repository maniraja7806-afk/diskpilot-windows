import React, { useEffect, useMemo, useState } from "react";
import {
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  FolderInput,
  FolderOpen,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api, pickFolderDialog } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { FileEntrySummary, ScanProgressPayload } from "../../types";
import { formatBytes, formatTimestamp, generateCsvContent } from "../../utils/format";

const SIZE_PRESETS = [
  { label: "> 100 MB", bytes: 100 * 1024 * 1024 },
  { label: "> 500 MB", bytes: 500 * 1024 * 1024 },
  { label: "> 1 GB", bytes: 1024 * 1024 * 1024 },
  { label: "> 5 GB", bytes: 5 * 1024 * 1024 * 1024 },
];

export const LargeFilesPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const globalSearch = useAppStore((s) => s.globalSearch);
  const files = useAppStore((s) => s.largeFiles);
  const setFiles = useAppStore((s) => s.setLargeFiles);

  const [rootPath, setRootPath] = useState("C:\\");
  const [minBytes, setMinBytes] = useState(100 * 1024 * 1024);
  const [customMb, setCustomMb] = useState("");
  const [extFilter, setExtFilter] = useState("");
  const [dirFilter, setDirFilter] = useState("");
  const [sortBy, setSortBy] = useState<"size" | "modified">("size");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgressPayload | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    api.listenLargeScanProgress((p) => setProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const runScan = async () => {
    setScanning(true);
    setStatusMsg(null);
    setSelected(new Set());
    try {
      const threshold = customMb.trim()
        ? Math.max(1, Number(customMb)) * 1024 * 1024
        : minBytes;
      const found = await api.findLargeFiles(rootPath, threshold, settings.scanExclusions);
      setFiles(found);
      setStatusMsg(`Found ${found.length} files matching threshold.`);
    } catch (err) {
      setStatusMsg(`Scan error: ${String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const filteredFiles = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const ef = extFilter.trim().toLowerCase();
    const df = dirFilter.trim().toLowerCase();

    return [...files]
      .filter((f) => {
        if (q && !f.name.toLowerCase().includes(q) && !f.path.toLowerCase().includes(q)) {
          return false;
        }
        if (ef && !f.extension.toLowerCase().includes(ef)) return false;
        if (df && !f.parentDir.toLowerCase().includes(df)) return false;
        return true;
      })
      .sort((a, b) =>
        sortBy === "size"
          ? b.size - a.size
          : (b.modifiedMs ?? 0) - (a.modifiedMs ?? 0),
      );
  }, [files, globalSearch, extFilter, dirFilter, sortBy]);

  const toggleSelect = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    setConfirmDeleteOpen(false);
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    try {
      const count = await api.deleteFsEntries(paths, false);
      setFiles(files.filter((f) => !selected.has(f.path)));
      setSelected(new Set());
      setStatusMsg(`Moved ${count} file(s) to Windows Recycle Bin.`);
    } catch (err) {
      setStatusMsg(`Delete failed: ${String(err)}`);
    }
  };

  const handleMoveSelected = async () => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    const dest = await pickFolderDialog("Choose Destination Folder to Move Selected Files");
    if (!dest) return;
    try {
      const moved = await api.moveFsEntries(paths, dest);
      setFiles(files.filter((f) => !selected.has(f.path)));
      setSelected(new Set());
      setStatusMsg(`Moved ${moved} file(s) to ${dest}.`);
    } catch (err) {
      setStatusMsg(`Move failed: ${String(err)}`);
    }
  };

  const exportCsv = async () => {
    const csv = generateCsvContent(
      ["Name", "Size (Bytes)", "Extension", "Path", "Modified", "Last Accessed"],
      filteredFiles.map((f: FileEntrySummary) => [
        f.name,
        f.size,
        f.extension,
        f.path,
        formatTimestamp(f.modifiedMs),
        formatTimestamp(f.accessedMs),
      ]),
    );
    const dir = settings.reportExportDir || (await api.getDefaultReportsDir());
    const savedPath = await api.saveExportFile(
      dir,
      `large-files-${Date.now()}.csv`,
      Array.from(new TextEncoder().encode(csv)),
    );
    setStatusMsg(`Exported CSV to ${savedPath}`);
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Large File Finder</h1>
            <p className="text-xs text-text-secondary">
              Discover oversized files across drives and safely move, open, or recycle them
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SIZE_PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  setCustomMb("");
                  setMinBytes(p.bytes);
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  !customMb && minBytes === p.bytes
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border-subtle bg-bg-primary text-text-secondary hover:text-text-primary"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={rootPath}
            onChange={(e) => setRootPath(e.target.value)}
            className="flex-1 min-w-[220px] rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs font-mono text-text-primary"
            placeholder="Scan root (e.g. C:\)"
          />
          <button
            onClick={async () => {
              const p = await pickFolderDialog("Choose Folder");
              if (p) setRootPath(p);
            }}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Browse
          </button>
          <input
            type="number"
            value={customMb}
            onChange={(e) => setCustomMb(e.target.value)}
            placeholder="Custom min MB"
            className="w-32 rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-xs text-text-primary"
          />
          {!scanning ? (
            <button
              onClick={() => void runScan()}
              className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <Play className="h-3.5 w-3.5" /> Scan Large Files
            </button>
          ) : (
            <button
              onClick={() => void api.cancelLargeScan()}
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <Square className="h-3.5 w-3.5" /> Cancel
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <input
            type="text"
            value={extFilter}
            onChange={(e) => setExtFilter(e.target.value)}
            placeholder="Filter extension (.iso, .mp4)"
            className="w-44 rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs text-text-primary"
          />
          <input
            type="text"
            value={dirFilter}
            onChange={(e) => setDirFilter(e.target.value)}
            placeholder="Filter directory path"
            className="w-52 rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs text-text-primary"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "size" | "modified")}
            className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs text-text-primary"
          >
            <option value="size">Sort by Size (Largest)</option>
            <option value="modified">Sort by Modified Date</option>
          </select>

          <div className="ml-auto flex items-center gap-2">
            {selected.size > 0 && (
              <>
                <button
                  onClick={() => void handleMoveSelected()}
                  className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-1.5 text-xs text-text-primary"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Move ({selected.size})
                </button>
                <button
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Recycle ({selected.size})
                </button>
              </>
            )}
            <button
              onClick={() => void exportCsv()}
              disabled={filteredFiles.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-1.5 text-xs text-text-primary disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>

        {scanning && progress && (
          <div className="text-xs text-accent font-mono truncate">
            Scanning ({progress.fileCount.toLocaleString()} files): {progress.currentPath}
          </div>
        )}
        {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}
      </div>

      <div className="rounded-2xl border border-border-subtle bg-bg-card overflow-hidden">
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-bg-elevated text-text-secondary border-b border-border-subtle">
              <tr>
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    checked={filteredFiles.length > 0 && selected.size === filteredFiles.length}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelected(new Set(filteredFiles.map((f) => f.path)));
                      } else {
                        setSelected(new Set());
                      }
                    }}
                  />
                </th>
                <th className="p-3">File Name & Location</th>
                <th className="p-3">Ext</th>
                <th className="p-3">Size</th>
                <th className="p-3">Modified</th>
                <th className="p-3">Last Accessed</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filteredFiles.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-text-muted">
                    <FileSearch className="mx-auto mb-2 h-8 w-8 opacity-40" />
                    Run a scan to discover large files on your drives.
                  </td>
                </tr>
              ) : (
                filteredFiles.map((f) => (
                  <tr key={f.path} className="hover:bg-bg-elevated/60 transition-colors">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selected.has(f.path)}
                        onChange={() => toggleSelect(f.path)}
                      />
                    </td>
                    <td className="p-3 max-w-md">
                      <div className="font-semibold text-text-primary truncate">{f.name}</div>
                      <div className="font-mono text-[10px] text-text-muted truncate selectable">
                        {f.parentDir}
                      </div>
                    </td>
                    <td className="p-3 font-mono text-text-secondary">{f.extension}</td>
                    <td className="p-3 font-mono font-semibold text-accent">
                      {formatBytes(f.size)}
                    </td>
                    <td className="p-3 text-text-secondary">{formatTimestamp(f.modifiedMs)}</td>
                    <td className="p-3 text-text-secondary">{formatTimestamp(f.accessedMs)}</td>
                    <td className="p-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => void api.openFileNative(f.path)}
                          className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary hover:text-text-primary"
                          title="Open file"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => void api.openInExplorer(f.path)}
                          className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary hover:text-text-primary"
                          title="Open containing folder"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            void navigator.clipboard.writeText(f.path);
                            setStatusMsg(`Copied path: ${f.path}`);
                          }}
                          className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary hover:text-text-primary"
                          title="Copy file path"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Move Selected Large Files to Recycle Bin?"
        description="The selected files will be moved to the Windows Recycle Bin so they can be restored if needed."
        details={Array.from(selected)}
        confirmLabel={`Move ${selected.size} to Recycle Bin`}
        onConfirm={() => void handleDeleteSelected()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
};
