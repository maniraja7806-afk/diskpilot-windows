import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { AlertsPage } from "./features/alerts/AlertsPage";
import { BatteryHealthPage } from "./features/battery/BatteryHealthPage";
import { CleanupCenterPage } from "./features/cleanup/CleanupCenterPage";
import { DuplicateFinderPage } from "./features/duplicate-finder/DuplicateFinderPage";
import { FileExplorerPage } from "./features/file-explorer/FileExplorerPage";
import { HardwareInfoPage } from "./features/hardware/HardwareInfoPage";
import { InstalledAppsPage } from "./features/installed-apps/InstalledAppsPage";
import { LargeFilesPage } from "./features/large-files/LargeFilesPage";
import { NetworkMonitorPage } from "./features/network/NetworkMonitorPage";
import { OverviewPage } from "./features/overview/OverviewPage";
import { ProcessManagerPage } from "./features/process-manager/ProcessManagerPage";
import { ReportsPage } from "./features/reports/ReportsPage";
import { SchedulerPage } from "./features/scheduler/SchedulerPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { StartupManagerPage } from "./features/startup-manager/StartupManagerPage";
import { StorageAnalyzerPage } from "./features/storage-analyzer/StorageAnalyzerPage";
import { StorageHealthPage } from "./features/storage-health/StorageHealthPage";
import { SystemMonitorPage } from "./features/system-monitor/SystemMonitorPage";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { api } from "./services/tauriApi";
import { useAppStore } from "./stores/useAppStore";

export const App: React.FC = () => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const activeSection = useAppStore((s) => s.activeSection);
  const refreshRateMs = useAppStore((s) => s.settings.refreshRateMs);
  const loadSettings = useAppStore((s) => s.loadSettings);
  const pollTelemetry = useAppStore((s) => s.pollTelemetry);
  const refreshDrives = useAppStore((s) => s.refreshDrives);
  const refreshAlerts = useAppStore((s) => s.refreshAlerts);

  useKeyboardShortcuts(searchInputRef);

  useEffect(() => {
    void loadSettings();
    void pollTelemetry();
    void refreshDrives();
    void refreshAlerts();
  }, [loadSettings, pollTelemetry, refreshDrives, refreshAlerts]);

  useEffect(() => {
    const id = setInterval(() => {
      void pollTelemetry();
    }, Math.max(1000, refreshRateMs));
    return () => clearInterval(id);
  }, [pollTelemetry, refreshRateMs]);

  useEffect(() => {
    const alertInterval = setInterval(() => {
      void refreshAlerts();
      void api.tickScheduler().catch(() => {});
    }, 30_000);
    return () => clearInterval(alertInterval);
  }, [refreshAlerts]);

  const renderSection = () => {
    switch (activeSection) {
      case "overview":
        return <OverviewPage />;
      case "storage-analyzer":
        return <StorageAnalyzerPage />;
      case "large-files":
        return <LargeFilesPage />;
      case "duplicate-finder":
        return <DuplicateFinderPage />;
      case "file-explorer":
        return <FileExplorerPage />;
      case "cleanup":
        return <CleanupCenterPage />;
      case "system-monitor":
        return <SystemMonitorPage />;
      case "process-manager":
        return <ProcessManagerPage />;
      case "hardware":
        return <HardwareInfoPage />;
      case "storage-health":
        return <StorageHealthPage />;
      case "startup-manager":
        return <StartupManagerPage />;
      case "installed-apps":
        return <InstalledAppsPage />;
      case "battery":
        return <BatteryHealthPage />;
      case "network":
        return <NetworkMonitorPage />;
      case "alerts":
        return <AlertsPage />;
      case "scheduler":
        return <SchedulerPage />;
      case "reports":
        return <ReportsPage />;
      case "settings":
        return <SettingsPage />;
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg-primary text-text-primary">
      <TopBar searchInputRef={searchInputRef} />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main className="flex-1 min-w-0 overflow-y-auto p-5">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
              className="h-full"
            >
              {renderSection()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};

export default App;
