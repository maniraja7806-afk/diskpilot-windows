use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use sysinfo::{Disks, Networks, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuSnapshot {
    pub name: String,
    pub adapter_ram_bytes: Option<u64>,
    pub dedicated_used_bytes: Option<u64>,
    pub shared_used_bytes: Option<u64>,
    pub utilization_pct: Option<f64>,
    pub video_engine_pct: Option<f64>,
    pub temperature_c: Option<f64>,
    pub driver_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveSnapshot {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    pub drive_type: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub utilization_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkThroughput {
    pub download_bps: u64,
    pub upload_bps: u64,
    pub total_received_bytes: u64,
    pub total_transmitted_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatterySummary {
    pub present: bool,
    pub charge_pct: Option<u8>,
    pub power_source: String,
    pub charging_state: String,
    pub remaining_seconds: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub timestamp_ms: i64,
    pub computer_name: String,
    pub windows_version: String,
    pub windows_build: String,
    pub cpu_model: String,
    pub physical_cores: Option<usize>,
    pub logical_cores: usize,
    pub cpu_usage_pct: f32,
    pub per_core_usage: Vec<f32>,
    pub cpu_frequency_mhz: Option<u64>,
    pub cpu_temperature_c: Option<f64>,
    pub total_ram_bytes: u64,
    pub used_ram_bytes: u64,
    pub available_ram_bytes: u64,
    pub cached_ram_bytes: Option<u64>,
    pub ram_usage_pct: f64,
    pub gpus: Vec<GpuSnapshot>,
    pub drives: Vec<DriveSnapshot>,
    pub disk_read_bps: Option<u64>,
    pub disk_write_bps: Option<u64>,
    pub disk_active_pct: Option<f64>,
    pub network: NetworkThroughput,
    pub battery: BatterySummary,
    pub uptime_seconds: u64,
}

pub struct LiveMonitorState {
    pub sys: Mutex<System>,
    pub networks: Mutex<Networks>,
    pub disks: Mutex<Disks>,
    pub last_sample_time: Mutex<std::time::Instant>,
    pub last_gpu_poll: Mutex<(std::time::Instant, Vec<GpuSnapshot>, Option<f64>)>,
    pub last_disk_perf: Mutex<(std::time::Instant, Option<u64>, Option<u64>, Option<f64>)>,
}

impl LiveMonitorState {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_cpu_all();
        sys.refresh_memory();
        let networks = Networks::new_with_refreshed_list();
        let disks = Disks::new_with_refreshed_list();
        let past = std::time::Instant::now() - std::time::Duration::from_secs(60);
        Self {
            sys: Mutex::new(sys),
            networks: Mutex::new(networks),
            disks: Mutex::new(disks),
            last_sample_time: Mutex::new(std::time::Instant::now()),
            last_gpu_poll: Mutex::new((past, Vec::new(), None)),
            last_disk_perf: Mutex::new((past, None, None, None)),
        }
    }
}

/// Runs a WMI query on a dedicated OS thread so COM initialization never conflicts with Tokio workers.
pub fn run_wmi_blocking<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let handle = std::thread::spawn(f);
    handle
        .join()
        .map_err(|_| "WMI worker thread panicked".to_string())?
}

#[cfg(windows)]
pub fn read_windows_version_info() -> (String, String) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(key) = hklm.open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion") {
        let raw_product: String = key.get_value("ProductName").unwrap_or_else(|_| "Windows".into());
        let display_ver: String = key.get_value("DisplayVersion").unwrap_or_default();
        let build_str: String = key.get_value("CurrentBuild").unwrap_or_default();
        let ubr: u32 = key.get_value("UBR").unwrap_or(0);
        let build_num: u32 = build_str.parse().unwrap_or(0);

        // Windows 11 still reports "Windows 10 ..." in registry ProductName for app compat,
        // while builds >= 22000 are officially Windows 11.
        let os_name = if build_num >= 22000 {
            raw_product.replace("Windows 10", "Windows 11")
        } else {
            raw_product
        };

        let ver = if display_ver.is_empty() {
            os_name
        } else {
            format!("{} ({})", os_name, display_ver)
        };
        let full_build = if build_num > 0 {
            format!("{}.{}", build_num, ubr)
        } else {
            "Unavailable".into()
        };
        return (ver, full_build);
    }
    ("Windows".into(), "Unavailable".into())
}

#[cfg(not(windows))]
pub fn read_windows_version_info() -> (String, String) {
    ("Non-Windows".into(), "N/A".into())
}

#[cfg(windows)]
fn read_cached_ram_bytes() -> Option<u64> {
    use windows::Win32::System::ProcessStatus::{GetPerformanceInfo, PERFORMANCE_INFORMATION};
    let mut info = PERFORMANCE_INFORMATION::default();
    info.cb = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
    unsafe {
        if GetPerformanceInfo(&mut info, info.cb).is_ok() {
            let page = info.PageSize as u64;
            return Some((info.SystemCache as u64).saturating_mul(page));
        }
    }
    None
}

