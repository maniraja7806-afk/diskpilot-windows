import React, { useEffect, useState } from "react";
import {
  Bell,
  CheckCheck,
  Cpu,
  HardDrive,
  Minus,
  Search,
  Settings,
  Square,
  X,
} from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import { windowControls } from "../services/tauriApi";
import { formatBytes } from "../utils/format";

interface TopBarProps {
  searchInputRef: React.RefObject<HTMLInputElement>;
}

export const TopBar: React.FC<TopBarProps> = ({ searchInputRef }) => {
  const globalSearch = useAppStore((s) => s.globalSearch);
  const setGlobalSearch = useAppStore((s) => s.setGlobalSearch);
  const snapshot = useAppStore((s) => s.snapshot);
  const alertEvents = useAppStore((s) => s.alertEvents);
  const acknowledgeAlerts = useAppStore((s) => s.acknowledgeAlerts);
  const navigate = useAppStore((s) => s.navigate);
  const [notifOpen, setNotifOpen] = useState(false);

  const unreadCount = alertEvents.filter((e) => !e.acknowledged).length;

  useEffect(() => {
    const closeOnClick = () => setNotifOpen(false);
    if (notifOpen) {
      window.addEventListener("click", closeOnClick);
      return () => window.removeEventListener("click", closeOnClick);
    }
  }, [notifOpen]);

  return (
    <header
      data-tauri-drag-region
      className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-bg-secondary px-3 gap-3"
    >
      {/* Left: DiskPilot logo */}
      <div data-tauri-drag-region className="flex items-center gap-2.5 min-w-[190px]">
        <img
          src="/diskpilot-icon.png"
          alt="DiskPilot"
          className="h-7 w-7 rounded-lg object-cover shadow-sm"
        />
        <div className="leading-tight" data-tauri-drag-region>
          <div className="text-sm font-bold tracking-tight text-text-primary">DiskPilot</div>
          <div className="text-[10px] font-medium text-text-muted">Windows PC Suite</div>
        </div>
      </div>

      {/* Center: Global Search */}
      <div className="relative flex-1 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
        <input
          ref={searchInputRef}
          type="text"
          value={globalSearch}
          onChange={(e) => setGlobalSearch(e.target.value)}
          placeholder="Search current view... (Ctrl+F)"
          className="h-8 w-full rounded-xl border border-border-subtle bg-bg-primary/70 pl-9 pr-8 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
        />
        {globalSearch && (
          <button
            onClick={() => setGlobalSearch("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
            title="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Right: Live status pills + Notifications + Settings + Window Controls */}
      <div className="flex items-center gap-2">
        {snapshot && (
          <div className="hidden lg:flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-primary/60 px-2.5 py-1 text-[11px] text-text-secondary">
            <span className="flex items-center gap-1 font-medium">
              <Cpu className="h-3.5 w-3.5 text-accent" />
              CPU {snapshot.cpuUsagePct.toFixed(0)}%
            </span>
            <span className="text-border-strong">|</span>
            <span className="flex items-center gap-1 font-medium">
              <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
              RAM {formatBytes(snapshot.usedRamBytes, 1)} / {formatBytes(snapshot.totalRamBytes, 0)}
            </span>
          </div>
        )}

        {/* Notifications popover */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => setNotifOpen((v) => !v)}
            className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-border-subtle bg-bg-primary/50 text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors"
            title="System Alerts & Notifications"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-10 z-50 w-80 rounded-2xl border border-border-strong bg-bg-card p-3 shadow-2xl">
              <div className="flex items-center justify-between pb-2 border-b border-border-subtle">
                <span className="text-xs font-semibold text-text-primary">
                  System Alerts ({alertEvents.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void acknowledgeAlerts()}
                    className="flex items-center gap-1 text-[11px] text-accent hover:underline"
                  >
                    <CheckCheck className="h-3 w-3" /> Mark read
                  </button>
                  <button
                    onClick={() => {
                      setNotifOpen(false);
                      navigate("alerts");
                    }}
                    className="text-[11px] text-text-secondary hover:text-text-primary"
                  >
                    Configure
                  </button>
                </div>
              </div>
              <div className="mt-2 max-h-64 overflow-y-auto space-y-2">
                {alertEvents.length === 0 ? (
                  <p className="py-6 text-center text-xs text-text-muted">
                    No active threshold alerts triggered.
                  </p>
                ) : (
                  alertEvents.slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className={`rounded-xl border p-2.5 text-xs ${
                        ev.acknowledged
                          ? "border-border-subtle bg-bg-primary/40 opacity-75"
                          : "border-amber-500/30 bg-amber-500/10"
                      }`}
                    >
                      <div className="font-semibold text-text-primary">{ev.title}</div>
                      <div className="mt-0.5 text-[11px] text-text-secondary">{ev.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => navigate("settings")}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-border-subtle bg-bg-primary/50 text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors"
          title="Settings"
        >
          <Settings className="h-4 w-4" />
        </button>

        {/* Native Window Controls */}
        <div className="ml-1 flex items-center gap-1 border-l border-border-subtle pl-2">
          <button
            onClick={() => void windowControls.minimize()}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors"
            title="Minimize"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void windowControls.toggleMaximize()}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-elevated hover:text-text-primary transition-colors"
            title="Maximize / Restore"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            onClick={() => void windowControls.close()}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary hover:bg-rose-600 hover:text-white transition-colors"
            title="Close DiskPilot"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
