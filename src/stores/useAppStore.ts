import { create } from "zustand";
import { api, sendWindowsNotification } from "../services/tauriApi";
import type {
  AlertEvent,
  AppSettings,
  DriveInfo,
  DuplicateScanResult,
  FileEntrySummary,
  NavSectionId,
  StorageScanResult,
  SystemSnapshot,
  TelemetryPoint,
  TimeRangeKey,
} from "../types";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  refreshRateMs: 1500,
  notificationsEnabled: true,
  defaultScanLocations: ["C:\\"],
  scanExclusions: ["C:\\Windows\\WinSxS", "C:\\$Recycle.Bin", "C:\\System Volume Information"],
  useRecycleBinOnCleanup: true,
  reportExportDir: "",
  launchOnStartup: false,
  allowPublicIpLookupOnRequest: true,
  keepTelemetryHistoryMinutes: 60,
};

interface AppStoreState {
  activeSection: NavSectionId;
  navHistory: NavSectionId[];
  navIndex: number;
  globalSearch: string;
  refreshCounter: number;

  snapshot: SystemSnapshot | null;
  telemetryHistory: TelemetryPoint[];
  timeRange: TimeRangeKey;
  drives: DriveInfo[];
  alertEvents: AlertEvent[];
  settings: AppSettings;

  // Cross-feature cached data for Reports & quick navigation
  storageScanResult: StorageScanResult | null;
  largeFiles: FileEntrySummary[];
  duplicateResult: DuplicateScanResult | null;
  explorerPath: string;

  // Actions
  navigate: (section: NavSectionId) => void;
  navigateBack: () => void;
  navigateForward: () => void;
  openExplorerAt: (path: string) => void;
  setGlobalSearch: (q: string) => void;
  triggerRefresh: () => void;
  setTimeRange: (range: TimeRangeKey) => void;
  pollTelemetry: () => Promise<void>;
  refreshDrives: () => Promise<void>;
  refreshAlerts: () => Promise<void>;
  acknowledgeAlerts: () => Promise<void>;
  loadSettings: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  setStorageScanResult: (res: StorageScanResult | null) => void;
  setLargeFiles: (files: FileEntrySummary[]) => void;
  setDuplicateResult: (res: DuplicateScanResult | null) => void;
  setExplorerPath: (path: string) => void;
}

export function applyThemeToDom(theme: AppSettings["theme"]) {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const useDark = theme === "dark" || (theme === "system" && prefersDark);
  if (useDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  activeSection: "overview",
  navHistory: ["overview"],
  navIndex: 0,
  globalSearch: "",
  refreshCounter: 0,

  snapshot: null,
  telemetryHistory: [],
  timeRange: "5m",
  drives: [],
  alertEvents: [],
  settings: DEFAULT_SETTINGS,

  storageScanResult: null,
  largeFiles: [],
  duplicateResult: null,
  explorerPath: "C:\\",

  navigate: (section) => {
    const { navHistory, navIndex, activeSection } = get();
    if (section === activeSection) return;
    const sliced = navHistory.slice(0, navIndex + 1);
    sliced.push(section);
    set({
      activeSection: section,
      navHistory: sliced,
      navIndex: sliced.length - 1,
    });
  },

  navigateBack: () => {
    const { navHistory, navIndex } = get();
    if (navIndex > 0) {
      const nextIdx = navIndex - 1;
      set({ activeSection: navHistory[nextIdx], navIndex: nextIdx });
    }
  },

  navigateForward: () => {
    const { navHistory, navIndex } = get();
    if (navIndex < navHistory.length - 1) {
      const nextIdx = navIndex + 1;
      set({ activeSection: navHistory[nextIdx], navIndex: nextIdx });
    }
  },

  openExplorerAt: (path) => {
    set({ explorerPath: path });
    get().navigate("file-explorer");
  },

  setGlobalSearch: (q) => set({ globalSearch: q }),
  triggerRefresh: () => set((s) => ({ refreshCounter: s.refreshCounter + 1 })),
  setTimeRange: (range) => set({ timeRange: range }),

  pollTelemetry: async () => {
    try {
      const snap = await api.getSystemSnapshot();
      const now = new Date(snap.timestampMs);
      const label = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      const diskMBs =
        snap.diskReadBps !== null && snap.diskWriteBps !== null
          ? Number(((snap.diskReadBps + snap.diskWriteBps) / (1024 * 1024)).toFixed(2))
          : null;
      const point: TelemetryPoint = {
        timestampMs: snap.timestampMs,
        label,
        cpuPct: snap.cpuUsagePct,
        ramPct: snap.ramUsagePct,
        diskMBs,
        netDownKBps: Number((snap.network.downloadBps / 1024).toFixed(1)),
        netUpKBps: Number((snap.network.uploadBps / 1024).toFixed(1)),
        gpuPct: snap.gpus[0]?.utilizationPct ?? null,
      };

      const maxAgeMs = get().settings.keepTelemetryHistoryMinutes * 60 * 1000;
      const cutoff = snap.timestampMs - maxAgeMs;
      const nextHistory = [...get().telemetryHistory.filter((p) => p.timestampMs >= cutoff), point];

      set({ snapshot: snap, telemetryHistory: nextHistory });
    } catch {
      // Ignore transient poll errors outside Tauri runtime (e.g. unit tests)
    }
  },

  refreshDrives: async () => {
    try {
      const drives = await api.getDrives();
      set({ drives });
    } catch {
      // ignore
    }
  },

  refreshAlerts: async () => {
    try {
      const newTriggered = await api.evaluateSystemAlerts();
      if (newTriggered.length > 0 && get().settings.notificationsEnabled) {
        for (const ev of newTriggered) {
          await sendWindowsNotification(`DiskPilot Alert: ${ev.title}`, ev.message);
        }
      }
      const events = await api.getAlertEvents();
      set({ alertEvents: events });
    } catch {
      // ignore
    }
  },

  acknowledgeAlerts: async () => {
    try {
      await api.clearAlertNotifications();
      const events = await api.getAlertEvents();
      set({ alertEvents: events });
    } catch {
      // ignore
    }
  },

  loadSettings: async () => {
    try {
      const raw = await api.loadAppSettings();
      let merged = { ...DEFAULT_SETTINGS };
      if (raw) {
        merged = { ...merged, ...JSON.parse(raw) };
      }
      if (!merged.reportExportDir) {
        merged.reportExportDir = await api.getDefaultReportsDir();
      }
      applyThemeToDom(merged.theme);
      set({ settings: merged });
    } catch {
      applyThemeToDom(DEFAULT_SETTINGS.theme);
    }
  },

  updateSettings: async (partial) => {
    const next = { ...get().settings, ...partial };
    applyThemeToDom(next.theme);
    set({ settings: next });
    try {
      await api.saveAppSettings(JSON.stringify(next));
    } catch {
      // ignore
    }
  },

  setStorageScanResult: (res) => set({ storageScanResult: res }),
  setLargeFiles: (files) => set({ largeFiles: files }),
  setDuplicateResult: (res) => set({ duplicateResult: res }),
  setExplorerPath: (path) => set({ explorerPath: path }),
}));
