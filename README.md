# DiskPilot — Professional Windows PC Management Suite

**DiskPilot** is a native Windows 10 and Windows 11 desktop application built with **Tauri 2**, **Rust**, **React**, **TypeScript**, and **SQLite** to help users analyze storage, discover large and duplicate files, manage files safely, monitor real-time hardware telemetry, inspect SMART drive health, manage startup applications and installed software, and generate exportable reports.

All system monitoring, drive detection, filesystem scanning, and Windows integration modules operate on real Windows APIs, WMI namespaces, Registry hives, and actual files — unavailable hardware metrics are explicitly labeled **Unavailable** rather than fabricated.

---

## Key Features

- **System Overview Dashboard**: Live computer name, Windows edition/version/build, CPU model & usage, RAM usage/total/available, GPU adapter & utilization (where supported), storage volumes, disk utilization, network upload/download speeds, battery status, system uptime, and selectable `1m` / `5m` / `15m` / `1h` history charts.
- **Advanced Storage Analyzer**: Drive detection (`GetLogicalDrives`, `GetVolumeInformationW`, `GetDiskFreeSpaceExW`), non-blocking asynchronous drive/folder scanning with Pause/Resume/Cancel, incremental progress events, interactive **Treemap**, **Sunburst**, and **Donut** visualizations with click-to-drill-down, file extension categorization, inaccessible path disclosure, SQLite persistence, and historical scan comparison.
- **Large File Finder**: Presets (`>100 MB`, `>500 MB`, `>1 GB`, `>5 GB`) and custom MB filters, sorting by size or modified date, extension/directory/filename filters, multi-select actions (Open, Open Containing Folder, Copy Path, Move, Recycle Bin after confirmation, Export CSV).
- **Duplicate File Finder**: Exact file size grouping + optional 64 KB head/tail prefilter + streaming full **SHA-256** verification (fixed 64 KB buffer; never loads entire files into RAM). Never assumes identical filenames are duplicates. Includes image & text/metadata preview, Keep-Oldest/Keep-Newest/Keep-This helpers, confirmation modal displaying all copies & paths, and Recycle Bin deletion.
- **Interactive File Explorer**: Browse drives and folders with Back/Forward history, breadcrumbs, search & sorting, Details/List/Grid views, resizable split-pane preview for images/text/metadata, Rename, Copy, Move, Create Folder, Recycle Bin deletion, and Open in Windows Explorer.
- **Safe Windows Cleanup Center**: Scans User Temp, Windows Temp, Browser Caches (Edge/Chrome/Brave/Firefox), Thumbnail Cache, Recycle Bin (`SHQueryRecycleBinW`/`SHEmptyRecycleBinW`), Old Logs (>7 days), Crash Dumps, and Windows Update Download Cache. Excludes protected Windows directories, installed programs, personal files, and locked/in-use files. Includes Dry-Run preview and SQLite cleanup reports.
- **Real-Time System Monitor & Process Manager**: Per-core CPU chart, RAM & system cache stats (`GetPerformanceInfo`), top memory processes, GPU engine/VRAM counters, Disk I/O throughput, Network counters, and protected-process enforcement (blocks termination of critical Windows processes).
- **Hardware Information & Storage Health (SMART)**: Motherboard, BIOS, CPU, SMBIOS RAM modules, GPUs, monitors (resolution + refresh rate via Win32 GDI), audio devices, PnP peripherals, and Windows Storage Reliability / SMART failure prediction warnings.
- **Startup & Installed Applications Managers**: Read/toggle Windows `StartupApproved` Registry Run keys & Startup Folders without silent removal; search/sort installed applications from `Uninstall` hives and launch official Windows uninstallers.
- **Battery Health & Network Monitor**: Real Windows power status (`GetSystemPowerStatus`), ACPI static/full capacity & cycle counts where supported, native `powercfg /batteryreport` export, adapter IPs/DNS/Gateway/Wi-Fi details, explicit on-demand Public IP lookup, and sanitized Ping/DNS/Traceroute diagnostics.
- **Alerts, Scheduled Scans & Reports**: Configurable low-disk/high-RAM/high-CPU/low-battery/SMART alerts with Windows notifications, Daily/Weekly/Monthly schedules (with optional `schtasks.exe` Windows Task Scheduler registration), and **PDF**, **CSV**, **JSON**, and **HTML** report generation.

