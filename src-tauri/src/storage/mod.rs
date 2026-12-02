use crate::database::{get_scan_session, save_scan_session, SavedScanRecord, SavedScanSummary};
use crate::security::{is_protected_system_path, move_to_recycle_bin, sanitize_input_path, validate_existing_path};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::fs::MetadataExt;

pub struct ScanControl {
    pub paused: AtomicBool,
    pub cancelled: AtomicBool,
    pause_mu: Mutex<()>,
    pause_cv: Condvar,
}

impl ScanControl {
    pub fn new() -> Self {
        Self {
            paused: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            pause_mu: Mutex::new(()),
            pause_cv: Condvar::new(),
        }
    }

    pub fn reset(&self) {
        self.paused.store(false, Ordering::SeqCst);
        self.cancelled.store(false, Ordering::SeqCst);
        self.pause_cv.notify_all();
    }

    pub fn pause(&self) {
        self.paused.store(true, Ordering::SeqCst);
    }

    pub fn resume(&self) {
        self.paused.store(false, Ordering::SeqCst);
        self.pause_cv.notify_all();
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        self.paused.store(false, Ordering::SeqCst);
        self.pause_cv.notify_all();
    }

    /// Blocks while paused; returns `false` if cancelled.
    pub fn check_continue(&self) -> bool {
        if self.cancelled.load(Ordering::Relaxed) {
            return false;
        }
        if self.paused.load(Ordering::Relaxed) {
            let guard = self.pause_mu.lock().unwrap();
            let _g = self
                .pause_cv
                .wait_while(guard, |_| {
                    self.paused.load(Ordering::Relaxed) && !self.cancelled.load(Ordering::Relaxed)
                })
                .unwrap();
        }
        !self.cancelled.load(Ordering::Relaxed)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub letter: String,
    pub path: String,
    pub label: String,
    pub file_system: String,
    pub drive_type: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
    pub utilization_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNode {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub is_dir: bool,
    pub children: Vec<FolderNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionStat {
    pub extension: String,
    pub category: String,
    pub total_size: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntrySummary {
    pub name: String,
    pub path: String,
    pub parent_dir: String,
    pub extension: String,
    pub size: u64,
    pub modified_ms: Option<i64>,
    pub accessed_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageScanResult {
    pub scan_id: String,
    pub root_path: String,
    pub total_size: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub inaccessible_count: u64,
    pub inaccessible_paths: Vec<String>,
    pub duration_ms: u64,
    pub status: String,
    pub created_at: String,
    pub root_node: FolderNode,
    pub top_folders: Vec<FileEntrySummary>,
    pub top_files: Vec<FileEntrySummary>,
    pub extensions: Vec<ExtensionStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressPayload {
    pub kind: String,
    pub current_path: String,
    pub scanned_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub inaccessible_count: u64,
    pub paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanComparisonResult {
    pub base_scan: SavedScanSummary,
    pub target_scan: SavedScanSummary,
    pub size_delta_bytes: i64,
    pub file_count_delta: i64,
    pub folder_count_delta: i64,
    pub category_deltas: Vec<CategoryDelta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDelta {
    pub category: String,
    pub base_bytes: u64,
    pub target_bytes: u64,
    pub delta_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateFileEntry {
    pub name: String,
    pub path: String,
    pub parent_dir: String,
    pub extension: String,
    pub size: u64,
    pub modified_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub id: String,
    pub hash: String,
    pub file_size: u64,
    pub reclaimable_bytes: u64,
    pub category: String,
    pub match_reason: String,
    pub files: Vec<DuplicateFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateScanResult {
    pub root_path: String,
    pub scanned_files: u64,
    pub candidate_files: u64,
    pub hashed_files: u64,
    pub total_reclaimable_bytes: u64,
    pub inaccessible_count: u64,
    pub duration_ms: u64,
    pub status: String,
    pub groups: Vec<DuplicateGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplorerEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub extension: String,
    pub category: String,
    pub modified_ms: Option<i64>,
    pub created_ms: Option<i64>,
    pub is_readonly: bool,
    pub is_hidden: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreviewResult {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub category: String,
    pub size: u64,
    pub modified_ms: Option<i64>,
    pub created_ms: Option<i64>,
    pub preview_type: String, // "image" | "text" | "metadata"
    pub text_content: Option<String>,
    pub image_data_uri: Option<String>,
    pub truncated: bool,
}

pub fn classify_extension(ext: &str) -> &'static str {
    let e = ext.trim_start_matches('.').to_ascii_lowercase();
    match e.as_str() {
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "flv" | "webm" | "m4v" | "mpg" | "mpeg" => "Videos",
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "wma" | "m4a" | "opus" => "Audio",
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "svg" | "ico" | "tiff" | "heic" | "raw" => "Images",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf" | "csv" | "odt" => "Documents",
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" => "Archives",
        "exe" | "msi" | "dll" | "sys" | "bat" | "cmd" | "ps1" | "appx" | "msix" => "Programs & System",
        "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "java" | "c" | "cpp" | "h" | "cs" | "go" | "json" | "yaml" | "yml" | "toml" | "xml" | "html" | "css" => "Code & Config",
        _ => "Other",
    }
}

fn system_time_to_ms(st: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

fn is_reparse_point(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        return (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
    }
    #[cfg(not(windows))]
    false
}

fn is_hidden_attr(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x0002;
        return (meta.file_attributes() & FILE_ATTRIBUTE_HIDDEN) != 0;
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

fn is_excluded(path: &Path, exclusions: &[String]) -> bool {
    if exclusions.is_empty() {
        return false;
    }
    let norm = path.to_string_lossy().to_ascii_lowercase();
    exclusions.iter().any(|ex| {
        let e = ex.trim().to_ascii_lowercase();
        !e.is_empty() && (norm == e || norm.starts_with(&format!("{}\\", e)))
    })
}

#[cfg(windows)]
pub fn detect_windows_drives() -> Vec<DriveInfo> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    };

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for i in 0..26u32 {
        if (mask & (1 << i)) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        let root = format!("{}:\\", letter);
        let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
        let dtype_code = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
        let drive_type = match dtype_code {
            2 => "Removable",
            3 => "Fixed",
            4 => "Network",
            5 => "CD-ROM",
            6 => "RAM Disk",
            _ => "Unknown",
        }
        .to_string();

        let mut vol_name = [0u16; 260];
        let mut fs_name = [0u16; 64];
        let vol_ok = unsafe {
            GetVolumeInformationW(
                PCWSTR(wide.as_ptr()),
                Some(&mut vol_name),
                None,
                None,
                None,
                Some(&mut fs_name),
            )
            .is_ok()
        };

        let label = if vol_ok {
            let len = vol_name.iter().position(|&c| c == 0).unwrap_or(vol_name.len());
            String::from_utf16_lossy(&vol_name[..len])
        } else {
            String::new()
        };
        let file_system = if vol_ok {
            let len = fs_name.iter().position(|&c| c == 0).unwrap_or(fs_name.len());
            String::from_utf16_lossy(&fs_name[..len])
        } else {
            "Unavailable".into()
        };

        let mut free_avail: u64 = 0;
        let mut total_bytes: u64 = 0;
        let mut total_free: u64 = 0;
        let space_ok = unsafe {
            GetDiskFreeSpaceExW(
                PCWSTR(wide.as_ptr()),
                Some(&mut free_avail),
                Some(&mut total_bytes),
                Some(&mut total_free),
            )
            .is_ok()
        };

        if !space_ok && dtype_code == 5 {
            continue; // Empty optical drive
        }

        let used_bytes = total_bytes.saturating_sub(total_free);
        let util = if total_bytes > 0 {
            ((used_bytes as f64 / total_bytes as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };

        drives.push(DriveInfo {
            letter: format!("{}:", letter),
            path: root,
            label: if label.is_empty() {
                format!("Local Disk ({}:)", letter)
            } else {
                label
            },
            file_system,
            drive_type,
            total_bytes,
            free_bytes: total_free,
            used_bytes,
            utilization_pct: util,
        });
    }
    drives
}

#[cfg(not(windows))]
pub fn detect_windows_drives() -> Vec<DriveInfo> {
    Vec::new()
}

struct ScanAccumulator {
    total_size: u64,
    file_count: u64,
    folder_count: u64,
    inaccessible_count: u64,
    inaccessible_paths: Vec<String>,
    ext_map: HashMap<String, (u64, u64)>,
    top_files: Vec<FileEntrySummary>,
    top_folders: Vec<FileEntrySummary>,
    visited_dirs: HashSet<String>,
    last_emit: Instant,
}

impl ScanAccumulator {
    fn push_top_file(&mut self, entry: FileEntrySummary) {
        if self.top_files.len() < 150 {
            self.top_files.push(entry);
            if self.top_files.len() == 150 {
                self.top_files.sort_by(|a, b| b.size.cmp(&a.size));
            }
        } else if let Some(last) = self.top_files.last() {
            if entry.size > last.size {
                self.top_files.pop();
                self.top_files.push(entry);
                self.top_files.sort_by(|a, b| b.size.cmp(&a.size));
            }
        }
    }

    fn push_top_folder(&mut self, entry: FileEntrySummary) {
        if self.top_folders.len() < 100 {
            self.top_folders.push(entry);
            if self.top_folders.len() == 100 {
                self.top_folders.sort_by(|a, b| b.size.cmp(&a.size));
            }
        } else if let Some(last) = self.top_folders.last() {
            if entry.size > last.size {
                self.top_folders.pop();
                self.top_folders.push(entry);
                self.top_folders.sort_by(|a, b| b.size.cmp(&a.size));
            }
        }
    }
}

fn scan_dir_recursive(
    path: &Path,
    depth: usize,
    max_tree_depth: usize,
    exclusions: &[String],
    control: &ScanControl,
    acc: &mut ScanAccumulator,
    app: Option<&AppHandle>,
) -> FolderNode {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let path_str = path.to_string_lossy().to_string();

    let mut node = FolderNode {
        name,
        path: path_str.clone(),
        size: 0,
        file_count: 0,
        folder_count: 0,
        is_dir: true,
        children: Vec::new(),
    };

    if !control.check_continue() || is_excluded(path, exclusions) {
        return node;
    }

    // Prevent duplicate traversal of canonical paths
    let canon_key = path.to_string_lossy().to_ascii_lowercase();
    if !acc.visited_dirs.insert(canon_key) {
        return node;
    }

    let entries = match fs::read_dir(path) {
        Ok(rd) => rd,
        Err(err) => {
            acc.inaccessible_count += 1;
            if acc.inaccessible_paths.len() < 100 {
                acc.inaccessible_paths.push(format!("{} ({})", path_str, err));
            }
            return node;
        }
    };

    let mut raw_children: Vec<FolderNode> = Vec::new();

    for item in entries {
        if !control.check_continue() {
            break;
        }
        let entry = match item {
            Ok(e) => e,
            Err(_) => {
                acc.inaccessible_count += 1;
                continue;
            }
        };

        let child_path = entry.path();
        if is_excluded(&child_path, exclusions) {
            continue;
        }

        let meta = match fs::symlink_metadata(&child_path) {
            Ok(m) => m,
            Err(err) => {
                acc.inaccessible_count += 1;
                if acc.inaccessible_paths.len() < 100 {
                    acc.inaccessible_paths
                        .push(format!("{} ({})", child_path.display(), err));
                }
                continue;
            }
        };

        // Never follow junctions/symlinks to prevent infinite recursion & double-counting
        if is_reparse_point(&meta) {
            continue;
        }

        if meta.is_dir() {
            acc.folder_count += 1;
            node.folder_count += 1;
            let child_node = scan_dir_recursive(
                &child_path,
                depth + 1,
                max_tree_depth,
                exclusions,
                control,
                acc,
                app,
            );
            node.size = node.size.saturating_add(child_node.size);
            node.file_count = node.file_count.saturating_add(child_node.file_count);
            node.folder_count = node.folder_count.saturating_add(child_node.folder_count);

            if depth > 0 && child_node.size > 0 {
                acc.push_top_folder(FileEntrySummary {
                    name: child_node.name.clone(),
                    path: child_node.path.clone(),
                    parent_dir: path_str.clone(),
                    extension: "Folder".into(),
                    size: child_node.size,
                    modified_ms: system_time_to_ms(meta.modified()),
                    accessed_ms: system_time_to_ms(meta.accessed()),
                });
            }

            if depth < max_tree_depth {
                raw_children.push(child_node);
            }
        } else {
            let fsize = meta.len();
            acc.total_size = acc.total_size.saturating_add(fsize);
            acc.file_count += 1;
            node.size = node.size.saturating_add(fsize);
            node.file_count += 1;

            let ext = child_path
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_ascii_lowercase()))
                .unwrap_or_else(|| "(no ext)".into());
            let entry_stat = acc.ext_map.entry(ext.clone()).or_insert((0, 0));
            entry_stat.0 = entry_stat.0.saturating_add(fsize);
            entry_stat.1 += 1;

            let fname = child_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();

            acc.push_top_file(FileEntrySummary {
                name: fname.clone(),
                path: child_path.to_string_lossy().to_string(),
                parent_dir: path_str.clone(),
                extension: ext,
                size: fsize,
                modified_ms: system_time_to_ms(meta.modified()),
                accessed_ms: system_time_to_ms(meta.accessed()),
            });

            if depth < max_tree_depth && fsize > 0 {
                raw_children.push(FolderNode {
                    name: fname,
                    path: child_path.to_string_lossy().to_string(),
                    size: fsize,
                    file_count: 1,
                    folder_count: 0,
                    is_dir: false,
                    children: Vec::new(),
                });
            }
        }

        if let Some(app_handle) = app {
            if acc.last_emit.elapsed().as_millis() >= 150 {
                acc.last_emit = Instant::now();
                let _ = app_handle.emit(
                    "storage-scan-progress",
                    ScanProgressPayload {
                        kind: "storage".into(),
                        current_path: child_path.to_string_lossy().to_string(),
                        scanned_bytes: acc.total_size,
                        file_count: acc.file_count,
                        folder_count: acc.folder_count,
                        inaccessible_count: acc.inaccessible_count,
                        paused: control.paused.load(Ordering::Relaxed),
                    },
                );
            }
        }
    }

    if depth < max_tree_depth {
        raw_children.sort_by(|a, b| b.size.cmp(&a.size));
        if raw_children.len() > 28 {
            let keep: Vec<FolderNode> = raw_children.drain(..28).collect();
            let other_size: u64 = raw_children.iter().map(|c| c.size).sum();
            let other_files: u64 = raw_children.iter().map(|c| c.file_count).sum();
            let other_folders: u64 = raw_children.iter().map(|c| c.folder_count).sum();
            node.children = keep;
            if other_size > 0 {
                node.children.push(FolderNode {
                    name: format!("Other ({} items)", raw_children.len()),
                    path: path_str,
                    size: other_size,
                    file_count: other_files,
                    folder_count: other_folders,
                    is_dir: true,
                    children: Vec::new(),
                });
            }
        } else {
            node.children = raw_children;
        }
    }

    node
}

pub fn execute_storage_scan(
    root_path: &str,
    exclusions: Vec<String>,
    control: Arc<ScanControl>,
    app: Option<AppHandle>,
    db_conn: Option<&rusqlite::Connection>,
) -> Result<StorageScanResult, String> {
    let valid_root = validate_existing_path(root_path).map_err(|e| e.to_string())?;
    control.reset();
    let start = Instant::now();

    let mut acc = ScanAccumulator {
        total_size: 0,
        file_count: 0,
        folder_count: 0,
        inaccessible_count: 0,
        inaccessible_paths: Vec::new(),
        ext_map: HashMap::new(),
        top_files: Vec::new(),
        top_folders: Vec::new(),
        visited_dirs: HashSet::new(),
        last_emit: Instant::now(),
    };

    let root_node = scan_dir_recursive(&valid_root, 0, 5, &exclusions, &control, &mut acc, app.as_ref());

    let cancelled = control.cancelled.load(Ordering::Relaxed);
    let status = if cancelled {
        "cancelled".to_string()
    } else if acc.inaccessible_count > 0 {
        "completed_with_inaccessible".to_string()
    } else {
        "completed".to_string()
    };

    acc.top_files.sort_by(|a, b| b.size.cmp(&a.size));
    acc.top_folders.sort_by(|a, b| b.size.cmp(&a.size));

    let mut extensions: Vec<ExtensionStat> = acc
        .ext_map
        .into_iter()
        .map(|(ext, (sz, cnt))| ExtensionStat {
            category: classify_extension(&ext).to_string(),
            extension: ext,
            total_size: sz,
            file_count: cnt,
        })
        .collect();
    extensions.sort_by(|a, b| b.total_size.cmp(&a.total_size));
    extensions.truncate(120);

    let result = StorageScanResult {
        scan_id: Uuid::new_v4().to_string(),
        root_path: valid_root.to_string_lossy().to_string(),
        total_size: acc.total_size,
        file_count: acc.file_count,
        folder_count: acc.folder_count,
        inaccessible_count: acc.inaccessible_count,
        inaccessible_paths: acc.inaccessible_paths,
        duration_ms: start.elapsed().as_millis() as u64,
        status: status.clone(),
        created_at: Utc::now().to_rfc3339(),
        root_node,
        top_folders: acc.top_folders,
        top_files: acc.top_files,
        extensions,
    };

    if let Some(conn) = db_conn {
        if !cancelled {
            let saved = SavedScanRecord {
                summary: SavedScanSummary {
                    id: result.scan_id.clone(),
                    root_path: result.root_path.clone(),
                    total_size: result.total_size,
                    file_count: result.file_count,
                    folder_count: result.folder_count,
                    inaccessible_count: result.inaccessible_count,
                    duration_ms: result.duration_ms,
                    status: result.status.clone(),
                    created_at: result.created_at.clone(),
                },
                tree_json: serde_json::to_string(&result.root_node).unwrap_or_else(|_| "{}".into()),
                extensions_json: serde_json::to_string(&result.extensions).unwrap_or_else(|_| "[]".into()),
                top_files_json: serde_json::to_string(&result.top_files).unwrap_or_else(|_| "[]".into()),
            };
            let _ = save_scan_session(conn, &saved);
        }
    }

    Ok(result)
}

pub fn compare_saved_scans(
    conn: &rusqlite::Connection,
    base_id: &str,
    target_id: &str,
) -> Result<ScanComparisonResult, String> {
    let base = get_scan_session(conn, base_id)?;
    let target = get_scan_session(conn, target_id)?;

    let base_exts: Vec<ExtensionStat> = serde_json::from_str(&base.extensions_json).unwrap_or_default();
    let target_exts: Vec<ExtensionStat> = serde_json::from_str(&target.extensions_json).unwrap_or_default();

    let mut base_cats: HashMap<String, u64> = HashMap::new();
    for e in base_exts {
        *base_cats.entry(e.category).or_insert(0) += e.total_size;
    }
    let mut target_cats: HashMap<String, u64> = HashMap::new();
    for e in target_exts {
        *target_cats.entry(e.category).or_insert(0) += e.total_size;
    }

    let mut all_cats: HashSet<String> = base_cats.keys().cloned().collect();
    all_cats.extend(target_cats.keys().cloned());

    let mut deltas: Vec<CategoryDelta> = all_cats
        .into_iter()
        .map(|cat| {
            let b = *base_cats.get(&cat).unwrap_or(&0);
            let t = *target_cats.get(&cat).unwrap_or(&0);
            CategoryDelta {
                category: cat,
                base_bytes: b,
                target_bytes: t,
                delta_bytes: (t as i64) - (b as i64),
            }
        })
        .collect();
    deltas.sort_by(|a, b| b.delta_bytes.abs().cmp(&a.delta_bytes.abs()));

    Ok(ScanComparisonResult {
        size_delta_bytes: (target.summary.total_size as i64) - (base.summary.total_size as i64),
        file_count_delta: (target.summary.file_count as i64) - (base.summary.file_count as i64),
        folder_count_delta: (target.summary.folder_count as i64) - (base.summary.folder_count as i64),
        base_scan: base.summary,
        target_scan: target.summary,
        category_deltas: deltas,
    })
}

pub fn scan_large_files(
    root_path: &str,
    min_size_bytes: u64,
    exclusions: Vec<String>,
    control: Arc<ScanControl>,
    app: Option<AppHandle>,
) -> Result<Vec<FileEntrySummary>, String> {
    let valid_root = validate_existing_path(root_path).map_err(|e| e.to_string())?;
    control.reset();

    let mut results = Vec::new();
    let mut stack = vec![valid_root];
    let mut visited = HashSet::new();
    let mut scanned_files: u64 = 0;
    let mut scanned_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(dir) = stack.pop() {
        if !control.check_continue() {
            break;
        }
        if is_excluded(&dir, &exclusions) {
            continue;
        }
        let key = dir.to_string_lossy().to_ascii_lowercase();
        if !visited.insert(key) {
            continue;
        }

        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };

        for item in entries.flatten() {
            if !control.check_continue() {
                break;
            }
            let p = item.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if is_reparse_point(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(p);
            } else {
                let sz = meta.len();
                scanned_files += 1;
                scanned_bytes = scanned_bytes.saturating_add(sz);
                if sz >= min_size_bytes {
                    let ext = p
                        .extension()
                        .map(|e| format!(".{}", e.to_string_lossy().to_ascii_lowercase()))
                        .unwrap_or_else(|| "(no ext)".into());
                    results.push(FileEntrySummary {
                        name: p
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_default(),
                        path: p.to_string_lossy().to_string(),
                        parent_dir: dir.to_string_lossy().to_string(),
                        extension: ext,
                        size: sz,
                        modified_ms: system_time_to_ms(meta.modified()),
                        accessed_ms: system_time_to_ms(meta.accessed()),
                    });
                }

                if let Some(ref handle) = app {
                    if last_emit.elapsed().as_millis() >= 150 {
                        last_emit = Instant::now();
                        let _ = handle.emit(
                            "large-scan-progress",
                            ScanProgressPayload {
                                kind: "large".into(),
                                current_path: p.to_string_lossy().to_string(),
                                scanned_bytes,
                                file_count: scanned_files,
                                folder_count: visited.len() as u64,
                                inaccessible_count: 0,
                                paused: false,
                            },
                        );
                    }
                }
            }
        }
    }

    results.sort_by(|a, b| b.size.cmp(&a.size));
    Ok(results)
}

/// Fast partial fingerprint: first 64KB + last 64KB to reject non-duplicates quickly.
fn compute_quick_hash(path: &Path, len: u64) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 65536];
    let n = file.read(&mut buf)?;
    hasher.update(&buf[..n]);

    if len > 131072 {
        file.seek(SeekFrom::End(-65536))?;
        let n2 = file.read(&mut buf)?;
        hasher.update(&buf[..n2]);
    }
    hasher.update(len.to_le_bytes());
    Ok(hex::encode(hasher.finalize()))
}

/// Streaming full SHA-256 hash using a fixed 64KB buffer (never loads full file into RAM).
pub fn compute_full_sha256(path: &Path, control: Option<&ScanControl>) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        if let Some(ctrl) = control {
            if !ctrl.check_continue() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "Scan cancelled",
                ));
            }
        }
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn scan_duplicate_files(
    root_path: &str,
    min_size_bytes: u64,
    category_filter: Option<String>,
    quick_prefilter: bool,
    require_same_name: bool,
    exclusions: Vec<String>,
    control: Arc<ScanControl>,
    app: Option<AppHandle>,
) -> Result<DuplicateScanResult, String> {
    let valid_root = validate_existing_path(root_path).map_err(|e| e.to_string())?;
    control.reset();
    let start = Instant::now();

    let mut stack = vec![valid_root.clone()];
    let mut visited = HashSet::new();
    let mut by_size: HashMap<u64, Vec<DuplicateFileEntry>> = HashMap::new();
    let mut scanned_files: u64 = 0;
    let mut inaccessible_count: u64 = 0;
    let mut last_emit = Instant::now();

    let cat_filter_norm = category_filter
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("All"));

    while let Some(dir) = stack.pop() {
        if !control.check_continue() {
            break;
        }
        if is_excluded(&dir, &exclusions) {
            continue;
        }
        let key = dir.to_string_lossy().to_ascii_lowercase();
        if !visited.insert(key) {
            continue;
        }

        let Ok(entries) = fs::read_dir(&dir) else {
            inaccessible_count += 1;
            continue;
        };

        for item in entries.flatten() {
            if !control.check_continue() {
                break;
            }
            let p = item.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                inaccessible_count += 1;
                continue;
            };
            if is_reparse_point(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(p);
                continue;
            }

            scanned_files += 1;
            let sz = meta.len();
            if sz < min_size_bytes || sz == 0 {
                continue;
            }

            let ext = p
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_ascii_lowercase()))
                .unwrap_or_else(|| "(no ext)".into());
            let cat = classify_extension(&ext);
            if let Some(target_cat) = cat_filter_norm {
                if !cat.eq_ignore_ascii_case(target_cat) {
                    continue;
                }
            }

            by_size.entry(sz).or_default().push(DuplicateFileEntry {
                name: p
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                path: p.to_string_lossy().to_string(),
                parent_dir: dir.to_string_lossy().to_string(),
                extension: ext,
                size: sz,
                modified_ms: system_time_to_ms(meta.modified()),
            });

            if let Some(ref handle) = app {
                if last_emit.elapsed().as_millis() >= 180 {
                    last_emit = Instant::now();
                    let _ = handle.emit(
                        "duplicate-scan-progress",
                        ScanProgressPayload {
                            kind: "duplicate_collect".into(),
                            current_path: p.to_string_lossy().to_string(),
                            scanned_bytes: 0,
                            file_count: scanned_files,
                            folder_count: visited.len() as u64,
                            inaccessible_count,
                            paused: false,
                        },
                    );
                }
            }
        }
    }

