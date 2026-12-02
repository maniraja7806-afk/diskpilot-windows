use crate::database::{
    insert_alert_event, insert_schedule_history, list_alert_rules, list_scheduled_scans,
    upsert_alert_rule, upsert_scheduled_scan, AlertEvent, ScheduledScanRecord,
};
use crate::hardware::collect_storage_health;
use crate::storage::{execute_storage_scan, scan_large_files, ScanControl};
use crate::system::SystemSnapshot;
use chrono::{DateTime, Datelike, Duration, Local, NaiveTime, TimeZone, Utc};
use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use uuid::Uuid;

pub fn compute_next_run(
    frequency: &str,
    time_of_day: &str,
    day_of_week: Option<i64>,
    day_of_month: Option<i64>,
) -> String {
    let now = Local::now();
    let parsed_time = NaiveTime::parse_from_str(time_of_day.trim(), "%H:%M")
        .unwrap_or_else(|_| NaiveTime::from_hms_opt(9, 0, 0).unwrap());

    let today_dt = Local
        .from_local_datetime(&now.date_naive().and_time(parsed_time))
        .single()
        .unwrap_or(now);

    let next_local: DateTime<Local> = match frequency.to_ascii_lowercase().as_str() {
        "daily" => {
            if today_dt > now {
                today_dt
            } else {
                today_dt + Duration::days(1)
            }
        }
        "weekly" => {
            let target_wd = day_of_week.unwrap_or(1).clamp(0, 6) as u32; // 0=Sun..6=Sat
            let cur_wd = now.weekday().num_days_from_sunday();
            let mut diff = (target_wd as i64) - (cur_wd as i64);
            if diff < 0 || (diff == 0 && today_dt <= now) {
                diff += 7;
            }
            today_dt + Duration::days(diff)
        }
        "monthly" => {
            let dom = day_of_month.unwrap_or(1).clamp(1, 28) as u32;
            let candidate_date = now
                .date_naive()
                .with_day(dom)
                .unwrap_or(now.date_naive());
            let cand = Local
                .from_local_datetime(&candidate_date.and_time(parsed_time))
                .single()
                .unwrap_or(today_dt);
            if cand > now {
                cand
            } else {
                let next_month = if now.month() == 12 {
                    chrono::NaiveDate::from_ymd_opt(now.year() + 1, 1, dom)
                } else {
                    chrono::NaiveDate::from_ymd_opt(now.year(), now.month() + 1, dom)
                }
                .unwrap_or(now.date_naive() + Duration::days(30));
                Local
                    .from_local_datetime(&next_month.and_time(parsed_time))
                    .single()
                    .unwrap_or(cand + Duration::days(30))
            }
        }
        _ => today_dt + Duration::days(1),
    };

    next_local.with_timezone(&Utc).to_rfc3339()
}

#[cfg(windows)]
pub fn sync_windows_task_scheduler(rec: &ScheduledScanRecord) -> Result<(), String> {
    let task_name = format!("DiskPilot_{}", rec.id.replace('-', ""));
    if !rec.windows_task_registered || !rec.enabled {
        let _ = std::process::Command::new("schtasks.exe")
            .args(["/Delete", "/TN", &task_name, "/F"])
            .output();
        return Ok(());
    }

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let sched_flag = match rec.frequency.to_ascii_lowercase().as_str() {
        "weekly" => "WEEKLY",
        "monthly" => "MONTHLY",
        _ => "DAILY",
    };

    let cmd = format!("\"{}\" --scheduled-id {}", exe.display(), rec.id);
    let mut args = vec![
        "/Create".to_string(),
        "/F".to_string(),
        "/TN".to_string(),
        task_name,
        "/SC".to_string(),
        sched_flag.to_string(),
        "/ST".to_string(),
        rec.time_of_day.clone(),
        "/TR".to_string(),
        cmd,
    ];

    if sched_flag == "WEEKLY" {
        let day = match rec.day_of_week.unwrap_or(1) {
            0 => "SUN",
            1 => "MON",
            2 => "TUE",
            3 => "WED",
            4 => "THU",
            5 => "FRI",
            _ => "SAT",
        };
        args.push("/D".into());
        args.push(day.into());
    } else if sched_flag == "MONTHLY" {
        let dom = rec.day_of_month.unwrap_or(1).clamp(1, 28).to_string();
        args.push("/D".into());
        args.push(dom);
    }

    let out = std::process::Command::new("schtasks.exe")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run schtasks.exe: {}", e))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Windows Task Scheduler returned an error: {}", err.trim()));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn sync_windows_task_scheduler(_rec: &ScheduledScanRecord) -> Result<(), String> {
    Ok(())
}

