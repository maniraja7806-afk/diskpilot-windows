use crate::database::{save_cleanup_report, CleanupReportRecord};
use crate::security::is_protected_system_path;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupCandidate {
    pub id: String,
    pub category_id: String,
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_ms: Option<i64>,
    pub is_recycle_bin_virtual: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupCategory {
    pub id: String,
    pub name: String,
    pub description: String,
    pub safety_note: String,
    pub total_bytes: u64,
    pub file_count: u64,
    pub accessible: bool,
    pub items: Vec<CleanupCandidate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupScanResult {
    pub scanned_at: String,
    pub total_recoverable_bytes: u64,
    pub total_files: u64,
    pub locked_skipped_count: u64,
    pub categories: Vec<CleanupCategory>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupExecutionResult {
    pub report_id: String,
    pub dry_run: bool,
    pub files_processed: u64,
    pub recovered_bytes: u64,
    pub failed_count: u64,
    pub errors: Vec<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupProgressPayload {
    pub current_item: String,
    pub processed: u64,
    pub total: u64,
    pub recovered_bytes: u64,
}

fn is_file_locked(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    // Check if file can be opened with write access without modifying it
    OpenOptions::new().write(true).open(path).is_err()
}

fn collect_files_in_dir(
    dir: &Path,
    category_id: &str,
    max_depth: usize,
    min_age_days: Option<u64>,
    prefix_filter: Option<&str>,
    ext_filter: Option<&str>,
    locked_skipped: &mut u64,
    out: &mut Vec<CleanupCandidate>,
) {
    if !dir.exists() || !dir.is_dir() {
        return;
    }

    let mut stack = vec![(dir.to_path_buf(), 0usize)];
    let now = SystemTime::now();

    while let Some((cur, depth)) = stack.pop() {
        let Ok(rd) = fs::read_dir(&cur) else {
            continue;
        };
        for entry in rd.flatten() {
            let p = entry.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if depth < max_depth {
                    stack.push((p, depth + 1));
                }
                continue;
            }

            if is_protected_system_path(&p) {
                continue;
            }

            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();

            if let Some(pref) = prefix_filter {
                if !name.to_ascii_lowercase().starts_with(pref) {
                    continue;
                }
            }
            if let Some(ext) = ext_filter {
                let matches_ext = p
                    .extension()
                    .map(|e| e.to_string_lossy().eq_ignore_ascii_case(ext))
                    .unwrap_or(false);
                if !matches_ext {
                    continue;
                }
            }

            if let Some(days) = min_age_days {
                if let Ok(modified) = meta.modified() {
                    if let Ok(age) = now.duration_since(modified) {
                        if age < Duration::from_secs(days * 86400) {
                            continue;
                        }
                    }
                }
            }

            if is_file_locked(&p) {
                *locked_skipped += 1;
                continue;
            }

            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64);

            out.push(CleanupCandidate {
                id: Uuid::new_v4().to_string(),
                category_id: category_id.to_string(),
                name,
                path: p.to_string_lossy().to_string(),
                size_bytes: meta.len(),
                modified_ms,
                is_recycle_bin_virtual: false,
            });

            if out.len() >= 1500 {
                return;
            }
        }
    }
}

#[cfg(windows)]
fn query_recycle_bin_size() -> (u64, u64, bool) {
    use windows::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};
    let mut info = SHQUERYRBINFO::default();
    info.cbSize = std::mem::size_of::<SHQUERYRBINFO>() as u32;
    let ok = unsafe { SHQueryRecycleBinW(None, &mut info).is_ok() };
    if ok {
        (info.i64Size.max(0) as u64, info.i64NumItems.max(0) as u64, true)
    } else {
        (0, 0, false)
    }
}

#[cfg(not(windows))]
fn query_recycle_bin_size() -> (u64, u64, bool) {
    (0, 0, false)
}

#[cfg(windows)]
fn empty_windows_recycle_bin() -> Result<(), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::{SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND};
    let flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND;
    unsafe { SHEmptyRecycleBinW(HWND(std::ptr::null_mut()), None, flags) }
        .map_err(|e| format!("Failed to empty Recycle Bin: {}", e))
}

