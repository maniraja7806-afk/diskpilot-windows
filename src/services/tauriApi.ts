import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import type {
  AlertEvent,
  AlertRule,
  BatteryDetails,
  CleanupCandidate,
  CleanupExecutionResult,
  CleanupReportRecord,
  CleanupScanResult,
  DiagnosticResult,
  DriveInfo,
  DuplicateScanResult,
  ExplorerEntry,
  FileEntrySummary,
  FilePreviewResult,
  HardwareReport,
  InstalledApp,
  NetworkOverview,
  ProcessEntry,
  SavedScanRecord,
  SavedScanSummary,
  ScanComparisonResult,
  ScanProgressPayload,
  ScheduleHistoryRecord,
  ScheduledScanRecord,
  StartupEntry,
  StorageHealthDrive,
  StorageScanResult,
  SystemSnapshot,
} from "../types";

export const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const windowControls = {
  minimize: async () => {
    if (isTauriRuntime()) await getCurrentWindow().minimize();
  },
  toggleMaximize: async () => {
    if (isTauriRuntime()) await getCurrentWindow().toggleMaximize();
  },
  close: async () => {
    if (isTauriRuntime()) await getCurrentWindow().close();
  },
  isMaximized: async () => {
    if (!isTauriRuntime()) return false;
    return getCurrentWindow().isMaximized();
  },
};

export async function pickFolderDialog(title = "Select Folder"): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const res = await openDialog({ directory: true, multiple: false, title });
  return typeof res === "string" ? res : null;
}

export async function sendWindowsNotification(title: string, body: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const perm = await requestPermission();
      granted = perm === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch {
    // Notification plugin optional on unsupported hosts
  }
}

