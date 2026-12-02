import React, { useEffect, useState } from "react";
import { Cpu, Download, HardDrive, Monitor, RefreshCw, Speaker, Usb } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { HardwareReport } from "../../types";
import { formatBytes } from "../../utils/format";

export const HardwareInfoPage: React.FC = () => {
  const settings = useAppStore((s) => s.settings);
  const refreshCounter = useAppStore((s) => s.refreshCounter);
  const [hw, setHw] = useState<HardwareReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadHw = async () => {
    setLoading(true);
    try {
      setHw(await api.getHardwareInfo());
    } catch (err) {
      setStatusMsg(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHw();
  }, [refreshCounter]);

  const exportHardwareJson = async () => {
    if (!hw) return;
    const dir = settings.reportExportDir || (await api.getDefaultReportsDir());
    const json = JSON.stringify({ generatedAt: new Date().toISOString(), hardware: hw }, null, 2);
    const saved = await api.saveExportFile(
      dir,
      `hardware-report-${Date.now()}.json`,
      Array.from(new TextEncoder().encode(json)),
    );
    setStatusMsg(`Hardware report exported to ${saved}`);
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Hardware Information Center</h1>
          <p className="text-xs text-text-secondary">
            Live SMBIOS, WMI, and Windows GDI display specifications
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void loadHw()}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            onClick={() => void exportHardwareJson()}
            disabled={!hw}
            className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> Export Hardware Report
          </button>
        </div>
      </div>

      {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}

      {hw && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Cpu className="h-4 w-4 text-accent" /> Motherboard, BIOS & Processor
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Motherboard</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {hw.motherboardManufacturer} {hw.motherboardModel}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">BIOS Version</div>
                <div className="font-semibold text-text-primary mt-0.5">
                  {hw.biosVendor} · {hw.biosVersion}
                </div>
              </div>
              <div className="col-span-2 rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Processor</div>
                <div className="font-semibold text-text-primary mt-0.5">{hw.cpuName}</div>
                <div className="text-text-secondary mt-0.5">
                  Socket: {hw.cpuSocket ?? "Unavailable"} · Cores: {hw.cpuCores ?? "?"} · Threads:{" "}
                  {hw.cpuThreads ?? "?"} · Max Clock:{" "}
                  {hw.cpuMaxClockMhz ? `${hw.cpuMaxClockMhz} MHz` : "Unavailable"}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Monitor className="h-4 w-4 text-violet-400" /> GPUs & Connected Displays
            </div>
            <div className="space-y-2">
              {hw.gpus.map((g, i) => (
                <div key={i} className="rounded-xl bg-bg-primary p-2.5 font-medium text-text-primary">
                  GPU {i + 1}: {g}
                </div>
              ))}
              {hw.displays.map((d, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-xl bg-bg-primary p-2.5"
                >
                  <div>
                    <div className="font-semibold text-text-primary">
                      {d.description} {d.primary ? "(Primary)" : ""}
                    </div>
                    <div className="text-text-muted">{d.deviceName}</div>
                  </div>
                  <div className="font-mono font-semibold text-accent">
                    {d.width} × {d.height} @ {d.refreshHz} Hz
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2.5 text-xs">
            <div className="text-sm font-semibold text-text-primary">RAM Modules (SMBIOS)</div>
            {hw.ramModules.length === 0 ? (
              <div className="text-text-muted">SMBIOS RAM slot details unavailable.</div>
            ) : (
              <div className="space-y-2">
                {hw.ramModules.map((m, i) => (
                  <div key={i} className="rounded-xl bg-bg-primary p-3 flex justify-between">
                    <div>
                      <div className="font-semibold text-text-primary">
                        {m.bankLabel} · {m.formFactor}
                      </div>
                      <div className="text-text-secondary">
                        {m.manufacturer} · Part: {m.partNumber}
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-semibold text-text-primary">
                        {formatBytes(m.capacityBytes, 0)}
                      </div>
                      <div className="text-text-muted">
                        {m.speedMhz ? `${m.speedMhz} MT/s` : "Speed N/A"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <HardDrive className="h-4 w-4 text-amber-400" /> Physical Storage Controllers
            </div>
            <div className="space-y-2">
              {hw.storageModels.map((s, i) => (
                <div key={i} className="rounded-xl bg-bg-primary p-3 flex justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-text-primary truncate">{s.model}</div>
                    <div className="text-text-secondary">
                      Interface: {s.interfaceType} · {s.mediaType} · FW:{" "}
                      {s.firmwareRevision ?? "N/A"}
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-text-primary shrink-0">
                    {formatBytes(s.sizeBytes, 1)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Speaker className="h-4 w-4 text-emerald-400" /> Network & Audio Devices
            </div>
            <div className="space-y-1.5">
              {hw.networkAdapters.map((n, i) => (
                <div key={`n-${i}`} className="rounded-lg bg-bg-primary px-3 py-2 text-text-primary">
                  NIC: {n}
                </div>
              ))}
              {hw.audioDevices.map((a, i) => (
                <div key={`a-${i}`} className="rounded-lg bg-bg-primary px-3 py-2 text-text-secondary">
                  Audio: {a}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Usb className="h-4 w-4 text-cyan-400" /> Connected Peripherals
            </div>
            <div className="max-h-56 overflow-y-auto space-y-1">
              {hw.peripherals.length === 0 ? (
                <div className="text-text-muted">No PnP peripherals enumerated.</div>
              ) : (
                hw.peripherals.map((p, i) => (
                  <div key={i} className="rounded-lg bg-bg-primary px-3 py-1.5 text-text-secondary">
                    {p}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
