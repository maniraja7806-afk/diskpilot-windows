use crate::security::validate_network_host;
use crate::system::{run_wmi_blocking, LiveMonitorState};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAdapterInfo {
    pub description: String,
    pub mac_address: Option<String>,
    pub ipv4_addresses: Vec<String>,
    pub ipv6_addresses: Vec<String>,
    pub default_gateways: Vec<String>,
    pub dns_servers: Vec<String>,
    pub dhcp_enabled: bool,
    pub interface_index: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiDetails {
    pub connected: bool,
    pub ssid: Option<String>,
    pub signal_pct: Option<String>,
    pub radio_type: Option<String>,
    pub channel: Option<String>,
    pub receive_rate_mbps: Option<String>,
    pub transmit_rate_mbps: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkOverview {
    pub adapters: Vec<NetworkAdapterInfo>,
    pub wifi: Option<WifiDetails>,
    pub download_bps: u64,
    pub upload_bps: u64,
    pub total_received_bytes: u64,
    pub total_transmitted_bytes: u64,
    pub connection_status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticResult {
    pub tool: String,
    pub host: String,
    pub success: bool,
    pub output: String,
    pub packet_loss_pct: Option<f64>,
    pub avg_latency_ms: Option<f64>,
}

#[cfg(windows)]
fn read_wifi_details() -> Option<WifiDetails> {
    let output = std::process::Command::new("netsh.exe")
        .args(["wlan", "show", "interfaces"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    if text.to_ascii_lowercase().contains("there is no wireless interface") {
        return None;
    }

    let mut ssid = None;
    let mut signal = None;
    let mut radio = None;
    let mut channel = None;
    let mut rx = None;
    let mut tx = None;
    let mut connected = false;

    for line in text.lines() {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_string();
            if key == "state" && val.eq_ignore_ascii_case("connected") {
                connected = true;
            } else if key == "ssid" && !val.is_empty() {
                ssid = Some(val);
            } else if key == "signal" {
                signal = Some(val);
            } else if key == "radio type" {
                radio = Some(val);
            } else if key == "channel" {
                channel = Some(val);
            } else if key.starts_with("receive rate") {
                rx = Some(val);
            } else if key.starts_with("transmit rate") {
                tx = Some(val);
            }
        }
    }

    Some(WifiDetails {
        connected,
        ssid,
        signal_pct: signal,
        radio_type: radio,
        channel,
        receive_rate_mbps: rx,
        transmit_rate_mbps: tx,
    })
}

#[cfg(not(windows))]
fn read_wifi_details() -> Option<WifiDetails> {
    None
}

#[cfg(windows)]
fn read_wmi_adapters() -> Vec<NetworkAdapterInfo> {
    run_wmi_blocking(|| {
        use wmi::{COMLibrary, Variant, WMIConnection};
        let com = COMLibrary::new().map_err(|e| e.to_string())?;
        let wmi_con = WMIConnection::new(com).map_err(|e| e.to_string())?;
        let rows = wmi_con
            .raw_query::<HashMap<String, Variant>>(
                "SELECT Description, MACAddress, IPAddress, DefaultIPGateway, DNSServerSearchOrder, DHCPEnabled, InterfaceIndex FROM Win32_NetworkAdapterConfiguration WHERE IPEnabled = TRUE",
            )
            .map_err(|e| e.to_string())?;

        let mut adapters = Vec::new();
        for r in rows {
            let description = match r.get("Description") {
                Some(Variant::String(s)) => s.clone(),
                _ => "Network Adapter".into(),
            };
            let mac_address = match r.get("MACAddress") {
                Some(Variant::String(s)) => Some(s.clone()),
                _ => None,
            };
            let dhcp_enabled = matches!(r.get("DHCPEnabled"), Some(Variant::Bool(true)));
            let interface_index = match r.get("InterfaceIndex") {
                Some(Variant::UI4(n)) => Some(*n),
                _ => None,
            };

            let mut ipv4 = Vec::new();
            let mut ipv6 = Vec::new();
            if let Some(Variant::Array(arr)) = r.get("IPAddress") {
                for item in arr {
                    if let Variant::String(ip) = item {
                        if ip.contains(':') {
                            ipv6.push(ip.clone());
                        } else {
                            ipv4.push(ip.clone());
                        }
                    }
                }
            }

            let mut gateways = Vec::new();
            if let Some(Variant::Array(arr)) = r.get("DefaultIPGateway") {
                for item in arr {
                    if let Variant::String(g) = item {
                        gateways.push(g.clone());
                    }
                }
            }

            let mut dns = Vec::new();
            if let Some(Variant::Array(arr)) = r.get("DNSServerSearchOrder") {
                for item in arr {
                    if let Variant::String(d) = item {
                        dns.push(d.clone());
                    }
                }
            }

            adapters.push(NetworkAdapterInfo {
                description,
                mac_address,
                ipv4_addresses: ipv4,
                ipv6_addresses: ipv6,
                default_gateways: gateways,
                dns_servers: dns,
                dhcp_enabled,
                interface_index,
            });
        }
        Ok(adapters)
    })
    .unwrap_or_default()
}

#[cfg(not(windows))]
fn read_wmi_adapters() -> Vec<NetworkAdapterInfo> {
    Vec::new()
}

pub fn get_network_overview(state: &Arc<LiveMonitorState>) -> NetworkOverview {
    let adapters = read_wmi_adapters();
    let wifi = read_wifi_details();
    let snap = crate::system::collect_system_snapshot(state);
    let connected = !adapters.is_empty();

    NetworkOverview {
        adapters,
        wifi,
        download_bps: snap.network.download_bps,
        upload_bps: snap.network.upload_bps,
        total_received_bytes: snap.network.total_received_bytes,
        total_transmitted_bytes: snap.network.total_transmitted_bytes,
        connection_status: if connected {
            "Connected".into()
        } else {
            "Disconnected / No IP-enabled adapter".into()
        },
    }
}

/// Only executed when the user explicitly clicks "Lookup Public IP".
#[cfg(windows)]
pub fn lookup_public_ip_explicit() -> Result<String, String> {
    let out = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "(Invoke-RestMethod -Uri 'https://api.ipify.org?format=json' -TimeoutSec 6).ip",
        ])
        .output()
        .map_err(|e| format!("Failed to invoke lookup: {}", e))?;

    if !out.status.success() {
        return Err("Public IP lookup failed (offline or blocked)".into());
    }
    let ip = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if ip.is_empty() {
        Err("Empty public IP response".into())
    } else {
        Ok(ip)
    }
}

#[cfg(not(windows))]
pub fn lookup_public_ip_explicit() -> Result<String, String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn run_ping_diagnostic(host: &str) -> Result<DiagnosticResult, String> {
    let safe_host = validate_network_host(host).map_err(|e| e.to_string())?;
    let out = std::process::Command::new("ping.exe")
        .args(["-n", "4", &safe_host])
        .output()
        .map_err(|e| format!("Failed to run ping: {}", e))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();

    let packet_loss_pct = text
        .lines()
        .find(|l| l.contains('%') && l.to_ascii_lowercase().contains("loss"))
        .and_then(|l| {
            let before_pct = l.split('%').next()?;
            let num_str = before_pct.split('(').last()?.trim();
            num_str.parse::<f64>().ok()
        });

    let avg_latency_ms = text
        .lines()
        .find(|l| l.to_ascii_lowercase().contains("average ="))
        .and_then(|l| {
            let part = l.split("Average =").nth(1)?;
            part.trim().trim_end_matches("ms").trim().parse::<f64>().ok()
        });

    Ok(DiagnosticResult {
        tool: "ping".into(),
        host: safe_host,
        success: out.status.success(),
        output: text,
        packet_loss_pct,
        avg_latency_ms,
    })
}

#[cfg(not(windows))]
pub fn run_ping_diagnostic(_host: &str) -> Result<DiagnosticResult, String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn run_dns_diagnostic(host: &str) -> Result<DiagnosticResult, String> {
    let safe_host = validate_network_host(host).map_err(|e| e.to_string())?;
    let out = std::process::Command::new("nslookup.exe")
        .arg(&safe_host)
        .output()
        .map_err(|e| format!("Failed to run nslookup: {}", e))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();

    Ok(DiagnosticResult {
        tool: "dns".into(),
        host: safe_host,
        success: out.status.success(),
        output: text,
        packet_loss_pct: None,
        avg_latency_ms: None,
    })
}

#[cfg(not(windows))]
pub fn run_dns_diagnostic(_host: &str) -> Result<DiagnosticResult, String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn run_traceroute_diagnostic(host: &str) -> Result<DiagnosticResult, String> {
    let safe_host = validate_network_host(host).map_err(|e| e.to_string())?;
    let out = std::process::Command::new("tracert.exe")
        .args(["-d", "-h", "15", "-w", "1500", &safe_host])
        .output()
        .map_err(|e| format!("Failed to run tracert: {}", e))?;

    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();

    Ok(DiagnosticResult {
        tool: "traceroute".into(),
        host: safe_host,
        success: out.status.success(),
        output: text,
        packet_loss_pct: None,
        avg_latency_ms: None,
    })
}

#[cfg(not(windows))]
pub fn run_traceroute_diagnostic(_host: &str) -> Result<DiagnosticResult, String> {
    Err("Only supported on Windows".into())
}