    // Filter down to size collisions (and optional name collision if requested, still verified by SHA-256!)
    let mut size_groups: Vec<(u64, Vec<DuplicateFileEntry>)> = Vec::new();
    let mut candidate_files: u64 = 0;

    for (sz, files) in by_size {
        if files.len() < 2 {
            continue;
        }
        if require_same_name {
            let mut by_name: HashMap<String, Vec<DuplicateFileEntry>> = HashMap::new();
            for f in files {
                by_name.entry(f.name.to_ascii_lowercase()).or_default().push(f);
            }
            for (_, name_files) in by_name {
                if name_files.len() >= 2 {
                    candidate_files += name_files.len() as u64;
                    size_groups.push((sz, name_files));
                }
            }
        } else {
            candidate_files += files.len() as u64;
            size_groups.push((sz, files));
        }
    }

    let mut hashed_files: u64 = 0;
    let mut groups: Vec<DuplicateGroup> = Vec::new();

    for (sz, files) in size_groups {
        if !control.check_continue() {
            break;
        }

        // Optional quick partial-hash stage
        let buckets: Vec<Vec<DuplicateFileEntry>> = if quick_prefilter && sz > 131072 {
            let mut quick_map: HashMap<String, Vec<DuplicateFileEntry>> = HashMap::new();
            for f in files {
                if !control.check_continue() {
                    break;
                }
                if let Ok(qh) = compute_quick_hash(Path::new(&f.path), sz) {
                    quick_map.entry(qh).or_default().push(f);
                } else {
                    inaccessible_count += 1;
                }
            }
            quick_map.into_values().filter(|v| v.len() >= 2).collect()
        } else {
            vec![files]
        };

        for bucket in buckets {
            if !control.check_continue() {
                break;
            }
            let mut full_map: HashMap<String, Vec<DuplicateFileEntry>> = HashMap::new();
            for f in bucket {
                if !control.check_continue() {
                    break;
                }
                hashed_files += 1;
                match compute_full_sha256(Path::new(&f.path), Some(&control)) {
                    Ok(h) => {
                        full_map.entry(h).or_default().push(f);
                    }
                    Err(_) => {
                        inaccessible_count += 1;
                    }
                }

                if let Some(ref handle) = app {
                    if last_emit.elapsed().as_millis() >= 180 {
                        last_emit = Instant::now();
                        let _ = handle.emit(
                            "duplicate-scan-progress",
                            ScanProgressPayload {
                                kind: "duplicate_hash".into(),
                                current_path: format!("Hashing ({}/{})", hashed_files, candidate_files),
                                scanned_bytes: sz,
                                file_count: hashed_files,
                                folder_count: groups.len() as u64,
                                inaccessible_count,
                                paused: false,
                            },
                        );
                    }
                }
            }

            for (hash, mut dup_files) in full_map {
                if dup_files.len() < 2 {
                    continue;
                }
                dup_files.sort_by(|a, b| a.modified_ms.cmp(&b.modified_ms));
                let category = dup_files
                    .first()
                    .map(|f| classify_extension(&f.extension).to_string())
                    .unwrap_or_else(|| "Other".into());
                let reclaimable = sz.saturating_mul((dup_files.len() - 1) as u64);
                groups.push(DuplicateGroup {
                    id: Uuid::new_v4().to_string(),
                    hash,
                    file_size: sz,
                    reclaimable_bytes: reclaimable,
                    category,
                    match_reason: if require_same_name {
                        "Exact Name + Size + SHA-256".into()
                    } else {
                        "Exact Size + SHA-256 Content Hash".into()
                    },
                    files: dup_files,
                });
            }
        }
    }

