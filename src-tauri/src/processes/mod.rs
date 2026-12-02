use crate::security::is_critical_windows_process;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use sysinfo::{Pid, ProcessesToUpdate, System, Users};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessEntry {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub cpu_pct: f32,
    pub memory_bytes: u64,
    pub virtual_memory_bytes: u64,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub exe_path: Option<String>,
    pub user_name: Option<String>,
    pub start_time_unix: Option<u64>,
    pub status: String,
    pub is_critical: bool,
}

pub struct ProcessMonitorState {
    pub sys: Mutex<System>,
    pub users: Mutex<Users>,
}

impl ProcessMonitorState {
    pub fn new() -> Self {
        let mut sys = System::new();
        sys.refresh_processes(ProcessesToUpdate::All, true);
        let users = Users::new_with_refreshed_list();
        Self {
            sys: Mutex::new(sys),
            users: Mutex::new(users),
        }
    }
}

pub fn list_running_processes(state: &ProcessMonitorState) -> Vec<ProcessEntry> {
    let mut sys = state.sys.lock().unwrap();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let cpu_count = sys.cpus().len().max(1) as f32;
    let users = state.users.lock().unwrap();

    let mut out = Vec::new();
    for (pid, proc_info) in sys.processes() {
        let name = proc_info.name().to_string_lossy().to_string();
        let disk = proc_info.disk_usage();
        let user_name = proc_info
            .user_id()
            .and_then(|uid| users.get_user_by_id(uid))
            .map(|u| u.name().to_string());

        let exe_path = proc_info
            .exe()
            .map(|p| p.to_string_lossy().to_string())
            .filter(|s| !s.is_empty());

        let start = proc_info.start_time();
        let is_critical = is_critical_windows_process(&name) || pid.as_u32() <= 4;

        out.push(ProcessEntry {
            pid: pid.as_u32(),
            parent_pid: proc_info.parent().map(|p| p.as_u32()),
            name,
            cpu_pct: ((proc_info.cpu_usage() / cpu_count) * 10.0).round() / 10.0,
            memory_bytes: proc_info.memory(),
            virtual_memory_bytes: proc_info.virtual_memory(),
            disk_read_bytes: disk.read_bytes,
            disk_write_bytes: disk.written_bytes,
            exe_path,
            user_name,
            start_time_unix: if start > 0 { Some(start) } else { None },
            status: format!("{:?}", proc_info.status()),
            is_critical,
        });
    }
    out.sort_by(|a, b| b.memory_bytes.cmp(&a.memory_bytes));
    out
}

pub fn terminate_process_by_pid(state: &ProcessMonitorState, pid: u32) -> Result<(), String> {
    if pid <= 4 {
        return Err("Cannot terminate Windows kernel or system idle process".into());
    }
    let mut sys = state.sys.lock().unwrap();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let target_pid = Pid::from_u32(pid);
    let proc_info = sys
        .process(target_pid)
        .ok_or_else(|| format!("Process {} is no longer running", pid))?;

    let name = proc_info.name().to_string_lossy().to_string();
    if is_critical_windows_process(&name) {
        return Err(format!(
            "Refusing to terminate protected Windows process '{}'",
            name
        ));
    }

    if proc_info.kill() {
        Ok(())
    } else {
        Err(format!(
            "Unable to terminate '{}' (PID {}). Elevation or permissions may be required.",
            name, pid
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enumerates_real_processes() {
        let state = ProcessMonitorState::new();
        let list = list_running_processes(&state);
        assert!(!list.is_empty(), "Expected active OS processes");
        let my_pid = std::process::id();
        assert!(list.iter().any(|p| p.pid == my_pid));
    }

    #[test]
    fn blocks_terminating_pid_4() {
        let state = ProcessMonitorState::new();
        assert!(terminate_process_by_pid(&state, 4).is_err());
    }
}
