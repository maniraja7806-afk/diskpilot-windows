import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  ExternalLink,
  File,
  Folder,
  FolderInput,
  FolderPlus,
  Grid,
  HardDrive,
  List,
  Pencil,
  RefreshCw,
  Table2,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ResizableSplitPane } from "../../components/ResizableSplitPane";
import { api, pickFolderDialog } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { ExplorerEntry, FilePreviewResult } from "../../types";
import { formatBytes, formatTimestamp } from "../../utils/format";

export const FileExplorerPage: React.FC = () => {
  const drives = useAppStore((s) => s.drives);
  const refreshDrives = useAppStore((s) => s.refreshDrives);
  const globalSearch = useAppStore((s) => s.globalSearch);
  const refreshCounter = useAppStore((s) => s.refreshCounter);
  const initialPath = useAppStore((s) => s.explorerPath);
  const setStorePath = useAppStore((s) => s.setExplorerPath);

  const [history, setHistory] = useState<string[]>([initialPath || "C:\\"]);
  const [histIdx, setHistIdx] = useState(0);
  const currentPath = history[histIdx] || "C:\\";

  const [entries, setEntries] = useState<ExplorerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"details" | "list" | "grid">("details");
  const [sortField, setSortField] = useState<"name" | "size" | "modified" | "type">("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<FilePreviewResult | null>(null);

  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [renamingEntry, setRenamingEntry] = useState<ExplorerEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const loadDirectory = async (path: string) => {
    setLoading(true);
    setError(null);
    setSelected(new Set());
    try {
      const list = await api.listExplorerDir(path);
      setEntries(list);
      setStorePath(path);
    } catch (err) {
      setError(String(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshDrives();
  }, []);

  useEffect(() => {
    void loadDirectory(currentPath);
  }, [currentPath, refreshCounter]);

  const navigateTo = (path: string) => {
    if (path === currentPath) return;
    const next = history.slice(0, histIdx + 1);
    next.push(path);
    setHistory(next);
    setHistIdx(next.length - 1);
  };

  const goBack = () => {
    if (histIdx > 0) setHistIdx(histIdx - 1);
  };

  const goForward = () => {
    if (histIdx < history.length - 1) setHistIdx(histIdx + 1);
  };

  const goUp = () => {
    const clean = currentPath.replace(/\\+$/, "");
    const idx = clean.lastIndexOf("\\");
    if (idx > 2) {
      navigateTo(clean.slice(0, idx));
    } else if (clean.length > 3) {
      navigateTo(`${clean.slice(0, 2)}\\`);
    }
  };

  const breadcrumbs = useMemo(() => {
    const clean = currentPath.replace(/\\+$/, "");
    const parts = clean.split("\\").filter(Boolean);
    const crumbs: { label: string; path: string }[] = [];
    parts.forEach((p, idx) => {
      if (idx === 0) {
        crumbs.push({ label: p, path: `${p}\\` });
      } else {
        crumbs.push({ label: p, path: `${crumbs[idx - 1].path.replace(/\\$/, "")}\\${p}` });
      }
    });
    return crumbs;
  }, [currentPath]);

  const filteredEntries = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = entries.filter((e) => !q || e.name.toLowerCase().includes(q));
    return list.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortField === "name") cmp = a.name.localeCompare(b.name);
      else if (sortField === "size") cmp = a.size - b.size;
      else if (sortField === "modified") cmp = (a.modifiedMs ?? 0) - (b.modifiedMs ?? 0);
      else cmp = a.extension.localeCompare(b.extension);
      return sortAsc ? cmp : -cmp;
    });
  }, [entries, globalSearch, sortField, sortAsc]);

  const handleOpenItem = async (entry: ExplorerEntry) => {
    if (entry.isDir) {
      navigateTo(entry.path);
      setPreview(null);
    } else {
      try {
        const p = await api.previewFile(entry.path);
        setPreview(p);
      } catch {
        setPreview(null);
      }
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await api.createFolder(currentPath, newFolderName.trim());
      setNewFolderName("");
      setShowNewFolder(false);
      await loadDirectory(currentPath);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRename = async () => {
    if (!renamingEntry || !renameValue.trim()) return;
    try {
      await api.renameFsEntry(renamingEntry.path, renameValue.trim());
      setRenamingEntry(null);
      await loadDirectory(currentPath);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCopyOrMove = async (mode: "copy" | "move") => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    const dest = await pickFolderDialog(`Select Destination to ${mode === "copy" ? "Copy" : "Move"}`);
    if (!dest) return;
    try {
      if (mode === "copy") await api.copyFsEntries(paths, dest);
      else await api.moveFsEntries(paths, dest);
      await loadDirectory(currentPath);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDelete = async () => {
    setConfirmDeleteOpen(false);
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    try {
      await api.deleteFsEntries(paths, false);
      setPreview(null);
      await loadDirectory(currentPath);
    } catch (err) {
      setError(String(err));
    }
  };

  const activeEntry = useMemo(() => {
    const first = Array.from(selected)[0];
    return entries.find((e) => e.path === first) ?? null;
  }, [selected, entries]);

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Explorer Toolbar */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={goBack}
              disabled={histIdx === 0}
              className="rounded-lg border border-border-subtle p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-40"
              title="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              onClick={goForward}
              disabled={histIdx >= history.length - 1}
              className="rounded-lg border border-border-subtle p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-40"
              title="Forward"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={goUp}
              className="rounded-lg border border-border-subtle p-1.5 text-text-secondary hover:text-text-primary"
              title="Up one folder"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              onClick={() => void loadDirectory(currentPath)}
              className="rounded-lg border border-border-subtle p-1.5 text-text-secondary hover:text-text-primary"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {/* Breadcrumbs */}
          <div className="flex flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs">
            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={b.path}>
                {idx > 0 && <span className="text-text-muted">\</span>}
                <button
                  onClick={() => navigateTo(b.path)}
                  className="rounded px-1.5 py-0.5 font-medium text-text-primary hover:bg-bg-elevated shrink-0"
                >
                  {b.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          {/* Drive quick switcher */}
          <div className="flex items-center gap-1">
            {drives.map((d) => (
              <button
                key={d.path}
                onClick={() => navigateTo(d.path)}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
                  currentPath.toLowerCase().startsWith(d.path.toLowerCase())
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border-subtle text-text-secondary"
                }`}
              >
                <HardDrive className="h-3 w-3" /> {d.letter}
              </button>
            ))}
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setShowNewFolder((v) => !v)}
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-text-primary"
            >
              <FolderPlus className="h-3.5 w-3.5" /> New Folder
            </button>
            <button
              onClick={() => {
                if (activeEntry) {
                  setRenamingEntry(activeEntry);
                  setRenameValue(activeEntry.name);
                }
              }}
              disabled={selected.size !== 1}
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-text-primary disabled:opacity-40"
            >
              <Pencil className="h-3.5 w-3.5" /> Rename
            </button>
            <button
              onClick={() => void handleCopyOrMove("copy")}
              disabled={selected.size === 0}
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-text-primary disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" /> Copy To
            </button>
            <button
              onClick={() => void handleCopyOrMove("move")}
              disabled={selected.size === 0}
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-text-primary disabled:opacity-40"
            >
              <FolderInput className="h-3.5 w-3.5" /> Move To
            </button>
            <button
              onClick={() => setConfirmDeleteOpen(true)}
              disabled={selected.size === 0}
              className="flex items-center gap-1 rounded-lg bg-rose-600/90 px-2.5 py-1.5 font-medium text-white disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete ({selected.size})
            </button>
            <button
              onClick={() => void api.openInExplorer(activeEntry?.path ?? currentPath)}
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated px-2.5 py-1.5 text-text-secondary hover:text-text-primary"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Windows Explorer
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as typeof sortField)}
              className="rounded-lg border border-border-subtle bg-bg-primary px-2 py-1 text-xs text-text-primary"
            >
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
              <option value="modified">Sort: Modified</option>
              <option value="type">Sort: Type</option>
            </select>
            <button
              onClick={() => setSortAsc((v) => !v)}
              className="rounded-lg border border-border-subtle px-2 py-1 text-text-secondary"
            >
              {sortAsc ? "Asc" : "Desc"}
            </button>
            <div className="flex rounded-lg border border-border-subtle bg-bg-primary p-0.5">
              <button
                onClick={() => setViewMode("details")}
                className={`rounded p-1 ${viewMode === "details" ? "bg-accent text-white" : "text-text-muted"}`}
                title="Details view"
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`rounded p-1 ${viewMode === "list" ? "bg-accent text-white" : "text-text-muted"}`}
                title="List view"
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setViewMode("grid")}
                className={`rounded p-1 ${viewMode === "grid" ? "bg-accent text-white" : "text-text-muted"}`}
                title="Grid view"
              >
                <Grid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {showNewFolder && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name..."
              className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-xs text-text-primary"
            />
            <button
              onClick={() => void handleCreateFolder()}
              className="rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white"
            >
              Create
            </button>
          </div>
        )}

        {renamingEntry && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="rounded-xl border border-accent bg-bg-primary px-3 py-1.5 text-xs text-text-primary"
            />
            <button
              onClick={() => void handleRename()}
              className="rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white"
            >
              Save Name
            </button>
            <button
              onClick={() => setRenamingEntry(null)}
              className="rounded-xl border border-border-subtle px-3 py-1.5 text-xs text-text-secondary"
            >
              Cancel
            </button>
          </div>
        )}

        {error && <div className="text-xs text-rose-400">{error}</div>}
      </div>

      {/* Resizable File List + File Preview */}
      <div className="flex-1 min-h-0 rounded-2xl border border-border-subtle bg-bg-card overflow-hidden">
        <ResizableSplitPane
          initialLeftPct={66}
          left={
            <div className="h-full overflow-y-auto p-2">
              {viewMode === "details" && (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-bg-elevated text-text-secondary">
                    <tr>
                      <th className="p-2 w-7"></th>
                      <th className="p-2">Name</th>
                      <th className="p-2">Category</th>
                      <th className="p-2">Size</th>
                      <th className="p-2">Modified</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {filteredEntries.map((entry) => {
                      const isSel = selected.has(entry.path);
                      return (
                        <tr
                          key={entry.path}
                          onClick={() => {
                            setSelected(new Set([entry.path]));
                            if (!entry.isDir) void handleOpenItem(entry);
                          }}
                          onDoubleClick={() => {
                            if (entry.isDir) void handleOpenItem(entry);
                            else void api.openFileNative(entry.path);
                          }}
                          className={`cursor-pointer ${
                            isSel ? "bg-accent/15" : "hover:bg-bg-elevated/60"
                          }`}
                        >
                          <td className="p-2" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => {
                                setSelected((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(entry.path)) next.delete(entry.path);
                                  else next.add(entry.path);
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td className="p-2 flex items-center gap-2 font-medium text-text-primary">
                            {entry.isDir ? (
                              <Folder className="h-4 w-4 text-amber-400 shrink-0" />
                            ) : (
                              <File className="h-4 w-4 text-blue-400 shrink-0" />
                            )}
                            <span className="truncate">{entry.name}</span>
                          </td>
                          <td className="p-2 text-text-secondary">{entry.category}</td>
                          <td className="p-2 font-mono text-text-secondary">
                            {entry.isDir ? "—" : formatBytes(entry.size, 1)}
                          </td>
                          <td className="p-2 text-text-muted">
                            {formatTimestamp(entry.modifiedMs)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {viewMode === "list" && (
                <div className="divide-y divide-border-subtle">
                  {filteredEntries.map((entry) => (
                    <div
                      key={entry.path}
                      onClick={() => {
                        setSelected(new Set([entry.path]));
                        if (!entry.isDir) void handleOpenItem(entry);
                      }}
                      onDoubleClick={() => {
                        if (entry.isDir) void handleOpenItem(entry);
                        else void api.openFileNative(entry.path);
                      }}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer text-xs ${
                        selected.has(entry.path) ? "bg-accent/15" : "hover:bg-bg-elevated/60"
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        {entry.isDir ? (
                          <Folder className="h-4 w-4 text-amber-400" />
                        ) : (
                          <File className="h-4 w-4 text-blue-400" />
                        )}
                        <span className="truncate text-text-primary font-medium">{entry.name}</span>
                      </span>
                      <span className="font-mono text-text-secondary">
                        {entry.isDir ? "Folder" : formatBytes(entry.size, 1)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {viewMode === "grid" && (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 p-2">
                  {filteredEntries.map((entry) => (
                    <div
                      key={entry.path}
                      onClick={() => {
                        setSelected(new Set([entry.path]));
                        if (!entry.isDir) void handleOpenItem(entry);
                      }}
                      onDoubleClick={() => {
                        if (entry.isDir) void handleOpenItem(entry);
                        else void api.openFileNative(entry.path);
                      }}
                      className={`rounded-xl border p-3 text-center cursor-pointer transition-colors ${
                        selected.has(entry.path)
                          ? "border-accent bg-accent/15"
                          : "border-border-subtle bg-bg-primary/50 hover:border-border-strong"
                      }`}
                    >
                      <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-bg-elevated">
                        {entry.isDir ? (
                          <Folder className="h-5 w-5 text-amber-400" />
                        ) : (
                          <File className="h-5 w-5 text-blue-400" />
                        )}
                      </div>
                      <div className="truncate text-xs font-medium text-text-primary">
                        {entry.name}
                      </div>
                      <div className="text-[10px] text-text-muted mt-0.5">
                        {entry.isDir ? "Folder" : formatBytes(entry.size, 1)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          }
          right={
            <div className="h-full overflow-y-auto p-4 space-y-3 bg-bg-primary/30">
              <div className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Preview & Properties
              </div>
              {!preview && !activeEntry ? (
                <div className="py-12 text-center text-xs text-text-muted">
                  Select a file or folder to inspect properties and preview contents. Double-click
                  folders to open.
                </div>
              ) : preview ? (
                <div className="space-y-3 text-xs">
                  <div className="font-semibold text-sm text-text-primary break-all">
                    {preview.name}
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-bg-card p-3 space-y-1.5 text-[11px]">
                    <div>
                      <span className="text-text-muted">Category:</span> {preview.category}
                    </div>
                    <div>
                      <span className="text-text-muted">Size:</span> {formatBytes(preview.size)}
                    </div>
                    <div>
                      <span className="text-text-muted">Modified:</span>{" "}
                      {formatTimestamp(preview.modifiedMs)}
                    </div>
                    <div>
                      <span className="text-text-muted">Created:</span>{" "}
                      {formatTimestamp(preview.createdMs)}
                    </div>
                    <div className="font-mono text-[10px] text-text-muted break-all selectable">
                      {preview.path}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void api.openFileNative(preview.path)}
                      className="flex-1 rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Open File
                    </button>
                    <button
                      onClick={() => void navigator.clipboard.writeText(preview.path)}
                      className="rounded-xl border border-border-strong px-3 py-1.5 text-xs text-text-primary"
                    >
                      Copy Path
                    </button>
                  </div>

                  {preview.previewType === "image" && preview.imageDataUri && (
                    <img
                      src={preview.imageDataUri}
                      alt={preview.name}
                      className="max-h-72 w-full rounded-xl object-contain bg-black/30"
                    />
                  )}
                  {preview.previewType === "text" && preview.textContent && (
                    <pre className="max-h-80 overflow-auto rounded-xl border border-border-subtle bg-bg-card p-3 font-mono text-[11px] text-text-secondary whitespace-pre-wrap selectable">
                      {preview.textContent}
                    </pre>
                  )}
                </div>
              ) : (
                activeEntry && (
                  <div className="rounded-xl border border-border-subtle bg-bg-card p-3 space-y-1.5 text-xs">
                    <div className="font-semibold text-text-primary">{activeEntry.name}</div>
                    <div className="text-text-secondary">Type: {activeEntry.category}</div>
                    <div className="text-text-secondary">
                      Modified: {formatTimestamp(activeEntry.modifiedMs)}
                    </div>
                    <div className="font-mono text-[10px] text-text-muted break-all selectable">
                      {activeEntry.path}
                    </div>
                  </div>
                )
              )}
            </div>
          }
        />
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Move Selected Items to Recycle Bin?"
        description="Selected items will be safely moved to the Windows Recycle Bin."
        details={Array.from(selected)}
        confirmLabel={`Move ${selected.size} Item(s) to Recycle Bin`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
};
