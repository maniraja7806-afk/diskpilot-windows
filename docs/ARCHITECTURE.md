# DiskPilot Architecture

```mermaid
flowchart LR
    UI["React + TypeScript + Tailwind + Zustand"] -->|Tauri IPC invoke & events| CMD["src-tauri/commands"]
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

## Design Principles
1. **Strict UI/Native Separation**: All filesystem traversal, SHA-256 hashing, WMI queries, Registry access, and process management execute in Rust on background threads (`tokio::task::spawn_blocking`), never blocking the WebView2 UI thread.
2. **Safety & Non-Destructive Operations**:
   - Protected Windows paths and critical system processes are enforced in `src-tauri/src/security/mod.rs`.
   - File deletions default to the Windows Recycle Bin (`trash`) and require explicit confirmation dialogs.
   - Reparse points and symbolic links are skipped during recursive directory traversal to prevent infinite loops and double-counting.
3. **Honest Telemetry**: Unavailable sensors (e.g., CPU temperature without ACPI exposure, desktop battery, unsupported SMART/GPU counters) return `null`/`None` and render as `Unavailable` rather than `0`.