#[cfg(not(windows))]
fn read_cached_ram_bytes() -> Option<u64> {
    None
}

#[cfg(windows)]
pub fn read_battery_summary() -> BatterySummary {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status = SYSTEM_POWER_STATUS::default();
    let ok = unsafe { GetSystemPowerStatus(&mut status).is_ok() };
    if !ok {
        return BatterySummary {
            present: false,
            charge_pct: None,
            power_source: "Unknown".into(),
            charging_state: "Unavailable".into(),
            remaining_seconds: None,
        };
    }

    // BatteryFlag 128 = No system battery; 255 = Unknown status
    let no_battery = (status.BatteryFlag & 128) != 0 || status.BatteryFlag == 255;
    if no_battery {
        return BatterySummary {
            present: false,
            charge_pct: None,
            power_source: if status.ACLineStatus == 1 {
                "AC Power (Desktop / No Battery)".into()
            } else {
                "Unknown".into()
            },
            charging_state: "No Battery".into(),
            remaining_seconds: None,
        };
    }

    let charge_pct = if status.BatteryLifePercent <= 100 {
        Some(status.BatteryLifePercent)
    } else {
        None
    };

    let power_source = match status.ACLineStatus {
        1 => "AC Adapter".into(),
        0 => "Battery".into(),
        _ => "Unknown".into(),
    };

    let charging_state = if (status.BatteryFlag & 8) != 0 {
        "Charging".into()
    } else if status.ACLineStatus == 1 && charge_pct == Some(100) {
        "Fully Charged".into()
    } else if status.ACLineStatus == 1 {
        "Plugged In (Not Charging)".into()
    } else {
        "Discharging".into()
    };

    let remaining_seconds = if status.BatteryLifeTime != u32::MAX {
        Some(status.BatteryLifeTime)
    } else {
        None
    };

    BatterySummary {
        present: true,
        charge_pct,
        power_source,
        charging_state,
        remaining_seconds,
    }
}

#[cfg(not(windows))]
pub fn read_battery_summary() -> BatterySummary {
    BatterySummary {
        present: false,
        charge_pct: None,
        power_source: "Unknown".into(),
        charging_state: "Unavailable".into(),
        remaining_seconds: None,
    }
}

#[cfg(windows)]
fn poll_wmi_gpu_and_temp() -> (Vec<GpuSnapshot>, Option<f64>) {
    use wmi::{COMLibrary, Variant, WMIConnection};

    let Ok(com) = COMLibrary::new() else {
        return (Vec::new(), None);
    };

    let mut gpus = Vec::new();
    if let Ok(wmi_con) = WMIConnection::new(com) {
        // Static/base GPU adapters
        if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
            "SELECT Name, AdapterRAM, DriverVersion FROM Win32_VideoController",
        ) {
            for row in rows {
                let name = match row.get("Name") {
                    Some(Variant::String(s)) => s.clone(),
                    _ => continue,
                };
                let adapter_ram = variant_to_u64(row.get("AdapterRAM"));
                let driver = match row.get("DriverVersion") {
                    Some(Variant::String(s)) => Some(s.clone()),
                    _ => None,
                };
                gpus.push(GpuSnapshot {
                    name,
                    adapter_ram_bytes: adapter_ram,
                    dedicated_used_bytes: None,
                    shared_used_bytes: None,
                    utilization_pct: None,
                    video_engine_pct: None,
                    temperature_c: None,
                    driver_version: driver,
                });
            }
        }

        // GPU Engine utilization via Windows 10/11 PDH WMI counter
        if !gpus.is_empty() {
            if let Ok(perf_rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
                "SELECT Name, UtilizationPercentage FROM Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine",
            ) {
                let mut total_3d_pct: f64 = 0.0;
                let mut total_video_pct: f64 = 0.0;
                let mut saw_any = false;
                let mut saw_video = false;
                for row in perf_rows {
                    let eng_name = match row.get("Name") {
                        Some(Variant::String(s)) => s.to_ascii_lowercase(),
                        _ => continue,
                    };
                    if let Some(pct) = variant_to_f64(row.get("UtilizationPercentage")) {
                        saw_any = true;
                        if eng_name.contains("engtype_3d") || eng_name.contains("engtype_compute") {
                            total_3d_pct += pct;
                        }
                        if eng_name.contains("engtype_videodecode") || eng_name.contains("engtype_videoencode") {
                            saw_video = true;
                            total_video_pct += pct;
                        }
                    }
                }
                if saw_any {
                    gpus[0].utilization_pct = Some(total_3d_pct.clamp(0.0, 100.0));
                }
                if saw_video {
                    gpus[0].video_engine_pct = Some(total_video_pct.clamp(0.0, 100.0));
                }
            }

            if let Ok(mem_rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
                "SELECT DedicatedUsage, SharedUsage FROM Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory",
            ) {
                if let Some(first) = mem_rows.first() {
                    gpus[0].dedicated_used_bytes = variant_to_u64(first.get("DedicatedUsage"));
                    gpus[0].shared_used_bytes = variant_to_u64(first.get("SharedUsage"));
                }
            }
        }
    }

    // Attempt real ACPI thermal zone temperature (tenths of Kelvin)
    let mut cpu_temp_c: Option<f64> = None;
    if let Ok(wmi_root) = WMIConnection::with_namespace_path("root\\WMI", com) {
        if let Ok(rows) = wmi_root.raw_query::<HashMap<String, Variant>>(
            "SELECT CurrentTemperature FROM MSAcpi_ThermalZoneTemperature",
        ) {
            for row in rows {
                if let Some(raw) = variant_to_f64(row.get("CurrentTemperature")) {
                    // Valid ACPI thermal zone is tenths of Kelvin (~2500..4000)
                    let celsius = (raw / 10.0) - 273.15;
                    if (5.0..=115.0).contains(&celsius) {
                        cpu_temp_c = Some((celsius * 10.0).round() / 10.0);
                        break;
                    }
                }
            }
        }
    }

    (gpus, cpu_temp_c)
}

