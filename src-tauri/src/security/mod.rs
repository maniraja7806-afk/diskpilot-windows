use std::path::{Component, Path, PathBuf};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SecurityError {
    #[error("Path cannot be empty")]
    EmptyPath,
    #[error("Invalid path traversal or malformed path: {0}")]
    InvalidPath(String),
    #[error("Path does not exist: {0}")]
    NotFound(String),
    #[error("Operation blocked on protected system path: {0}")]
    ProtectedSystemPath(String),
    #[error("Operation blocked on critical Windows process: {0}")]
    CriticalProcess(String),
}

/// Validates that a path string has no null bytes or parent-dir traversal segments when relative.
pub fn sanitize_input_path(raw: &str) -> Result<PathBuf, SecurityError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SecurityError::EmptyPath);
    }
    if trimmed.contains('\0') {
        return Err(SecurityError::InvalidPath(raw.to_string()));
    }
    let path = PathBuf::from(trimmed);
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(SecurityError::InvalidPath(raw.to_string()));
        }
    }
    Ok(path)
}

/// Validates an existing filesystem path and returns it.
pub fn validate_existing_path(raw: &str) -> Result<PathBuf, SecurityError> {
    let path = sanitize_input_path(raw)?;
    if !path.exists() {
        return Err(SecurityError::NotFound(raw.to_string()));
    }
    Ok(path)
}

/// Checks if a path points to a critical Windows OS, program installation, or user root library directory
/// that must never be deleted by automated cleanup or bulk tools.
pub fn is_protected_system_path(path: &Path) -> bool {
    let norm = path
        .to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    if norm.len() <= 2 && norm.ends_with(':') {
        return true; // Drive root like C:
    }

    let protected_prefixes = [
        "c:\\windows\\system32",
        "c:\\windows\\syswow64",
        "c:\\windows\\winsxs",
        "c:\\windows\\boot",
        "c:\\windows\\servicing",
        "c:\\program files",
        "c:\\program files (x86)",
        "c:\\programdata\\microsoft\\windows\\start menu",
        "c:\\system volume information",
        "c:\\recovery",
        "c:\\$recycle.bin",
    ];

    if norm == "c:\\windows" || norm == "c:\\users" || norm == "c:\\programdata" {
        return true;
    }

    for prefix in protected_prefixes {
        if norm == prefix || norm.starts_with(&format!("{}\\", prefix)) {
            return true;
        }
    }

    false
}

/// Validates that a user-entered target host for Ping/DNS/Traceroute contains only safe hostname/IP characters.
pub fn validate_network_host(host: &str) -> Result<String, SecurityError> {
    let trimmed = host.trim();
    if trimmed.is_empty() || trimmed.len() > 253 {
        return Err(SecurityError::InvalidPath("Invalid host length".into()));
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_'));
    if !valid || trimmed.starts_with('-') {
        return Err(SecurityError::InvalidPath(format!(
            "Unsafe characters in host: {}",
            trimmed
        )));
    }
    Ok(trimmed.to_string())
}

/// Critical Windows process names that DiskPilot must protect from termination.
pub fn is_critical_windows_process(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "system"
            | "registry"
            | "smss.exe"
            | "csrss.exe"
            | "wininit.exe"
            | "services.exe"
            | "lsass.exe"
            | "lsaiso.exe"
            | "svchost.exe"
            | "winlogon.exe"
            | "dwm.exe"
            | "fontdrvhost.exe"
            | "memory compression"
            | "idle"
            | "system idle process"
            | "ntoskrnl.exe"
            | "spoolsv.exe"
            | "securityhealthservice.exe"
            | "msmpeng.exe"
            | "explorer.exe"
            | "taskmgr.exe"
            | "diskpilot.exe"
    )
}

/// Moves a file or directory to the Windows Recycle Bin safely.
pub fn move_to_recycle_bin(path: &Path) -> Result<(), String> {
    if is_protected_system_path(path) {
        return Err(format!(
            "Refusing to delete protected system path: {}",
            path.display()
        ));
    }
    trash::delete(path).map_err(|e| format!("Failed to move '{}' to Recycle Bin: {}", path.display(), e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_and_empty_paths() {
        assert!(sanitize_input_path("").is_err());
        assert!(sanitize_input_path("..\\Windows\\System32").is_err());
        assert!(sanitize_input_path("C:\\temp\\..\\secret").is_err());
        assert!(sanitize_input_path("C:\\Users\\Test\\file.txt").is_ok());
    }

    #[test]
    fn protects_system_directories() {
        assert!(is_protected_system_path(Path::new("C:\\Windows\\System32\\cmd.exe")));
        assert!(is_protected_system_path(Path::new("C:\\Program Files\\App")));
        assert!(is_protected_system_path(Path::new("C:\\")));
        assert!(!is_protected_system_path(Path::new("C:\\Users\\Test\\AppData\\Local\\Temp\\foo.tmp")));
    }

    #[test]
    fn protects_critical_processes() {
        assert!(is_critical_windows_process("csrss.exe"));
        assert!(is_critical_windows_process("LSASS.EXE"));
        assert!(is_critical_windows_process("dwm.exe"));
        assert!(!is_critical_windows_process("notepad.exe"));
    }

    #[test]
    fn validates_network_hosts() {
        assert!(validate_network_host("1.1.1.1").is_ok());
        assert!(validate_network_host("dns.google").is_ok());
        assert!(validate_network_host("google.com & calc.exe").is_err());
        assert!(validate_network_host("-flag").is_err());
    }
}