---

## Architecture Diagram

```mermaid
flowchart LR
    UI["React + TypeScript + Tailwind + Zustand"] -->|Tauri IPC invoke & events| CMD["src-tauri/src/commands"]
    CMD --> SYS["system (sysinfo + Win32 + WMI PDH)"]
    CMD --> STO["storage (Async Scanner, SHA-256 Duplicates, Large Files, Explorer)"]
    CMD --> CLN["cleanup (Safe Temp/Cache/Recycle Bin)"]
    CMD --> PRC["processes (Process Monitor + Critical Protection)"]
    CMD --> HRD["hardware (StartupApproved, Uninstall Registry, SMBIOS, SMART)"]
    CMD --> BAT["battery (GetSystemPowerStatus + ACPI WMI + powercfg)"]
    CMD --> NET["network (WMI Adapters, netsh Wi-Fi, Ping/DNS/Traceroute)"]
    CMD --> SCH["scheduler (SQLite Schedules + schtasks.exe + Alerts)"]
    CMD --> DB["database (SQLite via rusqlite bundled)"]
```

---

## Technology Stack

- **Desktop Shell**: Tauri 2 (Rust + WebView2)
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Zustand, Recharts, jsPDF + jspdf-autotable, Lucide Icons
- **Windows Integration**: `windows` crate (Win32 APIs), `wmi` crate (CIM/WMI/Storage/ACPI), `winreg` (Registry), `sysinfo`, `trash` (`IFileOperation` Recycle Bin), `sha2`
- **Database**: SQLite (`rusqlite` with `bundled` feature)
- **Testing**: Vitest, React Testing Library, Rust `cargo test`

---

## Storage Scanner & Hardware Monitoring Details

### How the Storage Scanner & Duplicate Engine Work
- **Non-Blocking Traversal**: Directory scans run on background blocking threads (`tokio::task::spawn_blocking`) and emit throttled `storage-scan-progress` events every ~150 ms. Pause, Resume, and Cancel are coordinated atomically via `ScanControl` (`AtomicBool` + `Condvar`).
- **Safe Reparse Point Handling**: Windows NTFS junctions and symbolic links (`FILE_ATTRIBUTE_REPARSE_POINT`) are skipped during traversal to avoid infinite directory loops and double-counting.
- **Inaccessible Folder Transparency**: Folders blocked by Windows ACL permissions are recorded in `inaccessible_count` and sampled in the UI rather than silently ignored.
- **Streaming SHA-256 Deduplication**: Candidate files are first grouped by exact byte size, optionally filtered via a fast 64 KB head+tail partial hash, and verified with a full streaming 64 KB-buffered SHA-256 pass so large media/archive files never exhaust RAM.

### How Hardware Monitoring Works
- **Live Metrics**: CPU/RAM/network rates update via `sysinfo` and Win32 `GetPerformanceInfo`; GPU utilization and PhysicalDisk throughput counters are queried on dedicated WMI COM threads (`Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine`, `Win32_PerfFormattedData_PerfDisk_PhysicalDisk`).
- **Honest Unavailability**: If a host lacks an ACPI thermal zone (`MSAcpi_ThermalZoneTemperature`), battery (`GetSystemPowerStatus`), GPU PDH counter, or SMART reliability counter (`MSFT_StorageReliabilityCounter`), DiskPilot surfaces `Unavailable` instead of inventing values or displaying misleading zeros.

---

## Windows Development Setup

