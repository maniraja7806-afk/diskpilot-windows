import React, { useEffect, useMemo, useState } from "react";
import {
  FolderOpen,
  Info,
  Pause,
  Play,
  RefreshCw,
  Shield,
  XCircle,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { ProcessEntry } from "../../types";
import { formatBytes, formatTimestamp } from "../../utils/format";

export const ProcessManagerPage: React.FC = () => {
  const globalSearch = useAppStore((s) => s.globalSearch);
  const refreshCounter = useAppStore((s) => s.refreshCounter);

  const [processes, setProcesses] = useState<ProcessEntry[]>([]);
  const [sortBy, setSortBy] = useState<"cpu" | "memory" | "disk" | "name">("memory");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedProc, setSelectedProc] = useState<ProcessEntry | null>(null);
  const [confirmKill, setConfirmKill] = useState<ProcessEntry | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const fetchProcesses = async () => {
    try {
      const list = await api.getProcesses();
      setProcesses(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetchProcesses();
  }, [refreshCounter]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => void fetchProcesses(), 2500);
    return () => clearInterval(id);
  }, [autoRefresh]);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return [...processes]
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          String(p.pid).includes(q) ||
          (p.exePath?.toLowerCase().includes(q) ?? false),
      )
      .sort((a, b) => {
        if (sortBy === "cpu") return b.cpuPct - a.cpuPct;
        if (sortBy === "memory") return b.memoryBytes - a.memoryBytes;
        if (sortBy === "disk")
          return b.diskReadBytes + b.diskWriteBytes - (a.diskReadBytes + a.diskWriteBytes);
        return a.name.localeCompare(b.name);
      });
  }, [processes, globalSearch, sortBy]);

  const handleKill = async () => {
    if (!confirmKill) return;
    const target = confirmKill;
    setConfirmKill(null);
    try {
      await api.killProcess(target.pid);
      setMessage(`Terminated ${target.name} (PID ${target.pid}).`);
      await fetchProcesses();
    } catch (err) {
      setMessage(String(err));
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Process Manager</h1>
            <p className="text-xs text-text-secondary">
              Inspect active Windows processes, CPU/RAM/Disk consumption — critical system
              processes are protected
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-text-primary"
            >
              <option value="memory">Sort by RAM</option>
              <option value="cpu">Sort by CPU</option>
              <option value="disk">Sort by Disk I/O</option>
              <option value="name">Sort by Name</option>
            </select>
            <button
              onClick={() => setAutoRefresh((v) => !v)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium ${
                autoRefresh
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                  : "border-border-subtle text-text-secondary"
              }`}
            >
              {autoRefresh ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoRefresh ? "Auto-Refresh On" : "Paused"}
            </button>
            <button
              onClick={() => void fetchProcesses()}
              className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-1.5 text-text-primary"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>
        {message && <div className="text-xs text-amber-400">{message}</div>}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-2xl border border-border-subtle bg-bg-card overflow-hidden">
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-bg-elevated text-text-secondary border-b border-border-subtle">
                <tr>
                  <th className="p-3">Process</th>
                  <th className="p-3">PID</th>
                  <th className="p-3">CPU</th>
                  <th className="p-3">Memory</th>
                  <th className="p-3">Disk R/W</th>
                  <th className="p-3">User</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {filtered.map((p) => (
                  <tr
                    key={p.pid}
                    onClick={() => setSelectedProc(p)}
                    className={`cursor-pointer ${
                      selectedProc?.pid === p.pid ? "bg-accent/15" : "hover:bg-bg-elevated/60"
                    }`}
                  >
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-text-primary">{p.name}</span>
                        {p.isCritical && (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400"
                            title="Protected Windows process"
                          >
                            <Shield className="h-2.5 w-2.5" /> Protected
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 font-mono text-text-secondary">{p.pid}</td>
                    <td className="p-3 font-mono text-text-primary">{p.cpuPct.toFixed(1)}%</td>
                    <td className="p-3 font-mono text-text-primary">
                      {formatBytes(p.memoryBytes, 1)}
                    </td>
                    <td className="p-3 font-mono text-text-secondary">
                      {formatBytes(p.diskReadBytes + p.diskWriteBytes, 0)}
                    </td>
                    <td className="p-3 text-text-secondary">{p.userName ?? "SYSTEM / N/A"}</td>
                    <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {p.exePath && (
                          <button
                            onClick={() => void api.openInExplorer(p.exePath!)}
                            className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-primary"
                            title="Open executable location"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => setConfirmKill(p)}
                          disabled={p.isCritical}
                          className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15 disabled:opacity-30"
                          title={
                            p.isCritical
                              ? "Protected critical Windows process"
                              : "End process"
                          }
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Process Details Drawer */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Info className="h-4 w-4 text-accent" /> Process Details
          </div>
          {!selectedProc ? (
            <div className="py-12 text-center text-xs text-text-muted">
              Select any process from the table to inspect executable path, start time, and resource
              details.
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              <div className="text-base font-bold text-text-primary">{selectedProc.name}</div>
              <div className="rounded-xl bg-bg-primary p-3 space-y-1.5">
                <div>PID: {selectedProc.pid}</div>
                <div>Parent PID: {selectedProc.parentPid ?? "Unavailable"}</div>
                <div>Status: {selectedProc.status}</div>
                <div>CPU Usage: {selectedProc.cpuPct.toFixed(1)}%</div>
                <div>Working Set RAM: {formatBytes(selectedProc.memoryBytes)}</div>
                <div>Virtual Memory: {formatBytes(selectedProc.virtualMemoryBytes)}</div>
                <div>Disk Read: {formatBytes(selectedProc.diskReadBytes)}</div>
                <div>Disk Written: {formatBytes(selectedProc.diskWriteBytes)}</div>
                <div>User Account: {selectedProc.userName ?? "Unavailable"}</div>
                <div>
                  Started:{" "}
                  {selectedProc.startTimeUnix
                    ? formatTimestamp(selectedProc.startTimeUnix * 1000)
                    : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted mb-1">Executable Path</div>
                <div className="font-mono text-[11px] text-text-secondary break-all selectable">
                  {selectedProc.exePath ?? "Access restricted / Kernel process"}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmKill)}
        title={`End Process "${confirmKill?.name}" (PID ${confirmKill?.pid})?`}
        description="Ending a running process immediately terminates it and may cause unsaved data loss in that application."
        confirmLabel="End Process"
        onConfirm={() => void handleKill()}
        onCancel={() => setConfirmKill(null)}
      />
    </div>
  );
};
