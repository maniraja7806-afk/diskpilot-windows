export type NavSectionId =
  | "overview"
  | "storage-analyzer"
  | "large-files"
  | "duplicate-finder"
  | "file-explorer"
  | "cleanup"
  | "system-monitor"
  | "process-manager"
  | "hardware"
  | "storage-health"
  | "startup-manager"
  | "installed-apps"
  | "battery"
  | "network"
  | "alerts"
  | "scheduler"
  | "reports"
  | "settings";

export type TimeRangeKey = "1m" | "5m" | "15m" | "1h";

export interface GpuSnapshot {
  name: string;
  adapterRamBytes: number | null;
  dedicatedUsedBytes: number | null;
  sharedUsedBytes: number | null;
  utilizationPct: number | null;
  videoEnginePct: number | null;
  temperatureC: number | null;
  driverVersion: string | null;
}

export interface DriveSnapshot {
  mountPoint: string;
  name: string;
  fileSystem: string;
  driveType: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  utilizationPct: number;
}

export interface NetworkThroughput {
  downloadBps: number;
  uploadBps: number;
  totalReceivedBytes: number;
  totalTransmittedBytes: number;
}

export interface BatterySummary {
  present: boolean;
  chargePct: number | null;
  powerSource: string;
  chargingState: string;
  remainingSeconds: number | null;
}

export interface SystemSnapshot {
  timestampMs: number;
  computerName: string;
  windowsVersion: string;
  windowsBuild: string;
  cpuModel: string;
  physicalCores: number | null;
  logicalCores: number;
  cpuUsagePct: number;
  perCoreUsage: number[];
  cpuFrequencyMhz: number | null;
  cpuTemperatureC: number | null;
  totalRamBytes: number;
  usedRamBytes: number;
  availableRamBytes: number;
  cachedRamBytes: number | null;
  ramUsagePct: number;
  gpus: GpuSnapshot[];
  drives: DriveSnapshot[];
  diskReadBps: number | null;
  diskWriteBps: number | null;
  diskActivePct: number | null;
  network: NetworkThroughput;
  battery: BatterySummary;
  uptimeSeconds: number;
}

export interface TelemetryPoint {
  timestampMs: number;
  label: string;
  cpuPct: number;
  ramPct: number;
  diskMBs: number | null;
  netDownKBps: number;
  netUpKBps: number;
  gpuPct: number | null;
}

export interface DriveInfo {
  letter: string;
  path: string;
  label: string;
  fileSystem: string;
  driveType: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  utilizationPct: number;
}

export interface FolderNode {
  name: string;
  path: string;
  size: number;
  fileCount: number;
  folderCount: number;
  isDir: boolean;
  children: FolderNode[];
}

export interface ExtensionStat {
  extension: string;
  category: string;
  totalSize: number;
  fileCount: number;
}

export interface FileEntrySummary {
  name: string;
  path: string;
  parentDir: string;
  extension: string;
  size: number;
  modifiedMs: number | null;
  accessedMs: number | null;
}

export interface StorageScanResult {
  scanId: string;
  rootPath: string;
  totalSize: number;
  fileCount: number;
  folderCount: number;
  inaccessibleCount: number;
  inaccessiblePaths: string[];
  durationMs: number;
  status: string;
  createdAt: string;
  rootNode: FolderNode;
  topFolders: FileEntrySummary[];
  topFiles: FileEntrySummary[];
  extensions: ExtensionStat[];
}

export interface SavedScanSummary {
  id: string;
  rootPath: string;
  totalSize: number;
  fileCount: number;
  folderCount: number;
  inaccessibleCount: number;
  durationMs: number;
  status: string;
  createdAt: string;
}

export interface SavedScanRecord {
  summary: SavedScanSummary;
  treeJson: string;
  extensionsJson: string;
  topFilesJson: string;
}

export interface CategoryDelta {
  category: string;
  baseBytes: number;
  targetBytes: number;
  deltaBytes: number;
}

