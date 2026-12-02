use crate::system::{read_battery_summary, run_wmi_blocking, variant_to_u64};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryDetails {
    pub present: bool,
    pub device_name: Option<String>,
    pub chemistry: Option<String>,
    pub charge_pct: Option<u8>,
    pub power_source: String,
    pub charging_state: String,
    pub remaining_seconds: Option<u32>,
    pub design_capacity_mwh: Option<u64>,
    pub full_charged_capacity_mwh: Option<u64>,
    pub estimated_health_pct: Option<f64>,
    pub cycle_count: Option<u64>,
    pub voltage_mv: Option<u64>,
    pub status_message: String,
}

#[cfg(windows)]
pub fn get_battery_details() -> BatteryDetails {
    use wmi::{COMLibrary, Variant, WMIConnection};

    let summary = read_battery_summary();
    if !summary.present {
        return BatteryDetails {
            present: false,
            device_name: None,
            chemistry: None,
            charge_pct: None,
            power_source: summary.power_source,
            charging_state: summary.charging_state,
            remaining_seconds: None,
            design_capacity_mwh: None,
            full_charged_capacity_mwh: None,
            estimated_health_pct: None,
            cycle_count: None,
            voltage_mv: None,
            status_message: "No system battery detected (desktop PC or battery removed).".into(),
        };
    }

    let wmi_extra = run_wmi_blocking(|| {
        let com = COMLibrary::new().map_err(|e| e.to_string())?;
        let mut device_name: Option<String> = None;
        let mut chemistry: Option<String> = None;
        let mut voltage_mv: Option<u64> = None;
        let mut design_cap: Option<u64> = None;
        let mut full_cap: Option<u64> = None;
        let mut cycle_count: Option<u64> = None;

        if let Ok(cim) = WMIConnection::new(com) {
            if let Ok(rows) = cim.raw_query::<HashMap<String, Variant>>(
                "SELECT Name, Chemistry, DesignVoltage FROM Win32_Battery",
            ) {
                if let Some(r) = rows.first() {
                    if let Some(Variant::String(s)) = r.get("Name") {
                        device_name = Some(s.clone());
                    }
                    if let Some(c) = variant_to_u64(r.get("Chemistry")) {
                        chemistry = Some(
                            match c {
                                3 => "Lead Acid",
                                4 => "Nickel Cadmium",
                                5 => "Nickel Metal Hydride",
                                6 => "Lithium-ion",
                                7 => "Zinc Air",
                                8 => "Lithium Polymer",
                                _ => "Other / Unknown",
                            }
                            .to_string(),
                        );
                    }
                    voltage_mv = variant_to_u64(r.get("DesignVoltage"));
                }
            }
        }

        if let Ok(root_wmi) = WMIConnection::with_namespace_path("root\\WMI", com) {
            if let Ok(rows) = root_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT DesignedCapacity FROM BatteryStaticData",
            ) {
                if let Some(r) = rows.first() {
                    design_cap = variant_to_u64(r.get("DesignedCapacity")).filter(|v| *v > 0);
                }
            }
            if let Ok(rows) = root_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT FullChargedCapacity FROM BatteryFullChargedCapacity",
            ) {
                if let Some(r) = rows.first() {
                    full_cap = variant_to_u64(r.get("FullChargedCapacity")).filter(|v| *v > 0);
                }
            }
            if let Ok(rows) = root_wmi.raw_query::<HashMap<String, Variant>>(
                "SELECT CycleCount FROM BatteryCycleCount",
            ) {
                if let Some(r) = rows.first() {
                    cycle_count = variant_to_u64(r.get("CycleCount")).filter(|v| *v > 0);
                }
            }
        }

        Ok((device_name, chemistry, voltage_mv, design_cap, full_cap, cycle_count))
    })
    .unwrap_or((None, None, None, None, None, None));

    let estimated_health_pct = match (wmi_extra.3, wmi_extra.4) {
        (Some(design), Some(full)) if design > 0 => {
            let pct = ((full as f64 / design as f64) * 1000.0).round() / 10.0;
            Some(pct.clamp(0.0, 120.0))
        }
        _ => None,
    };

    BatteryDetails {
        present: true,
        device_name: wmi_extra.0,
        chemistry: wmi_extra.1,
        charge_pct: summary.charge_pct,
        power_source: summary.power_source,
        charging_state: summary.charging_state,
        remaining_seconds: summary.remaining_seconds,
        design_capacity_mwh: wmi_extra.3,
        full_charged_capacity_mwh: wmi_extra.4,
        estimated_health_pct,
        cycle_count: wmi_extra.5,
        voltage_mv: wmi_extra.2,
        status_message: "Live Windows battery telemetry active.".into(),
    }
}

#[cfg(not(windows))]
pub fn get_battery_details() -> BatteryDetails {
    BatteryDetails {
        present: false,
        device_name: None,
        chemistry: None,
        charge_pct: None,
        power_source: "Unknown".into(),
        charging_state: "Unavailable".into(),
        remaining_seconds: None,
        design_capacity_mwh: None,
        full_charged_capacity_mwh: None,
        estimated_health_pct: None,
        cycle_count: None,
        voltage_mv: None,
        status_message: "Only supported on Windows.".into(),
    }
}

#[cfg(windows)]
pub fn generate_windows_battery_report(output_dir: Option<String>) -> Result<String, String> {
    let dir = output_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::var("LOCALAPPDATA")
                .map(|p| PathBuf::from(p).join("DiskPilot").join("reports"))
                .unwrap_or_else(|_| std::env::temp_dir())
        });
    let _ = std::fs::create_dir_all(&dir);
    let out_file = dir.join(format!(
        "battery-report-{}.html",
        chrono::Utc::now().format("%Y%m%d-%H%M%S")
    ));

    let output = std::process::Command::new("powercfg.exe")
        .args(["/batteryreport", "/output", &out_file.to_string_lossy()])
        .output()
        .map_err(|e| format!("Failed to invoke powercfg: {}", e))?;

    if !output.status.success() || !out_file.exists() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!(
            "Windows powercfg battery report is unavailable on this device ({} {})",
            stdout.trim(),
            stderr.trim()
        ));
    }
    Ok(out_file.to_string_lossy().to_string())
}

#[cfg(not(windows))]
pub fn generate_windows_battery_report(_output_dir: Option<String>) -> Result<String, String> {
    Err("Only supported on Windows".into())
}