    groups.sort_by(|a, b| b.reclaimable_bytes.cmp(&a.reclaimable_bytes));
    let total_reclaimable_bytes = groups.iter().map(|g| g.reclaimable_bytes).sum();
    let status = if control.cancelled.load(Ordering::Relaxed) {
        "cancelled".into()
    } else {
        "completed".into()
    };

    Ok(DuplicateScanResult {
        root_path: valid_root.to_string_lossy().to_string(),
        scanned_files,
        candidate_files,
        hashed_files,
        total_reclaimable_bytes,
        inaccessible_count,
        duration_ms: start.elapsed().as_millis() as u64,
        status,
        groups,
    })
}

pub fn list_directory_entries(path: &str) -> Result<Vec<ExplorerEntry>, String> {
    let valid = validate_existing_path(path).map_err(|e| e.to_string())?;
    let rd = fs::read_dir(&valid).map_err(|e| format!("Cannot open '{}': {}", path, e))?;
    let mut out = Vec::new();

    for item in rd.flatten() {
        let p = item.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        let is_dir = meta.is_dir();
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let ext = if is_dir {
            "Folder".into()
        } else {
            p.extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_ascii_lowercase()))
                .unwrap_or_default()
        };
        out.push(ExplorerEntry {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
            size: if is_dir { 0 } else { meta.len() },
            category: if is_dir {
                "Folder".into()
            } else {
                classify_extension(&ext).into()
            },
            extension: ext,
            modified_ms: system_time_to_ms(meta.modified()),
            created_ms: system_time_to_ms(meta.created()),
            is_readonly: meta.permissions().readonly(),
            is_hidden: is_hidden_attr(&meta),
        });
    }

    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

