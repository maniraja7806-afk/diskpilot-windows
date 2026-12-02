import React, { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BatteryCharging,
  Clock,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
  Network,
  Server,
} from "lucide-react";
import { MetricCard } from "../../components/MetricCard";
import { useAppStore } from "../../stores/useAppStore";
import type { TimeRangeKey } from "../../types";
import { formatBytes, formatDuration, formatSpeed } from "../../utils/format";

const TIME_RANGES: { key: TimeRangeKey; label: string; ms: number }[] = [
  { key: "1m", label: "1 Min", ms: 60_000 },
  { key: "5m", label: "5 Min", ms: 300_000 },
  { key: "15m", label: "15 Min", ms: 900_000 },
  { key: "1h", label: "1 Hour", ms: 3_600_000 },
];

export const OverviewPage: React.FC = () => {
  const snapshot = useAppStore((s) => s.snapshot);
  const history = useAppStore((s) => s.telemetryHistory);
  const timeRange = useAppStore((s) => s.timeRange);
  const setTimeRange = useAppStore((s) => s.setTimeRange);
  const navigate = useAppStore((s) => s.navigate);

  const filteredHistory = useMemo(() => {
    const windowMs = TIME_RANGES.find((r) => r.key === timeRange)?.ms ?? 300_000;
    const latestTs = history.length > 0 ? history[history.length - 1].timestampMs : Date.now();
    const cutoff = latestTs - windowMs;
    return history.filter((p) => p.timestampMs >= cutoff);
  }, [history, timeRange]);

  if (!snapshot) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="rounded-2xl border border-border-subtle bg-bg-card px-6 py-5 text-sm text-text-secondary">
          Collecting live Windows system telemetry...
        </div>
      </div>
    );
  }

  const primaryGpu = snapshot.gpus[0];
  const gpuUtil = primaryGpu?.utilizationPct;
  const hasDiskActivity = snapshot.diskReadBps !== null && snapshot.diskWriteBps !== null;

  return (
    <div className="space-y-5 pb-6">
      {/* System Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
            <Server className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-bold text-text-primary">{snapshot.computerName}</h1>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                Live Windows Telemetry
              </span>
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              {snapshot.windowsVersion} · Build {snapshot.windowsBuild} · {snapshot.cpuModel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="flex items-center justify-end gap-1.5 text-xs text-text-muted">
              <Clock className="h-3.5 w-3.5" /> System Uptime
            </div>
            <div className="text-sm font-semibold text-text-primary">
              {formatDuration(snapshot.uptimeSeconds)}
            </div>
          </div>

          <div className="flex rounded-xl border border-border-subtle bg-bg-primary p-1">
            {TIME_RANGES.map((r) => (
              <button
                key={r.key}
                onClick={() => setTimeRange(r.key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  timeRange === r.key
                    ? "bg-accent text-white"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          title="CPU Usage"
          value={`${snapshot.cpuUsagePct.toFixed(1)}%`}
          subtitle={`${snapshot.physicalCores ?? "?"} Cores / ${snapshot.logicalCores} Threads · ${
            snapshot.cpuFrequencyMhz ? `${snapshot.cpuFrequencyMhz} MHz` : "Freq Unavailable"
          }`}
          icon={<Cpu className="h-4 w-4" />}
          badge={
            snapshot.cpuTemperatureC !== null
              ? `${snapshot.cpuTemperatureC.toFixed(1)} °C`
              : "Temp Unavailable"
          }
          badgeTone={snapshot.cpuTemperatureC !== null ? "default" : "unavailable"}
          progressPct={snapshot.cpuUsagePct}
        />

        <MetricCard
          title="Memory (RAM)"
          value={`${snapshot.ramUsagePct.toFixed(1)}%`}
          subtitle={`${formatBytes(snapshot.usedRamBytes, 1)} used · ${formatBytes(
            snapshot.availableRamBytes,
            1,
          )} avail of ${formatBytes(snapshot.totalRamBytes, 0)}`}
          icon={<MemoryStick className="h-4 w-4" />}
          badge={snapshot.ramUsagePct > 85 ? "High" : "Healthy"}
          badgeTone={snapshot.ramUsagePct > 85 ? "warn" : "good"}
          progressPct={snapshot.ramUsagePct}
        />

        <MetricCard
          title="GPU"
          value={
            gpuUtil !== null && gpuUtil !== undefined ? `${gpuUtil.toFixed(1)}%` : "Unavailable"
          }
          subtitle={primaryGpu ? primaryGpu.name : "No GPU adapter detected"}
          icon={<Monitor className="h-4 w-4" />}
          badge={
            primaryGpu?.adapterRamBytes
              ? formatBytes(primaryGpu.adapterRamBytes, 0)
              : "Counter N/A"
          }
          badgeTone={gpuUtil !== null && gpuUtil !== undefined ? "default" : "unavailable"}
          progressPct={gpuUtil ?? null}
        />

        <MetricCard
          title="Network Speed"
          value={`↓ ${formatSpeed(snapshot.network.downloadBps)}`}
          subtitle={`↑ ${formatSpeed(snapshot.network.uploadBps)}`}
          icon={<Network className="h-4 w-4" />}
          badge="Active"
          badgeTone="good"
        />

        <MetricCard
          title="Battery"
          value={
            snapshot.battery.present
              ? snapshot.battery.chargePct !== null
                ? `${snapshot.battery.chargePct}%`
                : "Unavailable"
              : "No Battery"
          }
          subtitle={`${snapshot.battery.powerSource} · ${snapshot.battery.chargingState}`}
          icon={<BatteryCharging className="h-4 w-4" />}
          badge={snapshot.battery.present ? snapshot.battery.chargingState : "Desktop / N/A"}
          badgeTone={snapshot.battery.present ? "good" : "unavailable"}
          progressPct={snapshot.battery.chargePct}
        />
      </div>

      {/* Live Performance Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* CPU & RAM Chart */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">CPU & RAM Utilization</h2>
              <p className="text-xs text-text-secondary">
                Real-time percentage over last {TIME_RANGES.find((r) => r.key === timeRange)?.label}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-blue-400">
                <span className="h-2 w-2 rounded-full bg-blue-500" /> CPU
              </span>
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> RAM
              </span>
            </div>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={filteredHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} minTickGap={24} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f1623",
                    borderColor: "#334155",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cpuPct"
                  name="CPU %"
                  stroke="#3b82f6"
                  fill="#3b82f6"
                  fillOpacity={0.18}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="ramPct"
                  name="RAM %"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.14}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Network Activity Chart */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Network Activity (KB/s)</h2>
              <p className="text-xs text-text-secondary">
                Download vs Upload across active interfaces
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-cyan-400">
                <span className="h-2 w-2 rounded-full bg-cyan-400" /> Download
              </span>
              <span className="flex items-center gap-1.5 text-violet-400">
                <span className="h-2 w-2 rounded-full bg-violet-400" /> Upload
              </span>
            </div>
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={filteredHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} minTickGap={24} />
                <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f1623",
                    borderColor: "#334155",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="netDownKBps"
                  name="Download KB/s"
                  stroke="#06b6d4"
                  fill="#06b6d4"
                  fillOpacity={0.18}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="netUpKBps"
                  name="Upload KB/s"
                  stroke="#8b5cf6"
                  fill="#8b5cf6"
                  fillOpacity={0.15}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Disk Activity Chart */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">Disk I/O Throughput (MB/s)</h2>
              <p className="text-xs text-text-secondary">
                {hasDiskActivity
                  ? `Read: ${formatSpeed(snapshot.diskReadBps)} · Write: ${formatSpeed(
                      snapshot.diskWriteBps,
                    )}`
                  : "PhysicalDisk performance counters unavailable on this host"}
              </p>
            </div>
            {snapshot.diskActivePct !== null && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-400">
                Active {snapshot.diskActivePct.toFixed(0)}%
              </span>
            )}
          </div>
          <div className="h-44">
            {hasDiskActivity ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={filteredHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} minTickGap={24} />
                  <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f1623",
                      borderColor: "#334155",
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="diskMBs"
                    name="Total I/O MB/s"
                    stroke="#f59e0b"
                    fill="#f59e0b"
                    fillOpacity={0.2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border-subtle text-xs text-text-muted">
                Windows PerfDisk counters are unavailable or restricted.
              </div>
            )}
          </div>
        </div>

        {/* GPU Activity Chart */}
        <div className="rounded-2xl border border-border-subtle bg-bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-text-primary">GPU Engine Utilization</h2>
              <p className="text-xs text-text-secondary">
                {primaryGpu ? primaryGpu.name : "No GPU adapter detected"}
              </p>
            </div>
            <span className="rounded-full bg-bg-elevated px-2.5 py-0.5 text-xs text-text-secondary">
              {gpuUtil !== null && gpuUtil !== undefined ? `${gpuUtil.toFixed(1)}%` : "Unavailable"}
            </span>
          </div>
          <div className="h-44">
            {gpuUtil !== null && gpuUtil !== undefined ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={filteredHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} minTickGap={24} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#94a3b8" }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f1623",
                      borderColor: "#334155",
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="gpuPct"
                    name="GPU %"
                    stroke="#ec4899"
                    fill="#ec4899"
                    fillOpacity={0.18}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border-subtle text-xs text-text-muted text-center px-4">
                GPU performance counters are not exposed by this display driver or virtual adapter.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Connected Storage Drives */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Storage Devices & Volumes</h2>
            <p className="text-xs text-text-secondary">
              Click any volume to analyze space usage in Storage Analyzer
            </p>
          </div>
          <button
            onClick={() => navigate("storage-analyzer")}
            className="rounded-xl bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25 transition-colors"
          >
            Open Storage Analyzer
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {snapshot.drives.map((d) => (
            <button
              key={d.mountPoint}
              onClick={() => navigate("storage-analyzer")}
              className="rounded-xl border border-border-subtle bg-bg-primary/50 p-3.5 text-left hover:border-accent/50 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <HardDrive className="h-4 w-4 text-accent" />
                  <span className="text-sm font-semibold text-text-primary">
                    {d.mountPoint} {d.name ? `(${d.name})` : ""}
                  </span>
                </div>
                <span className="rounded-md bg-bg-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                  {d.fileSystem || "RAW"} · {d.driveType}
                </span>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-bg-elevated">
                <div
                  className={`h-full rounded-full ${
                    d.utilizationPct > 90
                      ? "bg-rose-500"
                      : d.utilizationPct > 75
                        ? "bg-amber-500"
                        : "bg-accent"
                  }`}
                  style={{ width: `${d.utilizationPct}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
                <span>
                  {formatBytes(d.usedBytes, 1)} used of {formatBytes(d.totalBytes, 1)}
                </span>
                <span className="font-semibold text-text-primary">
                  {formatBytes(d.availableBytes, 1)} free ({d.utilizationPct.toFixed(1)}%)
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
