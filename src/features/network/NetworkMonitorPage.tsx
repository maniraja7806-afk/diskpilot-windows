import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Globe, Network, Play, RefreshCw, Wifi } from "lucide-react";
import { api } from "../../services/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import type { DiagnosticResult, NetworkOverview } from "../../types";
import { formatBytes, formatSpeed } from "../../utils/format";

export const NetworkMonitorPage: React.FC = () => {
  const history = useAppStore((s) => s.telemetryHistory);
  const settings = useAppStore((s) => s.settings);
  const refreshCounter = useAppStore((s) => s.refreshCounter);

  const [overview, setOverview] = useState<NetworkOverview | null>(null);
  const [publicIp, setPublicIp] = useState<string | null>(null);
  const [ipLoading, setIpLoading] = useState(false);

  const [diagHost, setDiagHost] = useState("1.1.1.1");
  const [diagTool, setDiagTool] = useState<"ping" | "dns" | "traceroute">("ping");
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<DiagnosticResult | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);

  const load = async () => {
    try {
      setOverview(await api.getNetworkInfo());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, [refreshCounter]);

  const checkPublicIp = async () => {
    setIpLoading(true);
    try {
      setPublicIp(await api.requestPublicIp());
    } catch (err) {
      setPublicIp(`Lookup error: ${String(err)}`);
    } finally {
      setIpLoading(false);
    }
  };

  const runDiagnostic = async () => {
    setDiagRunning(true);
    setDiagError(null);
    try {
      const res = await api.runNetworkDiagnostic(diagTool, diagHost);
      setDiagResult(res);
    } catch (err) {
      setDiagError(String(err));
    } finally {
      setDiagRunning(false);
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-5">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Network Monitor & Diagnostics</h1>
          <p className="text-xs text-text-secondary">
            Active Windows adapters, IP/DNS/Gateway config, Wi-Fi telemetry, and built-in
            Ping/DNS/Traceroute diagnostics (zero packet interception)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void checkPublicIp()}
            disabled={!settings.allowPublicIpLookupOnRequest || ipLoading}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary disabled:opacity-40"
            title="Only queries external IP service when you explicitly click"
          >
            <Globe className="h-3.5 w-3.5 text-cyan-400" />
            {ipLoading ? "Checking..." : publicIp ? `Public IP: ${publicIp}` : "Lookup Public IP"}
          </button>
          <button
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-elevated px-3 py-2 text-xs text-text-primary"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {overview && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Network className="h-4 w-4 text-accent" /> Live Throughput
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Download</div>
                <div className="text-base font-bold text-cyan-400">
                  {formatSpeed(overview.downloadBps)}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Upload</div>
                <div className="text-base font-bold text-violet-400">
                  {formatSpeed(overview.uploadBps)}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Total Received</div>
                <div className="font-semibold text-text-primary">
                  {formatBytes(overview.totalReceivedBytes)}
                </div>
              </div>
              <div className="rounded-xl bg-bg-primary p-3">
                <div className="text-text-muted">Total Sent</div>
                <div className="font-semibold text-text-primary">
                  {formatBytes(overview.totalTransmittedBytes)}
                </div>
              </div>
            </div>
            <div className="pt-1 text-text-secondary">
              Status: <strong className="text-emerald-400">{overview.connectionStatus}</strong>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-border-subtle bg-bg-card p-4">
            <div className="text-sm font-semibold text-text-primary mb-2">
              Throughput History (KB/s)
            </div>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history.slice(-60)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#94a3b8" }} minTickGap={20} />
                  <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="netDownKBps"
                    name="Download KB/s"
                    stroke="#06b6d4"
                    fill="#06b6d4"
                    fillOpacity={0.2}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="netUpKBps"
                    name="Upload KB/s"
                    stroke="#8b5cf6"
                    fill="#8b5cf6"
                    fillOpacity={0.18}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Adapters & Wi-Fi */}
      {overview && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3 text-xs">
            <div className="text-sm font-semibold text-text-primary">
              Active IP Network Adapters ({overview.adapters.length})
            </div>
            {overview.adapters.map((a, idx) => (
              <div key={idx} className="rounded-xl bg-bg-primary p-3 space-y-1">
                <div className="font-semibold text-text-primary">{a.description}</div>
                <div className="font-mono text-[11px] text-text-secondary selectable">
                  IPv4: {a.ipv4Addresses.join(", ") || "None"} · MAC: {a.macAddress ?? "Unavailable"}
                </div>
                <div className="text-text-muted">
                  Gateway: {a.defaultGateways.join(", ") || "None"} · DNS:{" "}
                  {a.dnsServers.join(", ") || "Auto/None"} · DHCP:{" "}
                  {a.dhcpEnabled ? "Enabled" : "Static"}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Wifi className="h-4 w-4 text-accent" /> Wi-Fi Connection Details
            </div>
            {!overview.wifi ? (
              <div className="rounded-xl bg-bg-primary p-4 text-text-muted">
                No active wireless interface detected (Ethernet or adapter disconnected).
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-bg-primary p-3">
                  <div className="text-text-muted">SSID</div>
                  <div className="font-semibold text-text-primary">
                    {overview.wifi.ssid ?? "Disconnected"}
                  </div>
                </div>
                <div className="rounded-xl bg-bg-primary p-3">
                  <div className="text-text-muted">Signal Strength</div>
                  <div className="font-semibold text-emerald-400">
                    {overview.wifi.signalPct ?? "Unavailable"}
                  </div>
                </div>
                <div className="rounded-xl bg-bg-primary p-3">
                  <div className="text-text-muted">Radio & Channel</div>
                  <div className="font-semibold text-text-primary">
                    {overview.wifi.radioType ?? "N/A"} (Ch {overview.wifi.channel ?? "?"})
                  </div>
                </div>
                <div className="rounded-xl bg-bg-primary p-3">
                  <div className="text-text-muted">Link Rates (RX / TX)</div>
                  <div className="font-semibold text-text-primary">
                    {overview.wifi.receiveRateMbps ?? "?"} /{" "}
                    {overview.wifi.transmitRateMbps ?? "?"} Mbps
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Network Diagnostics */}
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <div className="text-sm font-semibold text-text-primary">Network Diagnostics</div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={diagTool}
            onChange={(e) => setDiagTool(e.target.value as typeof diagTool)}
            className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
          >
            <option value="ping">Ping Test (4 packets + packet loss)</option>
            <option value="dns">DNS Lookup (nslookup)</option>
            <option value="traceroute">Traceroute (tracert)</option>
          </select>
          <input
            type="text"
            value={diagHost}
            onChange={(e) => setDiagHost(e.target.value)}
            placeholder="Hostname or IP (e.g. 1.1.1.1 or dns.google)"
            className="flex-1 min-w-[220px] rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 font-mono text-text-primary"
          />
          <button
            onClick={() => void runDiagnostic()}
            disabled={diagRunning}
            className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-hover disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" /> {diagRunning ? "Running..." : "Run Diagnostic"}
          </button>
        </div>

        {diagError && <div className="text-xs text-rose-400">{diagError}</div>}

        {diagResult && (
          <div className="space-y-2">
            {(diagResult.packetLossPct !== null || diagResult.avgLatencyMs !== null) && (
              <div className="flex gap-4 text-xs">
                <span>
                  Packet Loss:{" "}
                  <strong className="text-text-primary">
                    {diagResult.packetLossPct ?? "Unavailable"}%
                  </strong>
                </span>
                <span>
                  Avg Latency:{" "}
                  <strong className="text-text-primary">
                    {diagResult.avgLatencyMs !== null
                      ? `${diagResult.avgLatencyMs} ms`
                      : "Unavailable"}
                  </strong>
                </span>
              </div>
            )}
            <pre className="max-h-60 overflow-auto rounded-xl border border-border-subtle bg-bg-primary p-3 font-mono text-[11px] text-text-secondary whitespace-pre-wrap selectable">
              {diagResult.output}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