export interface ScanComparisonResult {
  baseScan: SavedScanSummary;
  targetScan: SavedScanSummary;
  sizeDeltaBytes: number;
  fileCountDelta: number;
  folderCountDelta: number;
  categoryDeltas: CategoryDelta[];
}

export interface ScanProgressPayload {
  kind: string;
  currentPath: string;
  scannedBytes: number;
  fileCount: number;
  folderCount: number;
  inaccessibleCount: number;
  paused: boolean;
}

export interface DuplicateFileEntry {
  name: string;
  path: string;
  parentDir: string;
  extension: string;
  size: number;
  modifiedMs: number | null;
}

export interface DuplicateGroup {
  id: string;
  hash: string;
  fileSize: number;
  reclaimableBytes: number;
  category: string;
  matchReason: string;
  files: DuplicateFileEntry[];
}

export interface DuplicateScanResult {
  rootPath: string;
  scannedFiles: number;
  candidateFiles: number;
  hashedFiles: number;
  totalReclaimableBytes: number;
  inaccessibleCount: number;
  durationMs: number;
  status: string;
  groups: DuplicateGroup[];
}

export interface ExplorerEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  extension: string;
  category: string;
  modifiedMs: number | null;
  createdMs: number | null;
  isReadonly: boolean;
  isHidden: boolean;
}

export interface FilePreviewResult {
  path: string;
  name: string;
  extension: string;
  category: string;
  size: number;
  modifiedMs: number | null;
  createdMs: number | null;
  previewType: "image" | "text" | "metadata";
  textContent: string | null;
  imageDataUri: string | null;
  truncated: boolean;
}

export interface CleanupCandidate {
  id: string;
  categoryId: string;
  name: string;
  path: string;
  sizeBytes: number;
  modifiedMs: number | null;
  isRecycleBinVirtual: boolean;
}

export interface CleanupCategory {
  id: string;
  name: string;
  description: string;
  safetyNote: string;
  totalBytes: number;
  fileCount: number;
  accessible: boolean;
  items: CleanupCandidate[];
}

export interface CleanupScanResult {
  scannedAt: string;
  totalRecoverableBytes: number;
  totalFiles: number;
  lockedSkippedCount: number;
  categories: CleanupCategory[];
}

export interface CleanupExecutionResult {
  reportId: string;
  dryRun: boolean;
  filesProcessed: number;
  recoveredBytes: number;
  failedCount: number;
  errors: string[];
  createdAt: string;
}

export interface CleanupReportRecord {
  id: string;
  createdAt: string;
  dryRun: boolean;
  filesCount: number;
  recoveredBytes: number;
  failedCount: number;
  categoriesJson: string;
  detailsJson: string;
}

export interface ProcessEntry {
  pid: number;
  parentPid: number | null;
  name: string;
  cpuPct: number;
  memoryBytes: number;
  virtualMemoryBytes: number;
  diskReadBytes: number;
  diskWriteBytes: number;
  exePath: string | null;
  userName: string | null;
  startTimeUnix: number | null;
  status: string;
  isCritical: boolean;
}

export interface StartupEntry {
  id: string;
  name: string;
  command: string;
  exePath: string | null;
  publisher: string | null;
  source: string;
  registryHive: string | null;
  registrySubkey: string | null;
  approvedSubkey: string | null;
  enabled: boolean;
  canToggle: boolean;
}

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string;
  version: string;
  installDate: string | null;
  installLocation: string | null;
  estimatedSizeBytes: number | null;
  uninstallString: string | null;
  sourceHive: string;
}

export interface RamModuleInfo {
  bankLabel: string;
  manufacturer: string;
  partNumber: string;
  capacityBytes: number;
  speedMhz: number | null;
  formFactor: string;
}

export interface DisplayInfo {
  deviceName: string;
  description: string;
  width: number;
  height: number;
  refreshHz: number;
  primary: boolean;
}

