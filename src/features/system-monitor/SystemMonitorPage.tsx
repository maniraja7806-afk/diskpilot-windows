import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Cpu, HardDrive, ListChecks, MemoryStick, Monitor, Network } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { ProcessEntry } from "../../types";
import { formatBytes, formatSpeed } from "../../utils/format";

export const SystemMonitorPage: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot);
  const navigate = useAppStore((s) => s.navigate);
  const [topMemProcs, setTopMemProcs] = useState<ProcessEntry[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const list = await api.getProcesses();
        setTopMemProcs(list.slice(0, 8));
      } catch {
        // ignore
      }
    };
    void load();
    const id = setInterval(() => void load(), 3000);
    return () => clearInterval(id);
  }, []);

  if (!snapshot) {
    return (
      <div className="p-8 text-center text-xs text-text-muted">
        Loading real-time hardware telemetry...
      </div>
    );
  }

  const coreData = snapshot.perCoreUsage.map((usage, idx) => ({
    core: `C${idx}`,
    usage: Number(usage.toFixed(1)),
  }));

  const primaryGpu = snapshot.gpus[0];

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Real-Time System Monitor</h1>
          <p className="text-xs text-text-secondary">
            Live per-core CPU, memory allocation, GPU engines, disk throughput, and network counters
          </p>
        </div>
        <button
          onClick={() => navigate("process-manager")}
          className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
        >
          <ListChecks className="h-4 w-4" /> Open Process Manager
        </button>
      </div>

      {/* CPU Section */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-text-primary">{snapshot.cpuModel}</h2>
              <p className="text-xs text-text-secondary">
                Physical Cores: {snapshot.physicalCores ?? "Unavailable"} · Logical Cores:{" "}
                {snapshot.logicalCores} · Clock:{" "}
                {snapshot.cpuFrequencyMhz ? `${snapshot.cpuFrequencyMhz} MHz` : "Unavailable"} ·
                Temperature:{" "}
                {snapshot.cpuTemperatureC !== null
                  ? `${snapshot.cpuTemperatureC.toFixed(1)} °C`
                  : "Sensor Unavailable"}
              </p>
            </div>
          </div>
          <div className="text-2xl font-bold text-accent">{snapshot.cpuUsagePct.toFixed(1)}%</div>
        </div>

        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={coreData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
              <XAxis dataKey="core" tick={{ fontSize: 10, fill: "#94a3b8" }} />
              <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10, fill: "#94a3b8" }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f1623",
                  borderColor: "#334155",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Bar dataKey="usage" name="Core Load %" fill="#3b82f6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* RAM + Top Memory Processes */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <MemoryStick className="h-4 w-4 text-emerald-400" /> Memory (RAM)
            </div>
            <span className="text-lg font-bold text-emerald-400">
              {snapshot.ramUsagePct.toFixed(1)}%
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-bg-primary p-3">
              <div className="text-text-muted">Total RAM</div>
              <div className="text-sm font-semibold text-text-primary">
                {formatBytes(snapshot.totalRamBytes)}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3">
              <div className="text-text-muted">Used RAM</div>
              <div className="text-sm font-semibold text-text-primary">
                {formatBytes(snapshot.usedRamBytes)}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3">
              <div className="text-text-muted">Available RAM</div>
              <div className="text-sm font-semibold text-emerald-400">
                {formatBytes(snapshot.availableRamBytes)}
              </div>
            </div>
            <div className="rounded-xl bg-bg-primary p-3">
              <div className="text-text-muted">System Cached</div>
              <div className="text-sm font-semibold text-text-primary">
                {snapshot.cachedRamBytes !== null
                  ? formatBytes(snapshot.cachedRamBytes)
                  : "Unavailable"}
              </div>
            </div>
          </div>
          <div className="pt-1">
            <div className="text-xs font-medium text-text-secondary mb-2">
              Top Memory-Consuming Processes
            </div>
            <div className="divide-y divide-border-subtle text-xs">
              {topMemProcs.map((p) => (
                <div key={p.pid} className="flex items-center justify-between py-1.5">
                  <span className="text-text-primary truncate">
                    {p.name} <span className="text-text-muted">({p.pid})</span>
                  </span>
                  <span className="font-mono text-text-secondary">
                    {formatBytes(p.memoryBytes, 1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* GPU + Disk + Network */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                <Monitor className="h-4 w-4 text-violet-400" /> GPU Telemetry
              </div>
              <span className="text-xs font-semibold text-text-secondary">
                {primaryGpu?.utilizationPct !== null && primaryGpu?.utilizationPct !== undefined
                  ? `${primaryGpu.utilizationPct.toFixed(1)}%`
                  : "Counter Unavailable"}
              </span>
            </div>
            <div className="text-xs text-text-primary font-medium">
              {primaryGpu ? primaryGpu.name : "No GPU detected"}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Dedicated VRAM Used</div>
                <div className="font-semibold text-text-primary">
                  {primaryGpu?.dedicatedUsedBytes !== null &&
                  primaryGpu?.dedicatedUsedBytes !== undefined
                    ? formatBytes(primaryGpu.dedicatedUsedBytes)
                    : primaryGpu?.adapterRamBytes
                      ? `Total ${formatBytes(primaryGpu.adapterRamBytes)}`
                      : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Shared GPU Memory</div>
                <div className="font-semibold text-text-primary">
                  {primaryGpu?.sharedUsedBytes !== null &&
                  primaryGpu?.sharedUsedBytes !== undefined
                    ? formatBytes(primaryGpu.sharedUsedBytes)
                    : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">Video Engine</div>
                <div className="font-semibold text-text-primary">
                  {primaryGpu?.videoEnginePct !== null &&
                  primaryGpu?.videoEnginePct !== undefined
                    ? `${primaryGpu.videoEnginePct.toFixed(1)}%`
                    : "Unavailable"}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-2.5">
                <div className="text-text-muted">GPU Temperature</div>
                <div className="font-semibold text-text-primary">
                  {primaryGpu?.temperatureC !== null && primaryGpu?.temperatureC !== undefined
                    ? `${primaryGpu.temperatureC} °C`
                    : "Sensor Unavailable"}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-text-primary mb-1">
                <HardDrive className="h-4 w-4 text-amber-400" /> Disk Activity
              </div>
              <div>Read: {formatSpeed(snapshot.diskReadBps)}</div>
              <div>Write: {formatSpeed(snapshot.diskWriteBps)}</div>
              <div>
                Active Time:{" "}
                {snapshot.diskActivePct !== null
                  ? `${snapshot.diskActivePct.toFixed(1)}%`
                  : "Unavailable"}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-text-primary mb-1">
                <Network className="h-4 w-4 text-cyan-400" /> Network Totals
              </div>
              <div>Download: {formatSpeed(snapshot.network.downloadBps)}</div>
              <div>Upload: {formatSpeed(snapshot.network.uploadBps)}</div>
              <div>
                Session RX/TX: {formatBytes(snapshot.network.totalReceivedBytes, 1)} /{" "}
                {formatBytes(snapshot.network.totalTransmittedBytes, 1)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
