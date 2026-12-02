use crate::battery::{generate_windows_battery_report, get_battery_details, BatteryDetails};
use crate::cleanup::{
    execute_cleanup, scan_cleanup_candidates, CleanupCandidate, CleanupExecutionResult,
    CleanupScanResult,
};
use crate::database::{
    acknowledge_all_alerts, delete_scan_session, delete_scheduled_scan, get_scan_session,
    get_setting, list_alert_events, list_alert_rules, list_cleanup_reports, list_scan_sessions,
    list_schedule_history, list_scheduled_scans, save_setting, upsert_alert_rule,
    upsert_scheduled_scan, AlertEvent, AlertRule, CleanupReportRecord, SavedScanRecord,
    SavedScanSummary, ScheduleHistoryRecord, ScheduledScanRecord,
};
use crate::hardware::{
    collect_hardware_report, collect_storage_health, launch_application_from_location,
    launch_installed_app_uninstall, list_installed_applications, list_startup_entries,
    toggle_startup_entry, HardwareReport, InstalledApp, StartupEntry, StorageHealthDrive,
};
use crate::network::{
    get_network_overview, lookup_public_ip_explicit, run_dns_diagnostic, run_ping_diagnostic,
    run_traceroute_diagnostic, DiagnosticResult, NetworkOverview,
};
use crate::processes::{list_running_processes, terminate_process_by_pid, ProcessEntry, ProcessMonitorState};
use crate::scheduler::{
    check_due_schedules, compute_next_run, evaluate_alerts_against_snapshot,
    execute_scheduled_task, sync_windows_task_scheduler,
};
use crate::storage::{
    compare_saved_scans, copy_entries, create_directory, delete_entries, detect_windows_drives,
    execute_storage_scan, list_directory_entries, move_entries, open_in_windows_explorer,
    open_path_shell, read_file_preview, rename_entry, scan_duplicate_files, scan_large_files,
    DriveInfo, DuplicateScanResult, ExplorerEntry, FileEntrySummary, FilePreviewResult,
    ScanComparisonResult, ScanControl, StorageScanResult,
};
use crate::system::{collect_system_snapshot, LiveMonitorState, SystemSnapshot};
use chrono::Utc;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};
use uuid::Uuid;

pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub live_monitor: Arc<LiveMonitorState>,
    pub process_monitor: Arc<ProcessMonitorState>,
    pub storage_scan_control: Arc<ScanControl>,
    pub large_scan_control: Arc<ScanControl>,
    pub duplicate_scan_control: Arc<ScanControl>,
}