export interface StorageDeviceHardware {
  model: string;
  interfaceType: string;
  mediaType: string;
  serialNumber: string | null;
  sizeBytes: number | null;
  firmwareRevision: string | null;
}

export interface HardwareReport {
  motherboardManufacturer: string;
  motherboardModel: string;
  biosVendor: string;
  biosVersion: string;
  biosReleaseDate: string | null;
  cpuName: string;
  cpuSocket: string | null;
  cpuCores: number | null;
  cpuThreads: number | null;
  cpuMaxClockMhz: number | null;
  ramModules: RamModuleInfo[];
  gpus: string[];
  storageModels: StorageDeviceHardware[];
  displays: DisplayInfo[];
  networkAdapters: string[];
  audioDevices: string[];
  peripherals: string[];
}

export interface SmartAttribute {
  name: string;
  value: string;
  status: string;
}

export interface StorageHealthDrive {
  deviceId: string;
  model: string;
  serialNumber: string | null;
  firmware: string | null;
  interfaceType: string;
  mediaType: string;
  sizeBytes: number | null;
  healthStatus: string;
  predictFailure: boolean | null;
  temperatureC: number | null;
  powerOnHours: number | null;
  wearPct: number | null;
  readErrorsUncorrected: number | null;
  writeErrorsUncorrected: number | null;
  smartAccessible: boolean;
  warningMessage: string | null;
  attributes: SmartAttribute[];
}

export interface BatteryDetails {
  present: boolean;
  deviceName: string | null;
  chemistry: string | null;
  chargePct: number | null;
  powerSource: string;
  chargingState: string;
  remainingSeconds: number | null;
  designCapacityMwh: number | null;
  fullChargedCapacityMwh: number | null;
  estimatedHealthPct: number | null;
  cycleCount: number | null;
  voltageMv: number | null;
  statusMessage: string;
}

export interface NetworkAdapterInfo {
  description: string;
  macAddress: string | null;
  ipv4Addresses: string[];
  ipv6Addresses: string[];
  defaultGateways: string[];
  dnsServers: string[];
  dhcpEnabled: boolean;
  interfaceIndex: number | null;
}

export interface WifiDetails {
  connected: boolean;
  ssid: string | null;
  signalPct: string | null;
  radioType: string | null;
  channel: string | null;
  receiveRateMbps: string | null;
  transmitRateMbps: string | null;
}

export interface NetworkOverview {
  adapters: NetworkAdapterInfo[];
  wifi: WifiDetails | null;
  downloadBps: number;
  uploadBps: number;
  totalReceivedBytes: number;
  totalTransmittedBytes: number;
  connectionStatus: string;
}

export interface DiagnosticResult {
  tool: string;
  host: string;
  success: boolean;
  output: string;
  packetLossPct: number | null;
  avgLatencyMs: number | null;
}

export interface AlertRule {
  id: string;
  ruleType: string;
  target: string;
  threshold: number;
  enabled: boolean;
  lastTriggeredAt: string | null;
}

export interface AlertEvent {
  id: string;
  ruleId: string;
  severity: string;
  title: string;
  message: string;
  createdAt: string;
  acknowledged: boolean;
}

export interface ScheduledScanRecord {
  id: string;
  name: string;
  taskType: string;
  targetPath: string;
  frequency: string;
  timeOfDay: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: string | null;
  windowsTaskRegistered: boolean;
  createdAt: string;
}

export interface ScheduleHistoryRecord {
  id: string;
  scheduleId: string;
  ranAt: string;
  status: string;
  summary: string;
}

export interface AppSettings {
  theme: "dark" | "light" | "system";
  refreshRateMs: number;
  notificationsEnabled: boolean;
  defaultScanLocations: string[];
  scanExclusions: string[];
  useRecycleBinOnCleanup: boolean;
  reportExportDir: string;
  launchOnStartup: boolean;
  allowPublicIpLookupOnRequest: boolean;
  keepTelemetryHistoryMinutes: number;
}