#[cfg(not(windows))]
fn poll_wmi_gpu_and_temp() -> (Vec<GpuSnapshot>, Option<f64>) {
    (Vec::new(), None)
}

#[cfg(windows)]
fn poll_wmi_disk_perf() -> (Option<u64>, Option<u64>, Option<f64>) {
    use wmi::{COMLibrary, Variant, WMIConnection};
    let Ok(com) = COMLibrary::new() else {
        return (None, None, None);
    };
    let Ok(wmi_con) = WMIConnection::new(com) else {
        return (None, None, None);
    };
    if let Ok(rows) = wmi_con.raw_query::<HashMap<String, Variant>>(
        "SELECT Name, DiskReadBytesPersec, DiskWriteBytesPersec, PercentDiskTime FROM Win32_PerfFormattedData_PerfDisk_PhysicalDisk WHERE Name = '_Total'",
    ) {
        if let Some(row) = rows.first() {
            let read = variant_to_u64(row.get("DiskReadBytesPersec"));
            let write = variant_to_u64(row.get("DiskWriteBytesPersec"));
            let active = variant_to_f64(row.get("PercentDiskTime")).map(|v| v.clamp(0.0, 100.0));
            return (read, write, active);
        }
    }
    (None, None, None)
}

#[cfg(not(windows))]
fn poll_wmi_disk_perf() -> (Option<u64>, Option<u64>, Option<f64>) {
    (None, None, None)
}

pub fn variant_to_u64(v: Option<&wmi::Variant>) -> Option<u64> {
    use wmi::Variant;
    match v? {
        Variant::UI1(n) => Some(*n as u64),
        Variant::UI2(n) => Some(*n as u64),
        Variant::UI4(n) => Some(*n as u64),
        Variant::UI8(n) => Some(*n),
        Variant::I1(n) if *n >= 0 => Some(*n as u64),
        Variant::I2(n) if *n >= 0 => Some(*n as u64),
        Variant::I4(n) if *n >= 0 => Some(*n as u64),
        Variant::I8(n) if *n >= 0 => Some(*n as u64),
        Variant::String(s) => s.trim().parse::<u64>().ok(),
        _ => None,
    }
}