pub fn read_file_preview(path: &str) -> Result<FilePreviewResult, String> {
    let valid = validate_existing_path(path).map_err(|e| e.to_string())?;
    let meta = fs::metadata(&valid).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        return Err("Cannot preview a directory".into());
    }
    let name = valid
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let ext = valid
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let category = classify_extension(&ext).to_string();
    let size = meta.len();

    let is_image = matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg");
    let is_text = matches!(
        ext.as_str(),
        "txt" | "md" | "log" | "json" | "yaml" | "yml" | "toml" | "xml" | "csv" | "ini" | "cfg"
            | "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "html" | "css" | "sql" | "ps1" | "bat" | "sh"
    );

    if is_image && size <= 10 * 1024 * 1024 {
        let bytes = fs::read(&valid).map_err(|e| e.to_string())?;
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            "bmp" => "image/bmp",
            "svg" => "image/svg+xml",
            _ => "application/octet-stream",
        };
        let b64 = base64_encode(&bytes);
        return Ok(FilePreviewResult {
            path: valid.to_string_lossy().to_string(),
            name,
            extension: ext,
            category,
            size,
            modified_ms: system_time_to_ms(meta.modified()),
            created_ms: system_time_to_ms(meta.created()),
            preview_type: "image".into(),
            text_content: None,
            image_data_uri: Some(format!("data:{};base64,{}", mime, b64)),
            truncated: false,
        });
    }

    if is_text {
        let mut f = File::open(&valid).map_err(|e| e.to_string())?;
        let cap = 65536usize;
        let mut buf = vec![0u8; cap];
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        let text = String::from_utf8_lossy(&buf[..n]).to_string();
        return Ok(FilePreviewResult {
            path: valid.to_string_lossy().to_string(),
            name,
            extension: ext,
            category,
            size,
            modified_ms: system_time_to_ms(meta.modified()),
            created_ms: system_time_to_ms(meta.created()),
            preview_type: "text".into(),
            text_content: Some(text),
            image_data_uri: None,
            truncated: size > cap as u64,
        });
    }

    Ok(FilePreviewResult {
        path: valid.to_string_lossy().to_string(),
        name,
        extension: ext,
        category,
        size,
        modified_ms: system_time_to_ms(meta.modified()),
        created_ms: system_time_to_ms(meta.created()),
        preview_type: "metadata".into(),
        text_content: None,
        image_data_uri: None,
        truncated: false,
    })
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn create_directory(parent_path: &str, folder_name: &str) -> Result<String, String> {
    let parent = validate_existing_path(parent_path).map_err(|e| e.to_string())?;
    let clean_name = folder_name.trim();
    if clean_name.is_empty()
        || clean_name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
    {
        return Err("Invalid folder name".into());
    }
    let target = parent.join(clean_name);
    fs::create_dir(&target).map_err(|e| format!("Failed to create folder: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}

pub fn rename_entry(path: &str, new_name: &str) -> Result<String, String> {
    let src = validate_existing_path(path).map_err(|e| e.to_string())?;
    if is_protected_system_path(&src) {
        return Err("Cannot rename protected system path".into());
    }
    let clean = new_name.trim();
    if clean.is_empty() || clean.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("Invalid name".into());
    }
    let parent = src.parent().ok_or("Cannot determine parent folder")?;
    let dst = parent.join(clean);
    if dst.exists() {
        return Err(format!("Destination '{}' already exists", dst.display()));
    }
    fs::rename(&src, &dst).map_err(|e| format!("Rename failed: {}", e))?;
    Ok(dst.to_string_lossy().to_string())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let p = entry.path();
        let meta = fs::symlink_metadata(&p)?;
        if is_reparse_point(&meta) {
            continue;
        }
        let target = dst.join(entry.file_name());
        if meta.is_dir() {
            copy_dir_recursive(&p, &target)?;
        } else {
            fs::copy(&p, &target)?;
        }
    }
    Ok(())
}

pub fn copy_entries(paths: Vec<String>, dest_dir: &str) -> Result<u64, String> {
    let dst_root = validate_existing_path(dest_dir).map_err(|e| e.to_string())?;
    if !dst_root.is_dir() {
        return Err("Destination must be a folder".into());
    }
    let mut copied = 0u64;
    for raw in paths {
        let src = validate_existing_path(&raw).map_err(|e| e.to_string())?;
        let fname = src.file_name().ok_or("Invalid source path")?;
        let dst = dst_root.join(fname);
        if src == dst {
            return Err("Source and destination are identical".into());
        }
        if src.is_dir() {
            copy_dir_recursive(&src, &dst).map_err(|e| e.to_string())?;
        } else {
            fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        }
        copied += 1;
    }
    Ok(copied)
}

pub fn move_entries(paths: Vec<String>, dest_dir: &str) -> Result<u64, String> {
    let dst_root = validate_existing_path(dest_dir).map_err(|e| e.to_string())?;
    if !dst_root.is_dir() {
        return Err("Destination must be a folder".into());
    }
    let mut moved = 0u64;
    for raw in paths {
        let src = validate_existing_path(&raw).map_err(|e| e.to_string())?;
        if is_protected_system_path(&src) {
            return Err(format!("Refusing to move protected path '{}'", src.display()));
        }
        let fname = src.file_name().ok_or("Invalid source path")?;
        let dst = dst_root.join(fname);
        if src == dst {
            continue;
        }
        match fs::rename(&src, &dst) {
            Ok(_) => moved += 1,
            Err(_) => {
                // Cross-volume fallback: copy then remove original
                if src.is_dir() {
                    copy_dir_recursive(&src, &dst).map_err(|e| e.to_string())?;
                    fs::remove_dir_all(&src).map_err(|e| e.to_string())?;
                } else {
                    fs::copy(&src, &dst).map_err(|e| e.to_string())?;
                    fs::remove_file(&src).map_err(|e| e.to_string())?;
                }
                moved += 1;
            }
        }
    }
    Ok(moved)
}

pub fn delete_entries(paths: Vec<String>, permanent: bool) -> Result<u64, String> {
    let mut deleted = 0u64;
    for raw in paths {
        let p = sanitize_input_path(&raw).map_err(|e| e.to_string())?;
        if !p.exists() {
            continue;
        }
        if is_protected_system_path(&p) {
            return Err(format!("Blocked deletion of protected path '{}'", p.display()));
        }
        if permanent {
            if p.is_dir() {
                fs::remove_dir_all(&p).map_err(|e| e.to_string())?;
            } else {
                fs::remove_file(&p).map_err(|e| e.to_string())?;
            }
        } else {
            move_to_recycle_bin(&p)?;
        }
        deleted += 1;
    }
    Ok(deleted)
}

#[cfg(windows)]
pub fn open_path_shell(path: &str) -> Result<(), String> {
    let valid = validate_existing_path(path).map_err(|e| e.to_string())?;
    std::process::Command::new("cmd")
        .args(["/C", "start", "", &valid.to_string_lossy()])
        .spawn()
        .map_err(|e| format!("Failed to open file: {}", e))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn open_path_shell(_path: &str) -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[cfg(windows)]
pub fn open_in_windows_explorer(path: &str) -> Result<(), String> {
    let valid = validate_existing_path(path).map_err(|e| e.to_string())?;
    if valid.is_dir() {
        std::process::Command::new("explorer.exe")
            .arg(valid.as_os_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    } else {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", valid.to_string_lossy()))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_in_windows_explorer(_path: &str) -> Result<(), String> {
    Err("Only supported on Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_folder_and_calculates_exact_sizes() {
        let dir = std::env::temp_dir().join(format!("dp_scan_{}", Uuid::new_v4()));
        let sub = dir.join("sub");
        fs::create_dir_all(&sub).unwrap();
        fs::write(dir.join("a.txt"), vec![1u8; 1024]).unwrap();
        fs::write(sub.join("b.bin"), vec![2u8; 2048]).unwrap();

        let ctrl = Arc::new(ScanControl::new());
        let res = execute_storage_scan(&dir.to_string_lossy(), vec![], ctrl, None, None).unwrap();
        assert_eq!(res.total_size, 3072);
        assert_eq!(res.file_count, 2);
        assert_eq!(res.folder_count, 1);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn finds_true_sha256_duplicates_and_ignores_same_name_different_content() {
        let dir = std::env::temp_dir().join(format!("dp_dup_{}", Uuid::new_v4()));
        let sub = dir.join("nested");
        fs::create_dir_all(&sub).unwrap();

        // Real duplicates (same content, different names)
        let payload = vec![42u8; 4096];
        fs::write(dir.join("photo_orig.jpg"), &payload).unwrap();
        fs::write(sub.join("photo_copy.jpg"), &payload).unwrap();

        // Same name, different content (must NOT be flagged as duplicate!)
        fs::write(dir.join("notes.txt"), b"hello world 123456").unwrap();
        fs::write(sub.join("notes.txt"), b"different text 999").unwrap();

        let ctrl = Arc::new(ScanControl::new());
        let res = scan_duplicate_files(
            &dir.to_string_lossy(),
            1,
            None,
            true,
            false,
            vec![],
            ctrl,
            None,
        )
        .unwrap();

        assert_eq!(res.groups.len(), 1);
        assert_eq!(res.groups[0].files.len(), 2);
        assert_eq!(res.groups[0].reclaimable_bytes, 4096);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn finds_large_files_above_threshold() {
        let dir = std::env::temp_dir().join(format!("dp_large_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("small.dat"), vec![0u8; 100]).unwrap();
        fs::write(dir.join("big.dat"), vec![0u8; 5000]).unwrap();

        let ctrl = Arc::new(ScanControl::new());
        let found = scan_large_files(&dir.to_string_lossy(), 1000, vec![], ctrl, None).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "big.dat");
        assert_eq!(found[0].size, 5000);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn supports_scan_cancellation() {
        let ctrl = Arc::new(ScanControl::new());
        ctrl.cancel();
        assert!(!ctrl.check_continue());
    }
}