#[tauri::command]
pub async fn get_system_snapshot(state: State<'_, AppState>) -> Result<SystemSnapshot, String> {
    let mon = Arc::clone(&state.live_monitor);
    tokio::task::spawn_blocking(move || collect_system_snapshot(&mon))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_drives() -> Result<Vec<DriveInfo>, String> {
    tokio::task::spawn_blocking(detect_windows_drives)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn start_storage_scan(
    root_path: String,
    exclusions: Vec<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StorageScanResult, String> {
    let ctrl = Arc::clone(&state.storage_scan_control);
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let conn = db.lock().unwrap();
        execute_storage_scan(&root_path, exclusions, ctrl, Some(app), Some(&conn))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn control_storage_scan(action: String, state: State<'_, AppState>) -> Result<(), String> {
    match action.as_str() {
        "pause" => state.storage_scan_control.pause(),
        "resume" => state.storage_scan_control.resume(),
        "cancel" => state.storage_scan_control.cancel(),
        _ => return Err("Unknown scan control action".into()),
    }
    Ok(())
}

#[tauri::command]
pub fn get_saved_scans(state: State<'_, AppState>) -> Result<Vec<SavedScanSummary>, String> {
    let conn = state.db.lock().unwrap();
    list_scan_sessions(&conn)
}

#[tauri::command]
pub fn get_saved_scan_detail(id: String, state: State<'_, AppState>) -> Result<SavedScanRecord, String> {
    let conn = state.db.lock().unwrap();
    get_scan_session(&conn, &id)
}

#[tauri::command]
pub fn remove_saved_scan(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    delete_scan_session(&conn, &id)
}

#[tauri::command]
pub fn compare_scans(
    base_id: String,
    target_id: String,
    state: State<'_, AppState>,
) -> Result<ScanComparisonResult, String> {
    let conn = state.db.lock().unwrap();
    compare_saved_scans(&conn, &base_id, &target_id)
}

#[tauri::command]
pub async fn find_large_files(
    root_path: String,
    min_size_bytes: u64,
    exclusions: Vec<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<FileEntrySummary>, String> {
    let ctrl = Arc::clone(&state.large_scan_control);
    tokio::task::spawn_blocking(move || {
        scan_large_files(&root_path, min_size_bytes, exclusions, ctrl, Some(app))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_large_scan(state: State<'_, AppState>) {
    state.large_scan_control.cancel();
}

#[tauri::command]
pub async fn find_duplicate_files(
    root_path: String,
    min_size_bytes: u64,
    category_filter: Option<String>,
    quick_prefilter: bool,
    require_same_name: bool,
    exclusions: Vec<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DuplicateScanResult, String> {
    let ctrl = Arc::clone(&state.duplicate_scan_control);
    tokio::task::spawn_blocking(move || {
        scan_duplicate_files(
            &root_path,
            min_size_bytes,
            category_filter,
            quick_prefilter,
            require_same_name,
            exclusions,
            ctrl,
            Some(app),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn control_duplicate_scan(action: String, state: State<'_, AppState>) {
    match action.as_str() {
        "pause" => state.duplicate_scan_control.pause(),
        "resume" => state.duplicate_scan_control.resume(),
        "cancel" => state.duplicate_scan_control.cancel(),
        _ => {}
    }
}

#[tauri::command]
pub async fn list_explorer_dir(path: String) -> Result<Vec<ExplorerEntry>, String> {
    tokio::task::spawn_blocking(move || list_directory_entries(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn preview_file(path: String) -> Result<FilePreviewResult, String> {
    tokio::task::spawn_blocking(move || read_file_preview(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn create_folder(parent_path: String, folder_name: String) -> Result<String, String> {
    create_directory(&parent_path, &folder_name)
}

#[tauri::command]
pub fn rename_fs_entry(path: String, new_name: String) -> Result<String, String> {
    rename_entry(&path, &new_name)
}

#[tauri::command]
pub async fn copy_fs_entries(paths: Vec<String>, dest_dir: String) -> Result<u64, String> {
    tokio::task::spawn_blocking(move || copy_entries(paths, &dest_dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn move_fs_entries(paths: Vec<String>, dest_dir: String) -> Result<u64, String> {
    tokio::task::spawn_blocking(move || move_entries(paths, &dest_dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_fs_entries(paths: Vec<String>, permanent: bool) -> Result<u64, String> {
    tokio::task::spawn_blocking(move || delete_entries(paths, permanent))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_file_native(path: String) -> Result<(), String> {
    open_path_shell(&path)
}

#[tauri::command]
pub fn open_in_explorer(path: String) -> Result<(), String> {
    open_in_windows_explorer(&path)
}

#[tauri::command]
pub async fn scan_cleanup() -> Result<CleanupScanResult, String> {
    tokio::task::spawn_blocking(scan_cleanup_candidates)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_cleanup(
    items: Vec<CleanupCandidate>,
    dry_run: bool,
    use_recycle_bin: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CleanupExecutionResult, String> {
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let conn = db.lock().unwrap();
        execute_cleanup(items, dry_run, use_recycle_bin, Some(app), Some(&conn))
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_cleanup_reports(state: State<'_, AppState>) -> Result<Vec<CleanupReportRecord>, String> {
    let conn = state.db.lock().unwrap();
    list_cleanup_reports(&conn)
}

#[tauri::command]
pub async fn get_processes(state: State<'_, AppState>) -> Result<Vec<ProcessEntry>, String> {
    let pm = Arc::clone(&state.process_monitor);
    tokio::task::spawn_blocking(move || list_running_processes(&pm))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn kill_process(pid: u32, state: State<'_, AppState>) -> Result<(), String> {
    terminate_process_by_pid(&state.process_monitor, pid)
}

#[tauri::command]
pub async fn get_startup_items() -> Result<Vec<StartupEntry>, String> {
    tokio::task::spawn_blocking(list_startup_entries)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_startup_item_enabled(entry: StartupEntry, enable: bool) -> Result<(), String> {
    tokio::task::spawn_blocking(move || toggle_startup_entry(entry, enable))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_installed_apps() -> Result<Vec<InstalledApp>, String> {
    tokio::task::spawn_blocking(list_installed_applications)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn uninstall_app(uninstall_string: String) -> Result<(), String> {
    launch_installed_app_uninstall(&uninstall_string)
}

#[tauri::command]
pub fn launch_installed_app(install_location: String) -> Result<(), String> {
    launch_application_from_location(&install_location)
}

#[tauri::command]
pub async fn get_hardware_info() -> Result<HardwareReport, String> {
    tokio::task::spawn_blocking(collect_hardware_report)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_storage_health() -> Result<Vec<StorageHealthDrive>, String> {
    tokio::task::spawn_blocking(collect_storage_health)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_battery_health() -> Result<BatteryDetails, String> {
    tokio::task::spawn_blocking(get_battery_details)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_battery_report(output_dir: Option<String>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || generate_windows_battery_report(output_dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_network_info(state: State<'_, AppState>) -> Result<NetworkOverview, String> {
    let mon = Arc::clone(&state.live_monitor);
    tokio::task::spawn_blocking(move || get_network_overview(&mon))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn request_public_ip() -> Result<String, String> {
    tokio::task::spawn_blocking(lookup_public_ip_explicit)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn run_network_diagnostic(tool: String, host: String) -> Result<DiagnosticResult, String> {
    tokio::task::spawn_blocking(move || match tool.as_str() {
        "ping" => run_ping_diagnostic(&host),
        "dns" => run_dns_diagnostic(&host),
        "traceroute" => run_traceroute_diagnostic(&host),
        _ => Err("Unknown diagnostic tool".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_alert_rules(state: State<'_, AppState>) -> Result<Vec<AlertRule>, String> {
    let conn = state.db.lock().unwrap();
    list_alert_rules(&conn)
}

#[tauri::command]
pub fn save_alert_rule(rule: AlertRule, state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    upsert_alert_rule(&conn, &rule)
}

#[tauri::command]
pub fn get_alert_events(state: State<'_, AppState>) -> Result<Vec<AlertEvent>, String> {
    let conn = state.db.lock().unwrap();
    list_alert_events(&conn)
}

#[tauri::command]
pub fn clear_alert_notifications(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    acknowledge_all_alerts(&conn)
}

#[tauri::command]
pub async fn evaluate_system_alerts(state: State<'_, AppState>) -> Result<Vec<AlertEvent>, String> {
    let mon = Arc::clone(&state.live_monitor);
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let snap = collect_system_snapshot(&mon);
        evaluate_alerts_against_snapshot(&db, &snap)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_scheduled_scans(state: State<'_, AppState>) -> Result<Vec<ScheduledScanRecord>, String> {
    let conn = state.db.lock().unwrap();
    list_scheduled_scans(&conn)
}

#[tauri::command]
pub fn save_scheduled_scan(
    mut schedule: ScheduledScanRecord,
    state: State<'_, AppState>,
) -> Result<ScheduledScanRecord, String> {
    if schedule.id.trim().is_empty() {
        schedule.id = Uuid::new_v4().to_string();
        schedule.created_at = Utc::now().to_rfc3339();
    }
    schedule.next_run_at = compute_next_run(
        &schedule.frequency,
        &schedule.time_of_day,
        schedule.day_of_week,
        schedule.day_of_month,
    );
    sync_windows_task_scheduler(&schedule)?;
    let conn = state.db.lock().unwrap();
    upsert_scheduled_scan(&conn, &schedule)?;
    Ok(schedule)
}

#[tauri::command]
pub fn remove_scheduled_scan(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let dummy = ScheduledScanRecord {
        id: id.clone(),
        name: String::new(),
        task_type: String::new(),
        target_path: String::new(),
        frequency: "daily".into(),
        time_of_day: "09:00".into(),
        day_of_week: None,
        day_of_month: None,
        enabled: false,
        next_run_at: String::new(),
        last_run_at: None,
        last_status: None,
        windows_task_registered: false,
        created_at: String::new(),
    };
    let _ = sync_windows_task_scheduler(&dummy);
    let conn = state.db.lock().unwrap();
    delete_scheduled_scan(&conn, &id)
}

#[tauri::command]
pub async fn run_scheduled_scan_now(
    schedule: ScheduledScanRecord,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || execute_scheduled_task(&db, &schedule))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_schedule_history(state: State<'_, AppState>) -> Result<Vec<ScheduleHistoryRecord>, String> {
    let conn = state.db.lock().unwrap();
    list_schedule_history(&conn)
}

#[tauri::command]
pub async fn tick_scheduler(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let db = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || check_due_schedules(&db))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_app_settings(settings_json: String, state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    save_setting(&conn, "user_preferences", &settings_json)
}

#[tauri::command]
pub fn load_app_settings(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let conn = state.db.lock().unwrap();
    get_setting(&conn, "user_preferences")
}

#[tauri::command]
pub fn get_default_reports_dir() -> String {
    let dir = std::env::var("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Documents").join("DiskPilot Reports"))
        .unwrap_or_else(|_| std::env::temp_dir().join("DiskPilot Reports"));
    let _ = std::fs::create_dir_all(&dir);
    dir.to_string_lossy().to_string()
}

#[tauri::command]
pub fn save_export_file(
    directory: String,
    filename: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let clean_name: String = filename
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    if clean_name.is_empty() {
        return Err("Invalid filename".into());
    }
    let dir = if directory.trim().is_empty() {
        PathBuf::from(get_default_reports_dir())
    } else {
        PathBuf::from(directory.trim())
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(clean_name);
    std::fs::write(&target, bytes).map_err(|e| format!("Failed to write report: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}