pub fn variant_to_f64(v: Option<&wmi::Variant>) -> Option<f64> {
    use wmi::Variant;
    match v? {
        Variant::R4(n) => Some(*n as f64),
        Variant::R8(n) => Some(*n),
        Variant::UI1(n) => Some(*n as f64),
        Variant::UI2(n) => Some(*n as f64),
        Variant::UI4(n) => Some(*n as f64),
        Variant::UI8(n) => Some(*n as f64),
        Variant::I2(n) => Some(*n as f64),
        Variant::I4(n) => Some(*n as f64),
        Variant::I8(n) => Some(*n as f64),
        Variant::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

pub fn collect_system_snapshot(state: &Arc<LiveMonitorState>) -> SystemSnapshot {
    let now_instant = std::time::Instant::now();
    let elapsed_secs = {
        let mut last = state.last_sample_time.lock().unwrap();
        let secs = now_instant.duration_since(*last).as_secs_f64().max(0.25);
        *last = now_instant;
        secs
    };

    let (
        computer_name,
        cpu_model,
        physical_cores,
        logical_cores,
        cpu_usage_pct,
        per_core_usage,
        cpu_frequency_mhz,
        total_ram_bytes,
        used_ram_bytes,
        available_ram_bytes,
        uptime_seconds,
    ) = {
        let mut sys = state.sys.lock().unwrap();
        sys.refresh_cpu_all();
        sys.refresh_memory();

        let computer = System::host_name().unwrap_or_else(|| "Windows-PC".into());
        let cpus = sys.cpus();
        let cpu_model = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown Processor".into());
        let per_core: Vec<f32> = cpus.iter().map(|c| c.cpu_usage()).collect();
        let avg_cpu = if per_core.is_empty() {
            sys.global_cpu_usage()
        } else {
            per_core.iter().sum::<f32>() / per_core.len() as f32
        };
        let freq = cpus.first().map(|c| c.frequency()).filter(|f| *f > 0);

        (
            computer,
            cpu_model,
            sys.physical_core_count(),
            cpus.len(),
            avg_cpu,
            per_core,
            freq,
            sys.total_memory(),
            sys.used_memory(),
            sys.available_memory(),
            System::uptime(),
        )
    };

    let network = {
        let mut nets = state.networks.lock().unwrap();
        nets.refresh(true);
        let mut rx_delta: u64 = 0;
        let mut tx_delta: u64 = 0;
        let mut total_rx: u64 = 0;
        let mut total_tx: u64 = 0;
        for (name, data) in nets.iter() {
            let lower = name.to_ascii_lowercase();
            if lower.contains("loopback") {
                continue;
            }
            rx_delta = rx_delta.saturating_add(data.received());
            tx_delta = tx_delta.saturating_add(data.transmitted());
            total_rx = total_rx.saturating_add(data.total_received());
            total_tx = total_tx.saturating_add(data.total_transmitted());
        }
        NetworkThroughput {
            download_bps: ((rx_delta as f64) / elapsed_secs) as u64,
            upload_bps: ((tx_delta as f64) / elapsed_secs) as u64,
            total_received_bytes: total_rx,
            total_transmitted_bytes: total_tx,
        }
    };

    let drives = {
        let mut disks = state.disks.lock().unwrap();
        disks.refresh(true);
        let mut out = Vec::new();
        for d in disks.iter() {
            let total = d.total_space();
            let avail = d.available_space();
            let used = total.saturating_sub(avail);
            let util = if total > 0 {
                (used as f64 / total as f64) * 100.0
            } else {
                0.0
            };
            out.push(DriveSnapshot {
                mount_point: d.mount_point().to_string_lossy().to_string(),
                name: d.name().to_string_lossy().to_string(),
                file_system: d.file_system().to_string_lossy().to_string(),
                drive_type: format!("{:?}", d.kind()),
                total_bytes: total,
                available_bytes: avail,
                used_bytes: used,
                utilization_pct: (util * 10.0).round() / 10.0,
            });
        }
        out
    };

    // Poll WMI GPU/temp at most every 4 seconds so UI remains super responsive
    let (gpus, cpu_temperature_c) = {
        let mut cached = state.last_gpu_poll.lock().unwrap();
        if now_instant.duration_since(cached.0).as_secs() >= 4 || cached.1.is_empty() {
            let res = run_wmi_blocking(|| Ok(poll_wmi_gpu_and_temp())).unwrap_or_default();
            *cached = (now_instant, res.0.clone(), res.1);
            res
        } else {
            (cached.1.clone(), cached.2)
        }
    };

    // Poll WMI Disk Perf counters at most every 2 seconds
    let (disk_read_bps, disk_write_bps, disk_active_pct) = {
        let mut cached = state.last_disk_perf.lock().unwrap();
        if now_instant.duration_since(cached.0).as_secs() >= 2 {
            let res = run_wmi_blocking(|| Ok(poll_wmi_disk_perf())).unwrap_or((None, None, None));
            *cached = (now_instant, res.0, res.1, res.2);
            res
        } else {
            (cached.1, cached.2, cached.3)
        }
    };

    let (windows_version, windows_build) = read_windows_version_info();
    let cached_ram_bytes = read_cached_ram_bytes();
    let ram_usage_pct = if total_ram_bytes > 0 {
        ((used_ram_bytes as f64 / total_ram_bytes as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    SystemSnapshot {
        timestamp_ms: chrono::Utc::now().timestamp_millis(),
        computer_name,
        windows_version,
        windows_build,
        cpu_model,
        physical_cores,
        logical_cores,
        cpu_usage_pct: (cpu_usage_pct * 10.0).round() / 10.0,
        per_core_usage,
        cpu_frequency_mhz,
        cpu_temperature_c,
        total_ram_bytes,
        used_ram_bytes,
        available_ram_bytes,
        cached_ram_bytes,
        ram_usage_pct,
        gpus,
        drives,
        disk_read_bps,
        disk_write_bps,
        disk_active_pct,
        network,
        battery: read_battery_summary(),
        uptime_seconds,
    }
}