#[cfg(not(windows))]
fn empty_windows_recycle_bin() -> Result<(), String> {
    Err("Only supported on Windows".into())
}

pub fn scan_cleanup_candidates() -> CleanupScanResult {
    let mut locked_skipped: u64 = 0;
    let mut categories = Vec::new();

    let local_app = std::env::var("LOCALAPPDATA").map(PathBuf::from).ok();
    let app_data = std::env::var("APPDATA").map(PathBuf::from).ok();
    let temp_dir = std::env::temp_dir();

    // 1. User Temporary Files
    {
        let mut items = Vec::new();
        collect_files_in_dir(&temp_dir, "user_temp", 4, None, None, None, &mut locked_skipped, &mut items);
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "user_temp".into(),
            name: "User Temporary Files".into(),
            description: "Temporary scratch files created by user applications in %LOCALAPPDATA%\\Temp.".into(),
            safety_note: "Safe to remove. Files currently open or locked by running apps are automatically skipped.".into(),
            total_bytes,
            file_count,
            accessible: temp_dir.exists(),
            items,
        });
    }

    // 2. Windows Temp Files
    {
        let win_temp = PathBuf::from("C:\\Windows\\Temp");
        let mut items = Vec::new();
        let accessible = win_temp.exists() && fs::read_dir(&win_temp).is_ok();
        if accessible {
            collect_files_in_dir(&win_temp, "win_temp", 3, Some(1), None, None, &mut locked_skipped, &mut items);
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "win_temp".into(),
            name: "Windows Temp Folder".into(),
            description: "Temporary files stored in C:\\Windows\\Temp older than 24 hours.".into(),
            safety_note: "Only unlocked, non-system files accessible to your user account are included.".into(),
            total_bytes,
            file_count,
            accessible,
            items,
        });
    }

    // 3. Browser Caches
    {
        let mut items = Vec::new();
        let mut any_accessible = false;
        if let Some(ref la) = local_app {
            let browser_cache_dirs = [
                la.join("Microsoft\\Edge\\User Data\\Default\\Cache\\Cache_Data"),
                la.join("Microsoft\\Edge\\User Data\\Default\\Code Cache"),
                la.join("Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data"),
                la.join("Google\\Chrome\\User Data\\Default\\Code Cache"),
                la.join("BraveSoftware\\Brave-Browser\\User Data\\Default\\Cache\\Cache_Data"),
            ];
            for bdir in &browser_cache_dirs {
                if bdir.exists() && fs::read_dir(bdir).is_ok() {
                    any_accessible = true;
                    collect_files_in_dir(bdir, "browser_cache", 3, None, None, None, &mut locked_skipped, &mut items);
                }
            }
        }
        if let Some(ref la) = local_app {
            let ff_profiles = la.join("Mozilla\\Firefox\\Profiles");
            if let Ok(rd) = fs::read_dir(ff_profiles) {
                for prof in rd.flatten() {
                    let cdir = prof.path().join("cache2\\entries");
                    if cdir.exists() {
                        any_accessible = true;
                        collect_files_in_dir(&cdir, "browser_cache", 2, None, None, None, &mut locked_skipped, &mut items);
                    }
                }
            }
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "browser_cache".into(),
            name: "Browser Caches".into(),
            description: "Cached web assets from Edge, Chrome, Brave, and Firefox (bookmarks, passwords, and history are never touched).".into(),
            safety_note: "Safe to remove. Close open browsers first if cache files are locked.".into(),
            total_bytes,
            file_count,
            accessible: any_accessible,
            items,
        });
    }

    // 4. Thumbnail Cache
    {
        let mut items = Vec::new();
        let mut accessible = false;
        if let Some(ref la) = local_app {
            let explorer_dir = la.join("Microsoft\\Windows\\Explorer");
            if explorer_dir.exists() {
                accessible = true;
                collect_files_in_dir(
                    &explorer_dir,
                    "thumbnail_cache",
                    1,
                    None,
                    Some("thumbcache_"),
                    Some("db"),
                    &mut locked_skipped,
                    &mut items,
                );
            }
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "thumbnail_cache".into(),
            name: "Windows Thumbnail Cache".into(),
            description: "Cached Explorer thumbnail databases (thumbcache_*.db); Windows rebuilds them automatically when needed.".into(),
            safety_note: "Safe to clean. Active Explorer thumbnail files currently in use are skipped.".into(),
            total_bytes,
            file_count,
            accessible,
            items,
        });
    }

    // 5. Recycle Bin
    {
        let (rb_bytes, rb_count, rb_ok) = query_recycle_bin_size();
        let items = if rb_ok && (rb_bytes > 0 || rb_count > 0) {
            vec![CleanupCandidate {
                id: "recycle-bin-root".into(),
                category_id: "recycle_bin".into(),
                name: format!("Windows Recycle Bin ({} items)", rb_count),
                path: "$Recycle.Bin".into(),
                size_bytes: rb_bytes,
                modified_ms: None,
                is_recycle_bin_virtual: true,
            }]
        } else {
            Vec::new()
        };
        categories.push(CleanupCategory {
            id: "recycle_bin".into(),
            name: "Recycle Bin Contents".into(),
            description: "Files previously deleted to the Windows Recycle Bin across local drives.".into(),
            safety_note: "Emptying the Recycle Bin permanently removes already-trashed items after confirmation.".into(),
            total_bytes: rb_bytes,
            file_count: rb_count,
            accessible: rb_ok,
            items,
        });
    }

    // 6. Old Application Logs
    {
        let mut items = Vec::new();
        let mut accessible = false;
        for base_opt in [&local_app, &app_data] {
            if let Some(base) = base_opt {
                if base.exists() {
                    accessible = true;
                    collect_files_in_dir(base, "app_logs", 3, Some(7), None, Some("log"), &mut locked_skipped, &mut items);
                }
            }
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "app_logs".into(),
            name: "Old Application Logs".into(),
            description: "Diagnostic .log files older than 7 days inside user AppData directories.".into(),
            safety_note: "Safe to remove; only unlocked .log files older than 7 days are listed.".into(),
            total_bytes,
            file_count,
            accessible,
            items,
        });
    }

    // 7. Crash Dump Files
    {
        let mut items = Vec::new();
        let mut accessible = false;
        if let Some(ref la) = local_app {
            let crashes = la.join("CrashDumps");
            if crashes.exists() {
                accessible = true;
                collect_files_in_dir(&crashes, "crash_dumps", 2, None, None, Some("dmp"), &mut locked_skipped, &mut items);
            }
        }
        let minidump = PathBuf::from("C:\\Windows\\Minidump");
        if minidump.exists() && fs::read_dir(&minidump).is_ok() {
            accessible = true;
            collect_files_in_dir(&minidump, "crash_dumps", 1, None, None, Some("dmp"), &mut locked_skipped, &mut items);
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "crash_dumps".into(),
            name: "Crash Dump Files".into(),
            description: "Application and system crash memory dumps (.dmp) from CrashDumps and Minidump.".into(),
            safety_note: "Safe to clean if you no longer need crash diagnostics.".into(),
            total_bytes,
            file_count,
            accessible,
            items,
        });
    }

    // 8. Windows Update Download Cache
    {
        let wu = PathBuf::from("C:\\Windows\\SoftwareDistribution\\Download");
        let mut items = Vec::new();
        let accessible = wu.exists() && fs::read_dir(&wu).is_ok();
        if accessible {
            collect_files_in_dir(&wu, "update_cache", 2, Some(7), None, None, &mut locked_skipped, &mut items);
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        let file_count = items.len() as u64;
        categories.push(CleanupCategory {
            id: "update_cache".into(),
            name: "Windows Update Cache".into(),
            description: "Downloaded Windows Update packages older than 7 days in SoftwareDistribution\\Download.".into(),
            safety_note: "Optional system cache; may require elevated permissions and is skipped if locked by Windows Update.".into(),
            total_bytes,
            file_count,
            accessible,
            items,
        });
    }

    let total_recoverable_bytes = categories.iter().map(|c| c.total_bytes).sum();
    let total_files = categories.iter().map(|c| c.file_count).sum();

    CleanupScanResult {
        scanned_at: Utc::now().to_rfc3339(),
        total_recoverable_bytes,
        total_files,
        locked_skipped_count: locked_skipped,
        categories,
    }
}

