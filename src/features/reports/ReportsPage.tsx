import React, { useState } from "react";
import { Download, FileBarChart2, FolderOpen } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import {
  formatBytes,
  formatTimestamp,
  generateCsvContent,
  generateHtmlReport,
  generatePdfBytes,
} from "../../utils/format";

type ReportKind =
  | "storage"
  | "duplicates"
  | "large_files"
  | "hardware"
  | "performance"
  | "startup"
  | "cleanup"
  | "battery";

type ExportFmt = "pdf" | "csv" | "json" | "html";

const REPORT_TYPES: { id: ReportKind; title: string; desc: string }[] = [
  { id: "storage", title: "Storage Analysis Report", desc: "Top folders, extensions, and capacity from latest scan" },
  { id: "duplicates", title: "Duplicate Files Report", desc: "Verified SHA-256 duplicate groups and reclaimable space" },
  { id: "large_files", title: "Large Files Report", desc: "Discovered large files with paths and timestamps" },
  { id: "hardware", title: "Hardware Information Report", desc: "Motherboard, BIOS, CPU, RAM modules, GPUs, displays, storage" },
  { id: "performance", title: "System Performance Report", desc: "Live CPU, RAM, GPU, disk, network, and uptime snapshot" },
  { id: "startup", title: "Startup Applications Report", desc: "Windows Run keys and Startup Folder entries" },
  { id: "cleanup", title: "Cleanup History Report", desc: "Executed cleanup runs, dry runs, and space recovered" },
  { id: "battery", title: "Battery Health Report", desc: "Capacity, health percentage, cycle count, and charging state" },
];

