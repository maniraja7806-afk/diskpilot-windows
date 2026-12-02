import React from "react";
import {
  Activity,
  AppWindow,
  BatteryCharging,
  BellRing,
  CalendarClock,
  CopyCheck,
  Cpu,
  FileBarChart2,
  FileSearch,
  FolderOpen,
  HardDrive,
  HeartPulse,
  LayoutDashboard,
  ListChecks,
  Network,
  Power,
  Settings,
  Sparkles,
} from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import type { NavSectionId } from "../types";

interface NavItem {
  id: NavSectionId;
  label: string;
  icon: React.ReactNode;
}

const NAV_GROUPS: { group: string; items: NavItem[] }[] = [
  {
    group: "Overview & Storage",
    items: [
      { id: "overview", label: "Overview", icon: <LayoutDashboard className="h-4 w-4" /> },
      { id: "storage-analyzer", label: "Storage Analyzer", icon: <HardDrive className="h-4 w-4" /> },
      { id: "large-files", label: "Large Files", icon: <FileSearch className="h-4 w-4" /> },
      { id: "duplicate-finder", label: "Duplicate Finder", icon: <CopyCheck className="h-4 w-4" /> },
      { id: "file-explorer", label: "File Explorer", icon: <FolderOpen className="h-4 w-4" /> },
      { id: "cleanup", label: "Cleanup Center", icon: <Sparkles className="h-4 w-4" /> },
    ],
  },
  {
    group: "Performance & Hardware",
    items: [
      { id: "system-monitor", label: "System Monitor", icon: <Activity className="h-4 w-4" /> },
      { id: "process-manager", label: "Process Manager", icon: <ListChecks className="h-4 w-4" /> },
      { id: "hardware", label: "Hardware Info", icon: <Cpu className="h-4 w-4" /> },
      { id: "storage-health", label: "Storage Health", icon: <HeartPulse className="h-4 w-4" /> },
      { id: "startup-manager", label: "Startup Manager", icon: <Power className="h-4 w-4" /> },
      { id: "installed-apps", label: "Installed Apps", icon: <AppWindow className="h-4 w-4" /> },
      { id: "battery", label: "Battery Health", icon: <BatteryCharging className="h-4 w-4" /> },
      { id: "network", label: "Network Monitor", icon: <Network className="h-4 w-4" /> },
    ],
  },
  {
    group: "Automation & Suite",
    items: [
      { id: "alerts", label: "Storage Alerts", icon: <BellRing className="h-4 w-4" /> },
      { id: "scheduler", label: "Scheduled Scans", icon: <CalendarClock className="h-4 w-4" /> },
      { id: "reports", label: "Reports", icon: <FileBarChart2 className="h-4 w-4" /> },
      { id: "settings", label: "Settings", icon: <Settings className="h-4 w-4" /> },
    ],
  },
];

export const Sidebar: React.FC = () => {
  const activeSection = useAppStore((s) => s.activeSection);
  const navigate = useAppStore((s) => s.navigate);
  const alertEvents = useAppStore((s) => s.alertEvents);
  const unreadCount = alertEvents.filter((e) => !e.acknowledged).length;

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-border-subtle bg-bg-secondary py-3 px-2.5 overflow-y-auto">
      <nav className="space-y-4">
        {NAV_GROUPS.map((g) => (
          <div key={g.group}>
            <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              {g.group}
            </div>
            <div className="space-y-0.5">
              {g.items.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition-all ${
                      active
                        ? "bg-accent text-white shadow-sm"
                        : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === "alerts" && unreadCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active ? "bg-white/20 text-white" : "bg-rose-500/20 text-rose-400"
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
};