pub fn execute_scheduled_task(
    db: &Arc<Mutex<Connection>>,
    rec: &ScheduledScanRecord,
) -> Result<String, String> {
    let summary = match rec.task_type.as_str() {
        "storage_scan" => {
            let ctrl = Arc::new(ScanControl::new());
            let res = {
                let conn = db.lock().unwrap();
                execute_storage_scan(&rec.target_path, vec![], ctrl, None, Some(&conn))?
            };
            format!(
                "Scanned {} files ({:.2} GB) in {} ms",
                res.file_count,
                (res.total_size as f64) / 1_073_741_824.0,
                res.duration_ms
            )
        }
        "large_files" => {
            let ctrl = Arc::new(ScanControl::new());
            let found = scan_large_files(&rec.target_path, 100 * 1024 * 1024, vec![], ctrl, None)?;
            format!("Found {} files >= 100 MB in {}", found.len(), rec.target_path)
        }
        "duplicate_scan" => {
            let ctrl = Arc::new(ScanControl::new());
            let res = crate::storage::scan_duplicate_files(
                &rec.target_path,
                1024 * 1024,
                None,
                true,
                false,
                vec![],
                ctrl,
                None,
            )?;
            format!(
                "Found {} duplicate groups ({:.2} MB reclaimable)",
                res.groups.len(),
                (res.total_reclaimable_bytes as f64) / 1_048_576.0
            )
        }
        "threshold_check" => {
            let drives = crate::storage::detect_windows_drives();
            let low: Vec<String> = drives
                .iter()
                .filter(|d| d.free_bytes < 10 * 1024 * 1024 * 1024)
                .map(|d| format!("{} ({:.1} GB free)", d.letter, d.free_bytes as f64 / 1_073_741_824.0))
                .collect();
            if low.is_empty() {
                "All drives above 10 GB free threshold".into()
            } else {
                format!("Low disk space detected: {}", low.join(", "))
            }
        }
        _ => "Completed scheduled system check".into(),
    };

    let mut updated = rec.clone();
    updated.last_run_at = Some(Utc::now().to_rfc3339());
    updated.last_status = Some("success".into());
    updated.next_run_at = compute_next_run(
        &rec.frequency,
        &rec.time_of_day,
        rec.day_of_week,
        rec.day_of_month,
    );

    let conn = db.lock().unwrap();
    upsert_scheduled_scan(&conn, &updated)?;
    insert_schedule_history(&conn, &rec.id, "success", &summary)?;
    Ok(summary)
}