export const ReportsPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const snapshot = useAppStore((s) => s.snapshot);
  const storageScan = useAppStore((s) => s.storageScanResult);
  const largeFiles = useAppStore((s) => s.largeFiles);
  const dupResult = useAppStore((s) => s.duplicateResult);

  const [selectedKind, setSelectedKind] = useState<ReportKind>("performance");
  const [format, setFormat] = useState<ExportFmt>("pdf");
  const [generating, setGenerating] = useState(false);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const buildReportData = async (
    kind: ReportKind,
  ): Promise<{
    title: string;
    subtitle: string;
    summaryPairs: { label: string; value: string }[];
    headers: string[];
    rows: (string | number | null | undefined)[][];
    rawJson: unknown;
  }> => {
    if (kind === "storage") {
      if (!storageScan) throw new Error("Run a Storage Analyzer scan first to generate a Storage Report.");
      return {
        title: "Storage Analysis Report",
        subtitle: `Target: ${storageScan.rootPath}`,
        summaryPairs: [
          { label: "Total Scanned", value: formatBytes(storageScan.totalSize) },
          { label: "Files", value: storageScan.fileCount.toLocaleString() },
          { label: "Folders", value: storageScan.folderCount.toLocaleString() },
          { label: "Inaccessible", value: storageScan.inaccessibleCount.toLocaleString() },
        ],
        headers: ["File", "Extension", "Size", "Location"],
        rows: storageScan.topFiles.map((f) => [f.name, f.extension, formatBytes(f.size), f.parentDir]),
        rawJson: storageScan,
      };
    }

    if (kind === "duplicates") {
      if (!dupResult) throw new Error("Run a Duplicate Finder scan first.");
      return {
        title: "Duplicate Files Report",
        subtitle: `Root: ${dupResult.rootPath}`,
        summaryPairs: [
          { label: "Duplicate Groups", value: String(dupResult.groups.length) },
          { label: "Reclaimable", value: formatBytes(dupResult.totalReclaimableBytes) },
        ],
        headers: ["Category", "SHA-256", "Size Each", "Copies", "Paths"],
        rows: dupResult.groups.map((g) => [
          g.category,
          g.hash.slice(0, 16),
          formatBytes(g.fileSize),
          g.files.length,
          g.files.map((f) => f.path).join(" | "),
        ]),
        rawJson: dupResult,
      };
    }

    if (kind === "large_files") {
      if (largeFiles.length === 0) throw new Error("Run a Large Files scan first.");
      return {
        title: "Large Files Report",
        subtitle: `${largeFiles.length} files discovered`,
        summaryPairs: [{ label: "Files Listed", value: String(largeFiles.length) }],
        headers: ["Name", "Extension", "Size", "Modified", "Path"],
        rows: largeFiles.map((f) => [
          f.name,
          f.extension,
          formatBytes(f.size),
          formatTimestamp(f.modifiedMs),
          f.path,
        ]),
        rawJson: largeFiles,
      };
    }

    if (kind === "hardware") {
      const hw = await api.getHardwareInfo();
      return {
        title: "Hardware Information Report",
        subtitle: `${hw.motherboardManufacturer} ${hw.motherboardModel}`,
        summaryPairs: [
          { label: "CPU", value: hw.cpuName },
          { label: "BIOS", value: `${hw.biosVendor} ${hw.biosVersion}` },
          { label: "RAM Modules", value: String(hw.ramModules.length) },
          { label: "GPUs", value: hw.gpus.join(", ") || "Unavailable" },
        ],
        headers: ["Component", "Details", "Specs"],
        rows: [
          ...hw.ramModules.map((m) => [
            "RAM Module",
            `${m.bankLabel} (${m.manufacturer})`,
            `${formatBytes(m.capacityBytes, 0)} @ ${m.speedMhz ?? "Unavailable"} MT/s`,
          ]),
          ...hw.storageModels.map((s) => [
            "Storage Drive",
            s.model,
            `${s.interfaceType} · ${formatBytes(s.sizeBytes, 1)}`,
          ]),
          ...hw.displays.map((d) => [
            "Display",
            d.description,
            `${d.width}x${d.height} @ ${d.refreshHz}Hz`,
          ]),
        ],
        rawJson: hw,
      };
    }

    if (kind === "startup") {
      const list = await api.getStartupItems();
      return {
        title: "Startup Applications Report",
        subtitle: `${list.length} registered startup entries`,
        summaryPairs: [
          { label: "Total Entries", value: String(list.length) },
          { label: "Enabled", value: String(list.filter((i) => i.enabled).length) },
        ],
        headers: ["Name", "Status", "Source", "Command"],
        rows: list.map((s) => [s.name, s.enabled ? "Enabled" : "Disabled", s.source, s.command]),
        rawJson: list,
      };
    }

    if (kind === "cleanup") {
      const reps = await api.getCleanupReports();
      return {
        title: "Cleanup History Report",
        subtitle: `${reps.length} recorded cleanup sessions`,
        summaryPairs: [{ label: "Sessions", value: String(reps.length) }],
        headers: ["Date", "Mode", "Items", "Recovered", "Failed"],
        rows: reps.map((r) => [
          formatTimestamp(r.createdAt),
          r.dryRun ? "Dry Run" : "Cleanup",
          r.filesCount,
          formatBytes(r.recoveredBytes),
          r.failedCount,
        ]),
        rawJson: reps,
      };
    }

    if (kind === "battery") {
      const bat = await api.getBatteryHealth();
      return {
        title: "Battery Health Report",
        subtitle: bat.statusMessage,
        summaryPairs: [
          { label: "Present", value: bat.present ? "Yes" : "No" },
          { label: "Charge", value: bat.chargePct !== null ? `${bat.chargePct}%` : "Unavailable" },
          {
            label: "Health",
            value: bat.estimatedHealthPct !== null ? `${bat.estimatedHealthPct}%` : "Unavailable",
          },
          {
            label: "Cycle Count",
            value: bat.cycleCount !== null ? String(bat.cycleCount) : "Unavailable",
          },
        ],
        headers: ["Metric", "Value"],
        rows: [
          ["Device Name", bat.deviceName ?? "Unavailable"],
          ["Power Source", bat.powerSource],
          ["Charging State", bat.chargingState],
          [
            "Design Capacity",
            bat.designCapacityMwh !== null ? `${bat.designCapacityMwh} mWh` : "Unavailable",
          ],
          [
            "Full Charged Capacity",
            bat.fullChargedCapacityMwh !== null ? `${bat.fullChargedCapacityMwh} mWh` : "Unavailable",
          ],
          ["Cycle Count", bat.cycleCount !== null ? String(bat.cycleCount) : "Unavailable"],
        ],
        rawJson: bat,
      };
    }

    // performance
    const snap = snapshot ?? (await api.getSystemSnapshot());
    return {
      title: "System Performance Report",
      subtitle: `${snap.computerName} · ${snap.windowsVersion} (Build ${snap.windowsBuild})`,
      summaryPairs: [
        { label: "CPU", value: `${snap.cpuUsagePct.toFixed(1)}% (${snap.cpuModel})` },
        {
          label: "RAM",
          value: `${formatBytes(snap.usedRamBytes)} / ${formatBytes(snap.totalRamBytes)} (${snap.ramUsagePct}%)`,
        },
        {
          label: "CPU Temp",
          value: snap.cpuTemperatureC !== null ? `${snap.cpuTemperatureC} °C` : "Unavailable",
        },
      ],
      headers: ["Drive", "Filesystem", "Total", "Used", "Free", "Utilization"],
      rows: snap.drives.map((d) => [
        d.mountPoint,
        d.fileSystem,
        formatBytes(d.totalBytes),
        formatBytes(d.usedBytes),
        formatBytes(d.availableBytes),
        `${d.utilizationPct.toFixed(1)}%`,
      ]),
      rawJson: snap,
    };
  };

  const handleExport = async () => {
    setGenerating(true);
    setError(null);
    setExportedPath(null);
    try {
      const data = await buildReportData(selectedKind);
      const dir = settings.reportExportDir || (await api.getDefaultReportsDir());
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const filename = `diskpilot-${selectedKind}-${stamp}.${format}`;

      let bytes: number[] = [];
      if (format === "json") {
        const txt = JSON.stringify(
          { generatedAt: new Date().toISOString(), report: data.rawJson },
          null,
          2,
        );
        bytes = Array.from(new TextEncoder().encode(txt));
      } else if (format === "csv") {
        const csv = generateCsvContent(data.headers, data.rows);
        bytes = Array.from(new TextEncoder().encode(csv));
      } else if (format === "html") {
        const html = generateHtmlReport(
          data.title,
          data.subtitle,
          data.headers,
          data.rows,
          data.summaryPairs,
        );
        bytes = Array.from(new TextEncoder().encode(html));
      } else {
        const pdf = generatePdfBytes(
          data.title,
          data.subtitle,
          data.headers,
          data.rows,
          data.summaryPairs,
        );
        bytes = Array.from(pdf);
      }

      const saved = await api.saveExportFile(dir, filename, bytes);
      setExportedPath(saved);
    } catch (err) {
      setError(String(err));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-text-primary">Report Generator</h1>
            <p className="text-xs text-text-secondary">
              Export timestamped system, storage, hardware, and maintenance reports in PDF, CSV,
              JSON, or HTML
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFmt)}
              className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary uppercase font-semibold"
            >
              <option value="pdf">PDF</option>
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
              <option value="html">HTML</option>
            </select>
            <button
              onClick={() => void handleExport()}
              disabled={generating}
              className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              {generating ? "Generating..." : "Generate & Export Report"}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
            {error}
          </div>
        )}
        {exportedPath && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            <span className="truncate selectable">Saved report: {exportedPath}</span>
            <button
              onClick={() => void api.openInExplorer(exportedPath)}
              className="ml-3 flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 font-semibold shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Show File
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            onClick={() => setSelectedKind(rt.id)}
            className={`rounded-2xl border p-4 text-left transition-all ${
              selectedKind === rt.id
                ? "border-accent bg-accent/15"
                : "border-border-subtle bg-bg-card hover:border-border-strong"
            }`}
          >
            <FileBarChart2
              className={`h-5 w-5 mb-2 ${
                selectedKind === rt.id ? "text-accent" : "text-text-secondary"
              }`}
            />
            <div className="text-sm font-semibold text-text-primary">{rt.title}</div>
            <div className="mt-1 text-xs text-text-secondary">{rt.desc}</div>
          </button>
        ))}
      </div>
    </div>
  );
};
