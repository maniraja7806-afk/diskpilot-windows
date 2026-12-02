use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedScanSummary {
    pub id: String,
    pub root_path: String,
    pub total_size: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub inaccessible_count: u64,
    pub duration_ms: u64,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedScanRecord {
    pub summary: SavedScanSummary,
    pub tree_json: String,
    pub extensions_json: String,
    pub top_files_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertRule {
    pub id: String,
    pub rule_type: String,
    pub target: String,
    pub threshold: f64,
    pub enabled: bool,
    pub last_triggered_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEvent {
    pub id: String,
    pub rule_id: String,
    pub severity: String,
    pub title: String,
    pub message: String,
    pub created_at: String,
    pub acknowledged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupReportRecord {
    pub id: String,
    pub created_at: String,
    pub dry_run: bool,
    pub files_count: u64,
    pub recovered_bytes: u64,
    pub failed_count: u64,
    pub categories_json: String,
    pub details_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledScanRecord {
    pub id: String,
    pub name: String,
    pub task_type: String,
    pub target_path: String,
    pub frequency: String,
    pub time_of_day: String,
    pub day_of_week: Option<i64>,
    pub day_of_month: Option<i64>,
    pub enabled: bool,
    pub next_run_at: String,
    pub last_run_at: Option<String>,
    pub last_status: Option<String>,
    pub windows_task_registered: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleHistoryRecord {
    pub id: String,
    pub schedule_id: String,
    pub ran_at: String,
    pub status: String,
    pub summary: String,
}

pub fn default_db_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("DiskPilot");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("diskpilot.db")
}

pub fn init_database(db_path: &PathBuf) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("Failed to open SQLite DB: {}", e))?;
    conn.execute_batch(include_str!("../../migrations/001_init.sql"))
        .map_err(|e| format!("Failed to run DB migrations: {}", e))?;

    seed_defaults(&conn)?;
    Ok(conn)
}

fn seed_defaults(conn: &Connection) -> Result<(), String> {
    let rule_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM alert_rules", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;

    if rule_count == 0 {
        let defaults = [
            ("low_disk_gb", "C:\\", 10.0),
            ("high_ram_pct", "System RAM", 90.0),
            ("high_cpu_pct", "CPU Total", 92.0),
            ("low_battery_pct", "Battery", 20.0),
            ("storage_health_warn", "Physical Disks", 1.0),
        ];
        for (rule_type, target, threshold) in defaults {
            conn.execute(
                "INSERT INTO alert_rules (id, rule_type, target, threshold, enabled) VALUES (?1, ?2, ?3, ?4, 1)",
                params![Uuid::new_v4().to_string(), rule_type, target, threshold],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

pub fn save_scan_session(conn: &Connection, record: &SavedScanRecord) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO scan_sessions (
            id, root_path, total_size, file_count, folder_count, inaccessible_count,
            duration_ms, status, created_at, tree_json, extensions_json, top_files_json
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            record.summary.id,
            record.summary.root_path,
            record.summary.total_size as i64,
            record.summary.file_count as i64,
            record.summary.folder_count as i64,
            record.summary.inaccessible_count as i64,
            record.summary.duration_ms as i64,
            record.summary.status,
            record.summary.created_at,
            record.tree_json,
            record.extensions_json,
            record.top_files_json
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_scan_sessions(conn: &Connection) -> Result<Vec<SavedScanSummary>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, root_path, total_size, file_count, folder_count, inaccessible_count,
                    duration_ms, status, created_at
             FROM scan_sessions ORDER BY created_at DESC LIMIT 50",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(SavedScanSummary {
                id: row.get(0)?,
                root_path: row.get(1)?,
                total_size: row.get::<_, i64>(2)?.max(0) as u64,
                file_count: row.get::<_, i64>(3)?.max(0) as u64,
                folder_count: row.get::<_, i64>(4)?.max(0) as u64,
                inaccessible_count: row.get::<_, i64>(5)?.max(0) as u64,
                duration_ms: row.get::<_, i64>(6)?.max(0) as u64,
                status: row.get(7)?,
                created_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_scan_session(conn: &Connection, id: &str) -> Result<SavedScanRecord, String> {
    conn.query_row(
        "SELECT id, root_path, total_size, file_count, folder_count, inaccessible_count,
                duration_ms, status, created_at, tree_json, extensions_json, top_files_json
         FROM scan_sessions WHERE id = ?1",
        params![id],
        |row| {
            Ok(SavedScanRecord {
                summary: SavedScanSummary {
                    id: row.get(0)?,
                    root_path: row.get(1)?,
                    total_size: row.get::<_, i64>(2)?.max(0) as u64,
                    file_count: row.get::<_, i64>(3)?.max(0) as u64,
                    folder_count: row.get::<_, i64>(4)?.max(0) as u64,
                    inaccessible_count: row.get::<_, i64>(5)?.max(0) as u64,
                    duration_ms: row.get::<_, i64>(6)?.max(0) as u64,
                    status: row.get(7)?,
                    created_at: row.get(8)?,
                },
                tree_json: row.get(9)?,
                extensions_json: row.get(10)?,
                top_files_json: row.get(11)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

pub fn delete_scan_session(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM scan_sessions WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_alert_rules(conn: &Connection) -> Result<Vec<AlertRule>, String> {
    let mut stmt = conn
        .prepare("SELECT id, rule_type, target, threshold, enabled, last_triggered_at FROM alert_rules")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(AlertRule {
                id: row.get(0)?,
                rule_type: row.get(1)?,
                target: row.get(2)?,
                threshold: row.get(3)?,
                enabled: row.get::<_, i64>(4)? != 0,
                last_triggered_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn upsert_alert_rule(conn: &Connection, rule: &AlertRule) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO alert_rules (id, rule_type, target, threshold, enabled, last_triggered_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            rule.id,
            rule.rule_type,
            rule.target,
            rule.threshold,
            if rule.enabled { 1 } else { 0 },
            rule.last_triggered_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn insert_alert_event(conn: &Connection, event: &AlertEvent) -> Result<(), String> {
    conn.execute(
        "INSERT INTO alert_events (id, rule_id, severity, title, message, created_at, acknowledged)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            event.id,
            event.rule_id,
            event.severity,
            event.title,
            event.message,
            event.created_at,
            if event.acknowledged { 1 } else { 0 }
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_alert_events(conn: &Connection) -> Result<Vec<AlertEvent>, String> {
    let mut stmt = conn
        .prepare("SELECT id, rule_id, severity, title, message, created_at, acknowledged FROM alert_events ORDER BY created_at DESC LIMIT 100")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(AlertEvent {
                id: row.get(0)?,
                rule_id: row.get(1)?,
                severity: row.get(2)?,
                title: row.get(3)?,
                message: row.get(4)?,
                created_at: row.get(5)?,
                acknowledged: row.get::<_, i64>(6)? != 0,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn acknowledge_all_alerts(conn: &Connection) -> Result<(), String> {
    conn.execute("UPDATE alert_events SET acknowledged = 1", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn save_cleanup_report(conn: &Connection, report: &CleanupReportRecord) -> Result<(), String> {
    conn.execute(
        "INSERT INTO cleanup_reports (id, created_at, dry_run, files_count, recovered_bytes, failed_count, categories_json, details_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            report.id,
            report.created_at,
            if report.dry_run { 1 } else { 0 },
            report.files_count as i64,
            report.recovered_bytes as i64,
            report.failed_count as i64,
            report.categories_json,
            report.details_json,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_cleanup_reports(conn: &Connection) -> Result<Vec<CleanupReportRecord>, String> {
    let mut stmt = conn
        .prepare("SELECT id, created_at, dry_run, files_count, recovered_bytes, failed_count, categories_json, details_json FROM cleanup_reports ORDER BY created_at DESC LIMIT 30")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(CleanupReportRecord {
                id: row.get(0)?,
                created_at: row.get(1)?,
                dry_run: row.get::<_, i64>(2)? != 0,
                files_count: row.get::<_, i64>(3)?.max(0) as u64,
                recovered_bytes: row.get::<_, i64>(4)?.max(0) as u64,
                failed_count: row.get::<_, i64>(5)?.max(0) as u64,
                categories_json: row.get(6)?,
                details_json: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn list_scheduled_scans(conn: &Connection) -> Result<Vec<ScheduledScanRecord>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, task_type, target_path, frequency, time_of_day, day_of_week, day_of_month, enabled, next_run_at, last_run_at, last_status, windows_task_registered, created_at FROM scheduled_scans ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(ScheduledScanRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                task_type: row.get(2)?,
                target_path: row.get(3)?,
                frequency: row.get(4)?,
                time_of_day: row.get(5)?,
                day_of_week: row.get(6)?,
                day_of_month: row.get(7)?,
                enabled: row.get::<_, i64>(8)? != 0,
                next_run_at: row.get(9)?,
                last_run_at: row.get(10)?,
                last_status: row.get(11)?,
                windows_task_registered: row.get::<_, i64>(12)? != 0,
                created_at: row.get(13)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn upsert_scheduled_scan(conn: &Connection, rec: &ScheduledScanRecord) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO scheduled_scans (
            id, name, task_type, target_path, frequency, time_of_day, day_of_week, day_of_month,
            enabled, next_run_at, last_run_at, last_status, windows_task_registered, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            rec.id,
            rec.name,
            rec.task_type,
            rec.target_path,
            rec.frequency,
            rec.time_of_day,
            rec.day_of_week,
            rec.day_of_month,
            if rec.enabled { 1 } else { 0 },
            rec.next_run_at,
            rec.last_run_at,
            rec.last_status,
            if rec.windows_task_registered { 1 } else { 0 },
            rec.created_at,
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_scheduled_scan(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM scheduled_scans WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn insert_schedule_history(conn: &Connection, schedule_id: &str, status: &str, summary: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO schedule_history (id, schedule_id, ran_at, status, summary) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![Uuid::new_v4().to_string(), schedule_id, Utc::now().to_rfc3339(), status, summary],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_schedule_history(conn: &Connection) -> Result<Vec<ScheduleHistoryRecord>, String> {
    let mut stmt = conn
        .prepare("SELECT id, schedule_id, ran_at, status, summary FROM schedule_history ORDER BY ran_at DESC LIMIT 100")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(ScheduleHistoryRecord {
                id: row.get(0)?,
                schedule_id: row.get(1)?,
                ran_at: row.get(2)?,
                status: row.get(3)?,
                summary: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn save_setting(conn: &Connection, key: &str, value_json: &str) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value_json) VALUES (?1, ?2)",
        params![key, value_json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    let res = conn.query_row(
        "SELECT value_json FROM app_settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    );
    match res {
        Ok(v) => Ok(Some(v)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_and_persists_scan_sessions() {
        let tmp = std::env::temp_dir().join(format!("diskpilot_test_{}.db", Uuid::new_v4()));
        let conn = init_database(&tmp).expect("db init");
        let rules = list_alert_rules(&conn).expect("rules");
        assert!(rules.len() >= 5);

        let rec = SavedScanRecord {
            summary: SavedScanSummary {
                id: "scan-1".into(),
                root_path: "C:\\Temp".into(),
                total_size: 2048,
                file_count: 3,
                folder_count: 1,
                inaccessible_count: 0,
                duration_ms: 42,
                status: "completed".into(),
                created_at: Utc::now().to_rfc3339(),
            },
            tree_json: "{}".into(),
            extensions_json: "[]".into(),
            top_files_json: "[]".into(),
        };
        save_scan_session(&conn, &rec).expect("save");
        let listed = list_scan_sessions(&conn).expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "scan-1");
        drop(conn);
        let _ = std::fs::remove_file(tmp);
    }
}