pub fn evaluate_alerts_against_snapshot(
    db: &Arc<Mutex<Connection>>,
    snap: &SystemSnapshot,
) -> Vec<AlertEvent> {
    let mut new_events = Vec::new();
    let rules = {
        let conn = db.lock().unwrap();
        list_alert_rules(&conn).unwrap_or_default()
    };

    let now = Utc::now();

    for mut rule in rules {
        if !rule.enabled {
            continue;
        }
        // Cooldown of 10 minutes between duplicate notifications for same rule
        if let Some(ref last) = rule.last_triggered_at {
            if let Ok(dt) = DateTime::parse_from_rfc3339(last) {
                if (now - dt.with_timezone(&Utc)).num_seconds() < 600 {
                    continue;
                }
            }
        }

        let triggered: Option<(String, String, String)> = match rule.rule_type.as_str() {
            "low_disk_gb" => {
                let target_norm = rule.target.trim().to_ascii_lowercase();
                snap.drives.iter().find_map(|d| {
                    let mp = d.mount_point.to_ascii_lowercase();
                    if mp.starts_with(&target_norm) || target_norm.starts_with(&mp) {
                        let free_gb = (d.available_bytes as f64) / 1_073_741_824.0;
                        if free_gb < rule.threshold {
                            return Some((
                                "warning".into(),
                                format!("Low Disk Space on {}", d.mount_point),
                                format!(
                                    "{} has {:.2} GB free (threshold: {:.1} GB).",
                                    d.mount_point, free_gb, rule.threshold
                                ),
                            ));
                        }
                    }
                    None
                })
            }
            "high_ram_pct" => {
                if snap.ram_usage_pct >= rule.threshold {
                    Some((
                        "warning".into(),
                        "High RAM Usage".into(),
                        format!(
                            "Memory usage reached {:.1}% (threshold: {:.0}%).",
                            snap.ram_usage_pct, rule.threshold
                        ),
                    ))
                } else {
                    None
                }
            }
            "high_cpu_pct" => {
                if (snap.cpu_usage_pct as f64) >= rule.threshold {
                    Some((
                        "warning".into(),
                        "High CPU Usage".into(),
                        format!(
                            "CPU load reached {:.1}% (threshold: {:.0}%).",
                            snap.cpu_usage_pct, rule.threshold
                        ),
                    ))
                } else {
                    None
                }
            }
            "low_battery_pct" => {
                if snap.battery.present && snap.battery.power_source == "Battery" {
                    if let Some(pct) = snap.battery.charge_pct {
                        if (pct as f64) <= rule.threshold {
                            Some((
                                "critical".into(),
                                "Low Battery Level".into(),
                                format!(
                                    "Battery dropped to {}% (threshold: {:.0}%).",
                                    pct, rule.threshold
                                ),
                            ))
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                } else {
                    None
                }
            }
            "storage_health_warn" => {
                if let Ok(drives) = collect_storage_health() {
                    let unhealthy: Vec<String> = drives
                        .into_iter()
                        .filter(|d| d.predict_failure == Some(true) || d.warning_message.is_some())
                        .map(|d| d.model)
                        .collect();
                    if !unhealthy.is_empty() {
                        Some((
                            "critical".into(),
                            "Storage Health Warning".into(),
                            format!("SMART or Windows Storage reported warnings for: {}", unhealthy.join(", ")),
                        ))
                    } else {
                        None
                    }
                } else {
                    None
                }
            }
            _ => None,
        };

        if let Some((severity, title, message)) = triggered {
            let ev = AlertEvent {
                id: Uuid::new_v4().to_string(),
                rule_id: rule.id.clone(),
                severity,
                title,
                message,
                created_at: now.to_rfc3339(),
                acknowledged: false,
            };
            rule.last_triggered_at = Some(now.to_rfc3339());
            let conn = db.lock().unwrap();
            let _ = upsert_alert_rule(&conn, &rule);
            let _ = insert_alert_event(&conn, &ev);
            new_events.push(ev);
        }
    }

    new_events
}

pub fn check_due_schedules(db: &Arc<Mutex<Connection>>) -> Vec<String> {
    let schedules = {
        let conn = db.lock().unwrap();
        list_scheduled_scans(&conn).unwrap_or_default()
    };
    let now = Utc::now();
    let mut ran = Vec::new();
    for s in schedules {
        if !s.enabled {
            continue;
        }
        if let Ok(due) = DateTime::parse_from_rfc3339(&s.next_run_at) {
            if due.with_timezone(&Utc) <= now {
                if let Ok(summary) = execute_scheduled_task(db, &s) {
                    ran.push(format!("{}: {}", s.name, summary));
                }
            }
        }
    }
    ran
}