export const api = {
  getSystemSnapshot: () => invoke<SystemSnapshot>("get_system_snapshot"),
  getDrives: () => invoke<DriveInfo[]>("get_drives"),

  startStorageScan: (rootPath: string, exclusions: string[]) =>
    invoke<StorageScanResult>("start_storage_scan", { rootPath, exclusions }),
  controlStorageScan: (action: "pause" | "resume" | "cancel") =>
    invoke<void>("control_storage_scan", { action }),
  getSavedScans: () => invoke<SavedScanSummary[]>("get_saved_scans"),
  getSavedScanDetail: (id: string) => invoke<SavedScanRecord>("get_saved_scan_detail", { id }),
  removeSavedScan: (id: string) => invoke<void>("remove_saved_scan", { id }),
  compareScans: (baseId: string, targetId: string) =>
    invoke<ScanComparisonResult>("compare_scans", { baseId, targetId }),

  findLargeFiles: (rootPath: string, minSizeBytes: number, exclusions: string[]) =>
    invoke<FileEntrySummary[]>("find_large_files", { rootPath, minSizeBytes, exclusions }),
  cancelLargeScan: () => invoke<void>("cancel_large_scan"),

  findDuplicateFiles: (params: {
    rootPath: string;
    minSizeBytes: number;
    categoryFilter: string | null;
    quickPrefilter: boolean;
    requireSameName: boolean;
    exclusions: string[];
  }) => invoke<DuplicateScanResult>("find_duplicate_files", params),
  controlDuplicateScan: (action: "pause" | "resume" | "cancel") =>
    invoke<void>("control_duplicate_scan", { action }),

  listExplorerDir: (path: string) => invoke<ExplorerEntry[]>("list_explorer_dir", { path }),
  previewFile: (path: string) => invoke<FilePreviewResult>("preview_file", { path }),
  createFolder: (parentPath: string, folderName: string) =>
    invoke<string>("create_folder", { parentPath, folderName }),
  renameFsEntry: (path: string, newName: string) =>
    invoke<string>("rename_fs_entry", { path, newName }),
  copyFsEntries: (paths: string[], destDir: string) =>
    invoke<number>("copy_fs_entries", { paths, destDir }),
  moveFsEntries: (paths: string[], destDir: string) =>
    invoke<number>("move_fs_entries", { paths, destDir }),
  deleteFsEntries: (paths: string[], permanent: boolean) =>
    invoke<number>("delete_fs_entries", { paths, permanent }),
  openFileNative: (path: string) => invoke<void>("open_file_native", { path }),
  openInExplorer: (path: string) => invoke<void>("open_in_explorer", { path }),

  scanCleanup: () => invoke<CleanupScanResult>("scan_cleanup"),
  runCleanup: (items: CleanupCandidate[], dryRun: boolean, useRecycleBin: boolean) =>
    invoke<CleanupExecutionResult>("run_cleanup", { items, dryRun, useRecycleBin }),
  getCleanupReports: () => invoke<CleanupReportRecord[]>("get_cleanup_reports"),

  getProcesses: () => invoke<ProcessEntry[]>("get_processes"),
  killProcess: (pid: number) => invoke<void>("kill_process", { pid }),

  getStartupItems: () => invoke<StartupEntry[]>("get_startup_items"),
  setStartupItemEnabled: (entry: StartupEntry, enable: boolean) =>
    invoke<void>("set_startup_item_enabled", { entry, enable }),

  getInstalledApps: () => invoke<InstalledApp[]>("get_installed_apps"),
  uninstallApp: (uninstallString: string) => invoke<void>("uninstall_app", { uninstallString }),
  launchInstalledApp: (installLocation: string) =>
    invoke<void>("launch_installed_app", { installLocation }),

  getHardwareInfo: () => invoke<HardwareReport>("get_hardware_info"),
  getStorageHealth: () => invoke<StorageHealthDrive[]>("get_storage_health"),
  getBatteryHealth: () => invoke<BatteryDetails>("get_battery_health"),
  createBatteryReport: (outputDir: string | null) =>
    invoke<string>("create_battery_report", { outputDir }),

  getNetworkInfo: () => invoke<NetworkOverview>("get_network_info"),
  requestPublicIp: () => invoke<string>("request_public_ip"),
  runNetworkDiagnostic: (tool: "ping" | "dns" | "traceroute", host: string) =>
    invoke<DiagnosticResult>("run_network_diagnostic", { tool, host }),

  getAlertRules: () => invoke<AlertRule[]>("get_alert_rules"),
  saveAlertRule: (rule: AlertRule) => invoke<void>("save_alert_rule", { rule }),
  getAlertEvents: () => invoke<AlertEvent[]>("get_alert_events"),
  clearAlertNotifications: () => invoke<void>("clear_alert_notifications"),
  evaluateSystemAlerts: () => invoke<AlertEvent[]>("evaluate_system_alerts"),

  getScheduledScans: () => invoke<ScheduledScanRecord[]>("get_scheduled_scans"),
  saveScheduledScan: (schedule: ScheduledScanRecord) =>
    invoke<ScheduledScanRecord>("save_scheduled_scan", { schedule }),
  removeScheduledScan: (id: string) => invoke<void>("remove_scheduled_scan", { id }),
  runScheduledScanNow: (schedule: ScheduledScanRecord) =>
    invoke<string>("run_scheduled_scan_now", { schedule }),
  getScheduleHistory: () => invoke<ScheduleHistoryRecord[]>("get_schedule_history"),
  tickScheduler: () => invoke<string[]>("tick_scheduler"),

  saveAppSettings: (settingsJson: string) => invoke<void>("save_app_settings", { settingsJson }),
  loadAppSettings: () => invoke<string | null>("load_app_settings"),
  getDefaultReportsDir: () => invoke<string>("get_default_reports_dir"),
  saveExportFile: (directory: string, filename: string, bytes: number[]) =>
    invoke<string>("save_export_file", { directory, filename, bytes }),

  listenScanProgress: async (cb: (payload: ScanProgressPayload) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return () => {};
    return listen<ScanProgressPayload>("storage-scan-progress", (e) => cb(e.payload));
  },
  listenLargeScanProgress: async (cb: (payload: ScanProgressPayload) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return () => {};
    return listen<ScanProgressPayload>("large-scan-progress", (e) => cb(e.payload));
  },
  listenDupScanProgress: async (cb: (payload: ScanProgressPayload) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) return () => {};
    return listen<ScanProgressPayload>("duplicate-scan-progress", (e) => cb(e.payload));
  },
};