### Prerequisites
- Windows 10 (1809+) or Windows 11 (x64)
- [Rust & Cargo](https://rustup.rs/) (`stable-x86_64-pc-windows-msvc`)
- [Node.js](https://nodejs.org/) 20+ and npm
- Microsoft Visual Studio C++ Build Tools (MSVC + Windows 10/11 SDK)
- Microsoft Edge WebView2 Runtime (preinstalled on Windows 11)

### Install, Run & Build Installer

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run in development mode (launches Vite + Tauri desktop window)
npm run tauri dev

# 3. Typecheck and build production frontend
npm run build

# 4. Run frontend unit tests (Vitest + React Testing Library)
npm test

# 5. Check / run Rust unit tests
cd src-tauri
cargo check --tests
cargo test --lib

# 6. Build Windows executable & installers (.exe NSIS and .msi)
cd ..
npm run tauri build
```

You can also run the full automated build pipeline with:

```powershell
.\scripts\build.ps1
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + R` / `F5` | Refresh current view |
| `Ctrl + F` | Focus search bar |
| `Ctrl + S` / `Ctrl + E` | Open / Export Reports |
| `Ctrl + Shift + S` | Open Storage Analyzer |
| `Alt + Left` / `Alt + Right` | Navigate Back / Forward |
| `Delete` | Contextual Recycle Bin confirmation (outside inputs) |

---

## Security Model & Privacy Policy

- **100% Local Processing**: DiskPilot never uploads files, scan trees, process lists, or system identifiers to external servers.
- **Explicit Network Actions**: Public IP lookup runs only when explicitly clicked by the user (and can be disabled in Settings).
- **Non-Destructive Defaults**: File deletions default to the Windows Recycle Bin (`trash`), never delete files automatically, and always show an explicit confirmation modal.
- **Protected Paths & Processes**: `src-tauri/src/security/mod.rs` blocks destructive operations on `C:\Windows\System32`, `C:\Program Files`, drive roots, and critical Windows processes (`csrss.exe`, `lsass.exe`, `svchost.exe`, `dwm.exe`, etc.).
- **Sanitized Diagnostics**: Network diagnostic targets (`ping`, `nslookup`, `tracert`) are strictly character-validated to prevent command injection.

---

## Project Folder Structure

```text
DiskPilot/
├── assets/                     # Original DiskPilot 1024x1024 PNG icon
├── docs/                       # Architecture overview
├── public/                     # Static runtime icon assets
├── scripts/                    # PowerShell build script (build.ps1)
├── src/                        # React + TypeScript frontend
│   ├── components/             # TopBar, Sidebar, ConfirmDialog, MetricCard, TreemapChart, SunburstChart, ResizableSplitPane
│   ├── features/               # 18 feature views (overview, storage-analyzer, large-files, duplicate-finder, file-explorer, cleanup, system-monitor, process-manager, hardware, storage-health, startup-manager, installed-apps, battery, network, alerts, scheduler, reports, settings)
│   ├── hooks/                  # Keyboard shortcuts hook
│   ├── services/               # Typed Tauri IPC bridge
│   ├── stores/                 # Zustand store & telemetry history
│   ├── types/                  # Shared TypeScript interfaces
│   └── utils/                  # Byte/time formatters & PDF/CSV/HTML exporters
├── src-tauri/                  # Rust + Tauri 2 native Windows backend
│   ├── capabilities/           # Tauri v2 window/dialog/notification permissions
│   ├── icons/                  # Generated .ico, .png, .icns app icons
│   ├── migrations/             # SQLite schema (001_init.sql)
│   └── src/                    # battery, cleanup, commands, database, hardware, network, processes, scheduler, security, storage, system
├── tests/                      # Vitest + React Testing Library test suite
├── DEVELOPMENT_STATUS.md       # Phase progress & verification notes
├── LICENSE                     # MIT License
└── README.md                   # Project documentation
```

---

## Known Limitations & Roadmap

### Known Limitations
- **Hardware Sensor Availability**: CPU package temperature, GPU utilization on some virtualized/older drivers, desktop battery stats, and SMART reliability counters on USB bridges or restricted controllers may not be exposed by Windows without vendor/admin drivers and are shown as `Unavailable`.
- **Windows Smart App Control**: On Windows 11 machines with Smart App Control enforced (`VerifiedAndReputablePolicyState = 1`), executing newly compiled unsigned `.exe` binaries (including Rust build scripts/test binaries and unsigned installers) may be blocked by Windows Application Control (`os error 4551`) unless signed or built in an environment that allows unsigned developer binaries.

### Roadmap
- Authenticode code-signing pipeline for MSI/NSIS releases
- Optional elevated helper service for restricted SMART / `Windows\Minidump` diagnostics
- Multi-drive parallel storage scan aggregation

---

## Contributing

1. Fork the repository and create a feature branch.
2. Keep native Windows logic inside `src-tauri/src/` and UI logic inside `src/features/`.
3. Run `npm run build`, `npm test`, and `cargo check --tests` before opening a pull request.

## License

Released under the [MIT License](LICENSE).
