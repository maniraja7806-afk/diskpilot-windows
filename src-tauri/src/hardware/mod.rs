use crate::security::validate_existing_path;
use crate::system::{run_wmi_blocking, variant_to_u64};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    pub exe_path: Option<String>,
    pub publisher: Option<String>,
    pub source: String,
    pub registry_hive: Option<String>,
    pub registry_subkey: Option<String>,
    pub approved_subkey: Option<String>,
    pub enabled: bool,
    pub can_toggle: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub install_date: Option<String>,
    pub install_location: Option<String>,
    pub estimated_size_bytes: Option<u64>,
    pub uninstall_string: Option<String>,
    pub source_hive: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RamModuleInfo {
    pub bank_label: String,
    pub manufacturer: String,
    pub part_number: String,
    pub capacity_bytes: u64,
    pub speed_mhz: Option<u64>,
    pub form_factor: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    pub device_name: String,
    pub description: String,
    pub width: u32,
    pub height: u32,
    pub refresh_hz: u32,
    pub primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareReport {
    pub motherboard_manufacturer: String,
    pub motherboard_model: String,
    pub bios_vendor: String,
    pub bios_version: String,
    pub bios_release_date: Option<String>,
    pub cpu_name: String,
    pub cpu_socket: Option<String>,
    pub cpu_cores: Option<u64>,
    pub cpu_threads: Option<u64>,
    pub cpu_max_clock_mhz: Option<u64>,
    pub ram_modules: Vec<RamModuleInfo>,
    pub gpus: Vec<String>,
    pub storage_models: Vec<StorageDeviceHardware>,
    pub displays: Vec<DisplayInfo>,
    pub network_adapters: Vec<String>,
    pub audio_devices: Vec<String>,
    pub peripherals: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageDeviceHardware {
    pub model: String,
    pub interface_type: String,
    pub media_type: String,
    pub serial_number: Option<String>,
    pub size_bytes: Option<u64>,
    pub firmware_revision: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartAttribute {
    pub name: String,
    pub value: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageHealthDrive {
    pub device_id: String,
    pub model: String,
    pub serial_number: Option<String>,
    pub firmware: Option<String>,
    pub interface_type: String,
    pub media_type: String,
    pub size_bytes: Option<u64>,
    pub health_status: String,
    pub predict_failure: Option<bool>,
    pub temperature_c: Option<u64>,
    pub power_on_hours: Option<u64>,
    pub wear_pct: Option<u64>,
    pub read_errors_uncorrected: Option<u64>,
    pub write_errors_uncorrected: Option<u64>,
    pub smart_accessible: bool,
    pub warning_message: Option<String>,
    pub attributes: Vec<SmartAttribute>,
}

fn wmi_str(map: &HashMap<String, wmi::Variant>, key: &str) -> Option<String> {
    match map.get(key) {
        Some(wmi::Variant::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        _ => None,
    }
}

fn extract_exe_from_command(cmd: &str) -> Option<String> {
    let t = cmd.trim();
    if t.is_empty() {
        return None;
    }
    if let Some(stripped) = t.strip_prefix('"') {
        if let Some(end) = stripped.find('"') {
            return Some(stripped[..end].to_string());
        }
    }
    let lower = t.to_ascii_lowercase();
    if let Some(idx) = lower.find(".exe") {
        return Some(t[..idx + 4].to_string());
    }
    t.split_whitespace().next().map(|s| s.to_string())
}

#[cfg(windows)]
fn is_startup_approved(hive: winreg::HKEY, approved_subkey: &str, name: &str) -> bool {
    use winreg::RegKey;
    let root = RegKey::predef(hive);
    if let Ok(key) = root.open_subkey(approved_subkey) {
        if let Ok(val) = key.get_raw_value(name) {
            if let Some(&first_byte) = val.bytes.first() {
                // Windows StartupApproved: 0x02 or 0x06 = enabled; 0x03 or 0x01 = disabled
                return first_byte % 2 == 0;
            }
        }
    }
    true
}

#[cfg(windows)]
pub fn list_startup_entries() -> Vec<StartupEntry> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let mut out = Vec::new();
    let reg_sources = [
        (
            "HKCU",
            HKEY_CURRENT_USER,
            "Software\\Microsoft\\Windows\\CurrentVersion\\Run",
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run",
            "Current User Registry (Run)",
        ),
        (
            "HKCU",
            HKEY_CURRENT_USER,
            "Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce",
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run",
            "Current User Registry (RunOnce)",
        ),
        (
            "HKLM",
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run",
            "All Users Registry (Run)",
        ),
        (
            "HKLM",
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run",
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32",
            "All Users Registry 32-bit (Run)",
        ),
    ];

    for (hive_label, hive, subkey, approved_key, source_label) in reg_sources {
        let root = RegKey::predef(hive);
        if let Ok(key) = root.open_subkey(subkey) {
            for (name, val) in key.enum_values().flatten() {
                let cmd = val.to_string();
                let exe = extract_exe_from_command(&cmd);
                let enabled = is_startup_approved(hive, approved_key, &name);
                out.push(StartupEntry {
                    id: format!("{}::{}::{}", hive_label, subkey, name),
                    name,
                    command: cmd,
                    exe_path: exe,
                    publisher: None,
                    source: source_label.to_string(),
                    registry_hive: Some(hive_label.to_string()),
                    registry_subkey: Some(subkey.to_string()),
                    approved_subkey: Some(approved_key.to_string()),
                    enabled,
                    can_toggle: true,
                });
            }
        }
    }

    // Startup Folders
    let mut folder_sources: Vec<(String, PathBuf, winreg::HKEY, &str)> = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        folder_sources.push((
            "Current User Startup Folder".into(),
            PathBuf::from(appdata).join("Microsoft\\Windows\\Start Menu\\Programs\\Startup"),
            HKEY_CURRENT_USER,
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder",
        ));
    }
    if let Ok(progdata) = std::env::var("ProgramData") {
        folder_sources.push((
            "All Users Startup Folder".into(),
            PathBuf::from(progdata).join("Microsoft\\Windows\\Start Menu\\Programs\\Startup"),
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder",
        ));
    }

    for (label, dir, hive, approved_key) in folder_sources {
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for entry in rd.flatten() {
                let p = entry.path();
                let fname = entry.file_name().to_string_lossy().to_string();
                if fname.eq_ignore_ascii_case("desktop.ini") {
                    continue;
                }
                let enabled = is_startup_approved(hive, approved_key, &fname);
                out.push(StartupEntry {
                    id: format!("FOLDER::{}", p.to_string_lossy()),
                    name: fname.clone(),
                    command: p.to_string_lossy().to_string(),
                    exe_path: Some(p.to_string_lossy().to_string()),
                    publisher: None,
                    source: label.clone(),
                    registry_hive: Some(if hive == HKEY_CURRENT_USER { "HKCU".into() } else { "HKLM".into() }),
                    registry_subkey: None,
                    approved_subkey: Some(approved_key.to_string()),
                    enabled,
                    can_toggle: true,
                });
            }
        }
    }

    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[cfg(not(windows))]
pub fn list_startup_entries() -> Vec<StartupEntry> {
    Vec::new()
}

#[cfg(windows)]
pub fn toggle_startup_entry(entry: StartupEntry, enable: bool) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_WRITE, REG_BINARY};
    use winreg::{RegKey, RegValue};

    let hive = match entry.registry_hive.as_deref() {
        Some("HKCU") => HKEY_CURRENT_USER,
        Some("HKLM") => HKEY_LOCAL_MACHINE,
        _ => return Err("Startup entry hive is unsupported for toggling".into()),
    };
    let approved_subkey = entry
        .approved_subkey
        .ok_or("No StartupApproved key available for this entry")?;

    let root = RegKey::predef(hive);
    let (key, _) = root
        .create_subkey_with_flags(&approved_subkey, KEY_WRITE)
        .map_err(|e| format!("Permission denied or failed to open StartupApproved key (HKLM items may require administrator privileges): {}", e))?;

    // Windows 10/11 StartupApproved 12-byte structure:
    // byte 0 = 0x02 (enabled) or 0x03 (disabled), remaining bytes 0 when set cleanly
    let mut bytes = vec![0u8; 12];
    bytes[0] = if enable { 0x02 } else { 0x03 };
    let val = RegValue {
        bytes,
        vtype: REG_BINARY,
    };
    key.set_raw_value(&entry.name, &val)
        .map_err(|e| format!("Failed to update startup state: {}", e))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn toggle_startup_entry(_entry: StartupEntry, _enable: bool) -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn list_installed_applications() -> Vec<InstalledApp> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let sources = [
        ("HKLM (64-bit)", HKEY_LOCAL_MACHINE, "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"),
        ("HKLM (32-bit)", HKEY_LOCAL_MACHINE, "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall"),
        ("HKCU (Current User)", HKEY_CURRENT_USER, "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall"),
    ];

    let mut seen = std::collections::HashSet::new();
    let mut apps = Vec::new();

    for (hive_name, hive, subkey) in sources {
        let root = RegKey::predef(hive);
        let Ok(uninstall) = root.open_subkey(subkey) else {
            continue;
        };
        for app_key_name in uninstall.enum_keys().flatten() {
            let Ok(app_key) = uninstall.open_subkey(&app_key_name) else {
                continue;
            };
            let sys_comp: u32 = app_key.get_value("SystemComponent").unwrap_or(0);
            if sys_comp == 1 {
                continue;
            }
            let Ok(name): Result<String, _> = app_key.get_value("DisplayName") else {
                continue;
            };
            let name = name.trim().to_string();
            if name.is_empty() {
                continue;
            }
            let version: String = app_key
                .get_value("DisplayVersion")
                .unwrap_or_else(|_| "Unknown".into());
            let dedup_key = format!("{}::{}", name.to_ascii_lowercase(), version);
            if !seen.insert(dedup_key) {
                continue;
            }

            let publisher: String = app_key
                .get_value("Publisher")
                .unwrap_or_else(|_| "Unknown Publisher".into());
            let install_date: Option<String> = app_key
                .get_value::<String, _>("InstallDate")
                .ok()
                .filter(|s| !s.trim().is_empty());
            let install_location: Option<String> = app_key
                .get_value::<String, _>("InstallLocation")
                .ok()
                .map(|s| s.trim().trim_matches('"').to_string())
                .filter(|s| !s.is_empty());
            let estimated_size_bytes: Option<u64> = app_key
                .get_value::<u32, _>("EstimatedSize")
                .ok()
                .filter(|kb| *kb > 0)
                .map(|kb| (kb as u64) * 1024);
            let uninstall_string: Option<String> = app_key
                .get_value::<String, _>("UninstallString")
                .ok()
                .filter(|s| !s.trim().is_empty());

            apps.push(InstalledApp {
                id: format!("{}::{}", hive_name, app_key_name),
                name,
                publisher,
                version,
                install_date,
                install_location,
                estimated_size_bytes,
                uninstall_string,
                source_hive: hive_name.into(),
            });
        }
    }

    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

#[cfg(not(windows))]
pub fn list_installed_applications() -> Vec<InstalledApp> {
    Vec::new()
}

#[cfg(windows)]
pub fn launch_installed_app_uninstall(uninstall_string: &str) -> Result<(), String> {
    let trimmed = uninstall_string.trim();
    if trimmed.is_empty() {
        return Err("No registered Windows uninstall command for this application".into());
    }
    // Use cmd /C to run the registered UninstallString (e.g. MsiExec.exe /I{...} or "C:\...\uninstall.exe" /args)
    std::process::Command::new("cmd")
        .args(["/C", trimmed])
        .spawn()
        .map_err(|e| format!("Failed to launch Windows uninstaller: {}", e))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn launch_installed_app_uninstall(_uninstall_string: &str) -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn launch_application_from_location(install_location: &str) -> Result<(), String> {
    let valid = validate_existing_path(install_location).map_err(|e| e.to_string())?;
    if valid.is_file() {
        std::process::Command::new(&valid)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    // Find largest non-uninstaller .exe in root of install_location
    if let Ok(rd) = std::fs::read_dir(&valid) {
        let mut candidates: Vec<(u64, PathBuf)> = Vec::new();
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(ext) = p.extension() {
                    if ext.eq_ignore_ascii_case("exe") {
                        let name = p
                            .file_name()
                            .map(|n| n.to_string_lossy().to_ascii_lowercase())
                            .unwrap_or_default();
                        if !name.contains("unins") && !name.contains("setup") && !name.contains("update") {
                            let sz = p.metadata().map(|m| m.len()).unwrap_or(0);
                            candidates.push((sz, p));
                        }
                    }
                }
            }
        }
        candidates.sort_by(|a, b| b.0.cmp(&a.0));
        if let Some((_, exe)) = candidates.first() {
            std::process::Command::new(exe)
                .spawn()
                .map_err(|e| format!("Failed to launch '{}': {}", exe.display(), e))?;
            return Ok(());
        }
    }
    Err("No launchable main executable found in the application install folder".into())
}

#[cfg(not(windows))]
pub fn launch_application_from_location(_install_location: &str) -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
fn enumerate_displays() -> Vec<DisplayInfo> {
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayDevicesW, EnumDisplaySettingsW, DEVMODEW, DISPLAY_DEVICEW,
        DISPLAY_DEVICE_ACTIVE, DISPLAY_DEVICE_PRIMARY_DEVICE, ENUM_CURRENT_SETTINGS,
    };

    let mut displays = Vec::new();
    let mut idx = 0u32;
    loop {
        let mut dev = DISPLAY_DEVICEW::default();
        dev.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let ok = unsafe { EnumDisplayDevicesW(None, idx, &mut dev, 0).as_bool() };
        if !ok {
            break;
        }
        idx += 1;
        if (dev.StateFlags & DISPLAY_DEVICE_ACTIVE) == 0 {
            continue;
        }
        let dev_name_len = dev
            .DeviceName
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(dev.DeviceName.len());
        let dev_name = String::from_utf16_lossy(&dev.DeviceName[..dev_name_len]);

        let desc_len = dev
            .DeviceString
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(dev.DeviceString.len());
        let desc = String::from_utf16_lossy(&dev.DeviceString[..desc_len]);

        let mut dm = DEVMODEW::default();
        dm.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        let wide_name: Vec<u16> = dev_name.encode_utf16().chain(std::iter::once(0)).collect();
        if unsafe { EnumDisplaySettingsW(PCWSTR(wide_name.as_ptr()), ENUM_CURRENT_SETTINGS, &mut dm).as_bool() } {
            displays.push(DisplayInfo {
                device_name: dev_name,
                description: desc,
                width: dm.dmPelsWidth,
                height: dm.dmPelsHeight,
                refresh_hz: dm.dmDisplayFrequency,
                primary: (dev.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0,
            });
        }
    }
    displays
}

#[cfg(not(windows))]
fn enumerate_displays() -> Vec<DisplayInfo> {
    Vec::new()
}

#[cfg(windows)]
pub fn collect_hardware_report() -> Result<HardwareReport, String> {
    run_wmi_blocking(|| {
        use wmi::{COMLibrary, Variant, WMIConnection};
        let com = COMLibrary::new().map_err(|e| e.to_string())?;
        let wmi_con = WMIConnection::new(com).map_err(|e| e.to_string())?;

        let mut mb_mfg = "Unavailable".to_string();
        let mut mb_model = "Unavailable".to_string();
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Manufacturer, Product FROM Win32_BaseBoard",
        ) {
            if let Some(r) = rows.first() {
                if let Some(v) = wmi_str(r, "Manufacturer") {
                    mb_mfg = v;
                }
                if let Some(v) = wmi_str(r, "Product") {
                    mb_model = v;
                }
            }
        }

        let mut bios_vendor = "Unavailable".to_string();
        let mut bios_ver = "Unavailable".to_string();
        let mut bios_date = None;
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Manufacturer, SMBIOSBIOSVersion, ReleaseDate FROM Win32_BIOS",
        ) {
            if let Some(r) = rows.first() {
                if let Some(v) = wmi_str(r, "Manufacturer") {
                    bios_vendor = v;
                }
                if let Some(v) = wmi_str(r, "SMBIOSBIOSVersion") {
                    bios_ver = v;
                }
                bios_date = wmi_str(r, "ReleaseDate").map(|d| d.chars().take(8).collect());
            }
        }

        let mut cpu_name = "Unavailable".to_string();
        let mut cpu_socket = None;
        let mut cpu_cores = None;
        let mut cpu_threads = None;
        let mut cpu_max_clock = None;
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Name, SocketDesignation, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed FROM Win32_Processor",
        ) {
            if let Some(r) = rows.first() {
                if let Some(v) = wmi_str(r, "Name") {
                    cpu_name = v;
                }
                cpu_socket = wmi_str(r, "SocketDesignation");
                cpu_cores = variant_to_u64(r.get("NumberOfCores"));
                cpu_threads = variant_to_u64(r.get("NumberOfLogicalProcessors"));
                cpu_max_clock = variant_to_u64(r.get("MaxClockSpeed"));
            }
        }

        let mut ram_modules = Vec::new();
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT BankLabel, DeviceLocator, Manufacturer, PartNumber, Capacity, Speed, FormFactor FROM Win32_PhysicalMemory",
        ) {
            for r in rows {
                let cap = variant_to_u64(r.get("Capacity")).unwrap_or(0);
                let ff_code = variant_to_u64(r.get("FormFactor")).unwrap_or(0);
                let form_factor = match ff_code {
                    8 => "DIMM",
                    12 => "SO-DIMM",
                    _ => "Memory Module",
                }
                .to_string();
                ram_modules.push(RamModuleInfo {
                    bank_label: wmi_str(&r, "DeviceLocator")
                        .or_else(|| wmi_str(&r, "BankLabel"))
                        .unwrap_or_else(|| "Slot".into()),
                    manufacturer: wmi_str(&r, "Manufacturer").unwrap_or_else(|| "Unknown".into()),
                    part_number: wmi_str(&r, "PartNumber").unwrap_or_else(|| "Unavailable".into()),
                    capacity_bytes: cap,
                    speed_mhz: variant_to_u64(r.get("Speed")),
                    form_factor,
                });
            }
        }

        let mut gpus = Vec::new();
        if let Ok(rows) =
            wmi_con.raw_query::<HashMap<String, Variant>>("SELECT Name FROM Win32_VideoController")
        {
            for r in rows {
                if let Some(n) = wmi_str(&r, "Name") {
                    gpus.push(n);
                }
            }
        }

        let mut storage_models = Vec::new();
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Model, InterfaceType, MediaType, SerialNumber, Size, FirmwareRevision FROM Win32_DiskDrive",
        ) {
            for r in rows {
                storage_models.push(StorageDeviceHardware {
                    model: wmi_str(&r, "Model").unwrap_or_else(|| "Unknown Drive".into()),
                    interface_type: wmi_str(&r, "InterfaceType").unwrap_or_else(|| "Unknown".into()),
                    media_type: wmi_str(&r, "MediaType").unwrap_or_else(|| "Fixed Media".into()),
                    serial_number: wmi_str(&r, "SerialNumber"),
                    size_bytes: variant_to_u64(r.get("Size")),
                    firmware_revision: wmi_str(&r, "FirmwareRevision"),
                });
            }
        }

        let mut network_adapters = Vec::new();
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Name, PhysicalAdapter FROM Win32_NetworkAdapter WHERE PhysicalAdapter = TRUE",
        ) {
            for r in rows {
                if let Some(n) = wmi_str(&r, "Name") {
                    network_adapters.push(n);
                }
            }
        }

        let mut audio_devices = Vec::new();
        if let Ok(rows) =
            wmi_con.raw_query::<HashMap<String, Variant>>("SELECT Name FROM Win32_SoundDevice")
        {
            for r in rows {
                if let Some(n) = wmi_str(&r, "Name") {
                    audio_devices.push(n);
                }
            }
        }

        let mut peripherals = Vec::new();
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Name, PNPClass FROM Win32_PnPEntity WHERE Status = 'OK'",
        ) {
            let mut seen = std::collections::HashSet::new();
            for r in rows {
                let pnp_class = wmi_str(&r, "PNPClass").unwrap_or_default();
                if matches!(
                    pnp_class.as_str(),
                    "USB" | "HIDClass" | "Bluetooth" | "Camera" | "Keyboard" | "Mouse" | "Monitor" | "Printer"
                ) {
                    if let Some(n) = wmi_str(&r, "Name") {
                        if seen.insert(n.clone()) {
                            peripherals.push(format!("[{}] {}", pnp_class, n));
                        }
                    }
                }
                if peripherals.len() >= 50 {
                    break;
                }
            }
        }

        Ok(HardwareReport {
            motherboard_manufacturer: mb_mfg,
            motherboard_model: mb_model,
            bios_vendor,
            bios_version: bios_ver,
            bios_release_date: bios_date,
            cpu_name,
            cpu_socket,
            cpu_cores,
            cpu_threads,
            cpu_max_clock_mhz: cpu_max_clock,
            ram_modules,
            gpus,
            storage_models,
            displays: enumerate_displays(),
            network_adapters,
            audio_devices,
            peripherals,
        })
    })
}

