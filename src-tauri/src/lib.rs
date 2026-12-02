pub mod battery;
pub mod cleanup;
pub mod commands;
pub mod database;
pub mod hardware;
pub mod network;
pub mod processes;
pub mod scheduler;
pub mod security;
pub mod storage;
pub mod system;

use commands::AppState;
use database::{default_db_path, init_database};
use processes::ProcessMonitorState;
use std::sync::{Arc, Mutex};
use storage::ScanControl;
use system::LiveMonitorState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db_path = default_db_path();
    let conn = init_database(&db_path).expect("Failed to initialize DiskPilot SQLite database");

    let state = AppState {
        db: Arc::new(Mutex::new(conn)),
        live_monitor: Arc::new(LiveMonitorState::new()),
        process_monitor: Arc::new(ProcessMonitorState::new()),
        storage_scan_control: Arc::new(ScanControl::new()),
        large_scan_control: Arc::new(ScanControl::new()),
        duplicate_scan_control: Arc::new(ScanControl::new()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::get_system_snapshot,
            commands::get_drives,
            commands::start_storage_scan,
            commands::control_storage_scan,
            commands::get_saved_scans,
            commands::get_saved_scan_detail,
            commands::remove_saved_scan,
            commands::compare_scans,
            commands::find_large_files,
            commands::cancel_large_scan,
            commands::find_duplicate_files,
            commands::control_duplicate_scan,
            commands::list_explorer_dir,
            commands::preview_file,
            commands::create_folder,
            commands::rename_fs_entry,
            commands::copy_fs_entries,
            commands::move_fs_entries,
            commands::delete_fs_entries,
            commands::open_file_native,
            commands::open_in_explorer,
            commands::scan_cleanup,
            commands::run_cleanup,
            commands::get_cleanup_reports,
            commands::get_processes,
            commands::kill_process,
            commands::get_startup_items,
            commands::set_startup_item_enabled,
            commands::get_installed_apps,
            commands::uninstall_app,
            commands::launch_installed_app,
            commands::get_hardware_info,
            commands::get_storage_health,
            commands::get_battery_health,
            commands::create_battery_report,
            commands::get_network_info,
            commands::request_public_ip,
            commands::run_network_diagnostic,
            commands::get_alert_rules,
            commands::save_alert_rule,
            commands::get_alert_events,
            commands::clear_alert_notifications,
            commands::evaluate_system_alerts,
            commands::get_scheduled_scans,
            commands::save_scheduled_scan,
            commands::remove_scheduled_scan,
            commands::run_scheduled_scan_now,
            commands::get_schedule_history,
            commands::tick_scheduler,
            commands::save_app_settings,
            commands::load_app_settings,
            commands::get_default_reports_dir,
            commands::save_export_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DiskPilot");
}