pub fn execute_cleanup(
    items: Vec<CleanupCandidate>,
    dry_run: bool,
    use_recycle_bin: bool,
    app: Option<AppHandle>,
    db_conn: Option<&rusqlite::Connection>,
) -> CleanupExecutionResult {
    let report_id = Uuid::new_v4().to_string();
    let total = items.len() as u64;
    let mut processed = 0u64;
    let mut recovered_bytes = 0u64;
    let mut failed_count = 0u64;
    let mut errors = Vec::new();
    let mut cat_counts: std::collections::HashMap<String, u64> = std::collections::HashMap::new();

    for item in &items {
        processed += 1;
        *cat_counts.entry(item.category_id.clone()).or_insert(0) += item.size_bytes;

        if let Some(ref handle) = app {
            let _ = handle.emit(
                "cleanup-progress",
                CleanupProgressPayload {
                    current_item: item.path.clone(),
                    processed,
                    total,
                    recovered_bytes,
                },
            );
        }

        if dry_run {
            recovered_bytes = recovered_bytes.saturating_add(item.size_bytes);
            continue;
        }

        if item.is_recycle_bin_virtual {
            match empty_windows_recycle_bin() {
                Ok(_) => recovered_bytes = recovered_bytes.saturating_add(item.size_bytes),
                Err(e) => {
                    failed_count += 1;
                    errors.push(e);
                }
            }
            continue;
        }

        let p = PathBuf::from(&item.path);
        if is_protected_system_path(&p) {
            failed_count += 1;
            errors.push(format!("Blocked protected path: {}", item.path));
            continue;
        }
        if !p.exists() {
            continue;
        }
        if is_file_locked(&p) {
            failed_count += 1;
            errors.push(format!("Skipped file currently in use: {}", item.path));
            continue;
        }

        let res = if use_recycle_bin {
            trash::delete(&p).map_err(|e| e.to_string())
        } else {
            fs::remove_file(&p).map_err(|e| e.to_string())
        };

        match res {
            Ok(_) => recovered_bytes = recovered_bytes.saturating_add(item.size_bytes),
            Err(e) => {
                failed_count += 1;
                if errors.len() < 50 {
                    errors.push(format!("{}: {}", item.path, e));
                }
            }
        }
    }

    let created_at = Utc::now().to_rfc3339();
    if let Some(conn) = db_conn {
        let rec = CleanupReportRecord {
            id: report_id.clone(),
            created_at: created_at.clone(),
            dry_run,
            files_count: processed,
            recovered_bytes,
            failed_count,
            categories_json: serde_json::to_string(&cat_counts).unwrap_or_else(|_| "{}".into()),
            details_json: serde_json::to_string(&errors).unwrap_or_else(|_| "[]".into()),
        };
        let _ = save_cleanup_report(conn, &rec);
    }

    CleanupExecutionResult {
        report_id,
        dry_run,
        files_processed: processed,
        recovered_bytes,
        failed_count,
        errors,
        created_at,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleanup_dry_run_does_not_delete_test_file() {
        let tmp = std::env::temp_dir().join(format!("dp_clean_{}.tmp", Uuid::new_v4()));
        fs::write(&tmp, vec![7u8; 512]).unwrap();
        let candidate = CleanupCandidate {
            id: "c1".into(),
            category_id: "user_temp".into(),
            name: "test.tmp".into(),
            path: tmp.to_string_lossy().to_string(),
            size_bytes: 512,
            modified_ms: None,
            is_recycle_bin_virtual: false,
        };
        let res = execute_cleanup(vec![candidate], true, true, None, None);
        assert_eq!(res.recovered_bytes, 512);
        assert!(tmp.exists(), "Dry run must not delete files");
        let _ = fs::remove_file(tmp);
    }
}