#[cfg(not(windows))]
pub fn collect_hardware_report() -> Result<HardwareReport, String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn collect_storage_health() -> Result<Vec<StorageHealthDrive>, String> {
    run_wmi_blocking(|| {
        use wmi::{COMLibrary, Variant, WMIConnection};
        let com = COMLibrary::new().map_err(|e| e.to_string())?;
        let cim = WMIConnection::new(com).map_err(|e| e.to_string())?;

        let mut drives: Vec<StorageHealthDrive> = Vec::new();
        if let Ok(rows) = cim.raw_query::<HashMap<String, Variant>>(
            "SELECT DeviceID, Model, InterfaceType, MediaType, SerialNumber, Size, FirmwareRevision, Status FROM Win32_DiskDrive",
        ) {
            for r in rows {
                let model = wmi_str(&r, "Model").unwrap_or_else(|| "Unknown Drive".into());
                let status = wmi_str(&r, "Status").unwrap_or_else(|| "Unknown".into());
                drives.push(StorageHealthDrive {
                    device_id: wmi_str(&r, "DeviceID").unwrap_or_default(),
                    model,
                    serial_number: wmi_str(&r, "SerialNumber"),
                    firmware: wmi_str(&r, "FirmwareRevision"),
                    interface_type: wmi_str(&r, "InterfaceType").unwrap_or_else(|| "Unknown".into()),
                    media_type: wmi_str(&r, "MediaType").unwrap_or_else(|| "Fixed Media".into()),
                    size_bytes: variant_to_u64(r.get("Size")),
                    health_status: status,
                    predict_failure: None,
                    temperature_c: None,
                    power_on_hours: None,
                    wear_pct: None,
                    read_errors_uncorrected: None,
                    write_errors_uncorrected: None,
                    smart_accessible: false,
                    warning_message: None,
                    attributes: Vec::new(),
                });
            }
        }

        // Enrich via root\Microsoft\Windows\Storage MSFT_PhysicalDisk & ReliabilityCounter
        if let Ok(storage_wmi) = WMIConnection::with_namespace_path("root\\Microsoft\\Windows\\Storage", com) {
            let mut phys_map: HashMap<String, (Option<String>, Option<String>, Option<u64>, Option<u64>)> = HashMap::new();
            if let Ok(phys_rows) = storage_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT FriendlyName, BusType, MediaType, HealthStatus, OperationalStatus, DeviceId FROM MSFT_PhysicalDisk",
            ) {
                for pr in phys_rows {
                    let friendly = wmi_str(&pr, "FriendlyName").unwrap_or_default();
                    let bus = match variant_to_u64(pr.get("BusType")) {
                        Some(17) => Some("NVMe".to_string()),
                        Some(11) => Some("SATA".to_string()),
                        Some(7) => Some("USB".to_string()),
                        Some(10) => Some("SAS".to_string()),
                        _ => None,
                    };
                    let media = match variant_to_u64(pr.get("MediaType")) {
                        Some(4) => Some("SSD".to_string()),
                        Some(3) => Some("HDD".to_string()),
                        Some(5) => Some("SCM".to_string()),
                        _ => None,
                    };
                    let health_code = variant_to_u64(pr.get("HealthStatus"));
                    let dev_id = variant_to_u64(pr.get("DeviceId"));
                    phys_map.insert(friendly.to_ascii_lowercase(), (bus, media, health_code, dev_id));
                }
            }

            let mut rel_map: HashMap<u64, (Option<u64>, Option<u64>, Option<u64>, Option<u64>, Option<u64>)> = HashMap::new();
            if let Ok(rel_rows) = storage_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT DeviceId, Temperature, PowerOnHours, Wear, ReadErrorsUncorrected, WriteErrorsUncorrected FROM MSFT_StorageReliabilityCounter",
            ) {
                for rr in rel_rows {
                    if let Some(dev_id) = variant_to_u64(rr.get("DeviceId")) {
                        rel_map.insert(
                            dev_id,
                            (
                                variant_to_u64(rr.get("Temperature")).filter(|t| *t > 0 && *t < 120),
                                variant_to_u64(rr.get("PowerOnHours")).filter(|h| *h > 0),
                                variant_to_u64(rr.get("Wear")),
                                variant_to_u64(rr.get("ReadErrorsUncorrected")),
                                variant_to_u64(rr.get("WriteErrorsUncorrected")),
                            ),
                        );
                    }
                }
            }

            for d in &mut drives {
                let key = d.model.to_ascii_lowercase();
                let matched = phys_map.iter().find(|(k, _)| key.contains(k.as_str()) || k.contains(&key));
                if let Some((_, (bus, media, health_code, dev_id))) = matched {
                    if let Some(b) = bus {
                        d.interface_type = b.clone();
                    }
                    if let Some(m) = media {
                        d.media_type = m.clone();
                    }
                    if let Some(hc) = health_code {
                        d.health_status = match hc {
                            0 => "Healthy".into(),
                            1 => "Warning".into(),
                            2 => "Unhealthy".into(),
                            _ => d.health_status.clone(),
                        };
                        if *hc >= 1 {
                            d.warning_message = Some(format!(
                                "Windows Storage reported '{}' status for this physical drive.",
                                d.health_status
                            ));
                        }
                    }
                    if let Some(did) = dev_id {
                        if let Some((temp, poh, wear, rerr, werr)) = rel_map.get(did) {
                            d.temperature_c = *temp;
                            d.power_on_hours = *poh;
                            d.wear_pct = *wear;
                            d.read_errors_uncorrected = *rerr;
                            d.write_errors_uncorrected = *werr;
                            d.smart_accessible = temp.is_some() || poh.is_some() || wear.is_some();

                            if let Some(t) = temp {
                                d.attributes.push(SmartAttribute {
                                    name: "Drive Temperature".into(),
                                    value: format!("{} °C", t),
                                    status: if *t > 65 { "Warning".into() } else { "OK".into() },
                                });
                            }
                            if let Some(h) = poh {
                                d.attributes.push(SmartAttribute {
                                    name: "Power-On Hours".into(),
                                    value: format!("{} hrs", h),
                                    status: "OK".into(),
                                });
                            }
                            if let Some(w) = wear {
                                d.attributes.push(SmartAttribute {
                                    name: "Media Wear Indicator".into(),
                                    value: format!("{}%", w),
                                    status: if *w >= 90 { "Warning".into() } else { "OK".into() },
                                });
                            }
                            if let Some(re) = rerr {
                                d.attributes.push(SmartAttribute {
                                    name: "Uncorrected Read Errors".into(),
                                    value: re.to_string(),
                                    status: if *re > 0 { "Warning".into() } else { "OK".into() },
                                });
                            }
                            if let Some(we) = werr {
                                d.attributes.push(SmartAttribute {
                                    name: "Uncorrected Write Errors".into(),
                                    value: we.to_string(),
                                    status: if *we > 0 { "Warning".into() } else { "OK".into() },
                                });
                            }
                        }
                    }
                }
            }
        }

        // Check MSStorageDriver_FailurePredictStatus (may require elevation on some systems)
        if let Ok(root_wmi) = WMIConnection::with_namespace_path("root\\WMI", com) {
            if let Ok(pred_rows) = root_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT PredictFailure, Reason FROM MSStorageDriver_FailurePredictStatus",
            ) {
                for (idx, row) in pred_rows.into_iter().enumerate() {
                    if let Some(drv) = drives.get_mut(idx) {
                        if let Some(Variant::Bool(pf)) = row.get("PredictFailure") {
                            drv.predict_failure = Some(*pf);
                            drv.smart_accessible = true;
                            if *pf {
                                drv.warning_message = Some(
                                    "SMART Failure Prediction triggered! Back up data immediately.".into(),
                                );
                            }
                        }
                    }
                }
            }
        }

        Ok(drives)
    })
}

#[cfg(not(windows))]
pub fn collect_storage_health() -> Result<Vec<StorageHealthDrive>, String> {
    Ok(Vec::new())
}
