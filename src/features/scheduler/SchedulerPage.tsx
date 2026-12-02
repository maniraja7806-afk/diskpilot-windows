import React, { useEffect, useState } from "react";
import { CalendarClock, Play, Plus, Trash2 } from "lucide-react";
import { api, pickFolderDialog } from "../../services/tauriApi";
import type { ScheduleHistoryRecord, ScheduledScanRecord } from "../../types";
import { formatTimestamp } from "../../utils/format";

export const SchedulerPage: React.FC = () => {
  const [schedules, setSchedules] = useState<ScheduledScanRecord[]>([]);
  const [history, setHistory] = useState<ScheduleHistoryRecord[]>([]);

  const [name, setName] = useState("Weekly C: Drive Storage Check");
  const [taskType, setTaskType] = useState("storage_scan");
  const [targetPath, setTargetPath] = useState("C:\\");
  const [frequency, setFrequency] = useState("weekly");
  const [timeOfDay, setTimeOfDay] = useState("09:00");
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [registerWinTask, setRegisterWinTask] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    try {
      setSchedules(await api.getScheduledScans());
      setHistory(await api.getScheduleHistory());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const createSchedule = async () => {
    setStatusMsg(null);
    try {
      const rec: ScheduledScanRecord = {
        id: "",
        name: name.trim() || "Scheduled Scan",
        taskType,
        targetPath,
        frequency,
        timeOfDay,
        dayOfWeek: frequency === "weekly" ? dayOfWeek : null,
        dayOfMonth: frequency === "monthly" ? dayOfMonth : null,
        enabled: true,
        nextRunAt: "",
        lastRunAt: null,
        lastStatus: null,
        windowsTaskRegistered: registerWinTask,
        createdAt: "",
      };
      await api.saveScheduledScan(rec);
      setStatusMsg("Schedule created and saved.");
      await load();
    } catch (err) {
      setStatusMsg(String(err));
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-4">
        <div>
          <h1 className="text-lg font-bold text-text-primary">Scheduled Scans & Checks</h1>
          <p className="text-xs text-text-secondary">
            Automate daily, weekly, or monthly storage scans, duplicate scans, large-file discovery,
            and threshold checks
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Schedule name"
            className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
          />
          <select
            value={taskType}
            onChange={(e) => setTaskType(e.target.value)}
            className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
          >
            <option value="storage_scan">Storage Analysis</option>
            <option value="large_files">Large File Scan (&gt;= 100 MB)</option>
            <option value="duplicate_scan">Duplicate Scan (SHA-256)</option>
            <option value="threshold_check">Storage Threshold Check</option>
          </select>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={targetPath}
              onChange={(e) => setTargetPath(e.target.value)}
              className="flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 font-mono text-text-primary"
            />
            <button
              onClick={async () => {
                const p = await pickFolderDialog("Choose Target Path");
                if (p) setTargetPath(p);
              }}
              className="rounded-xl border border-border-strong bg-bg-elevated px-2.5 text-text-primary"
            >
              …
            </button>
          </div>
          <div className="flex gap-1.5">
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="flex-1 rounded-xl border border-border-subtle bg-bg-primary px-3 py-2 text-text-primary"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <input
              type="time"
              value={timeOfDay}
              onChange={(e) => setTimeOfDay(e.target.value)}
              className="rounded-xl border border-border-subtle bg-bg-primary px-2.5 py-2 text-text-primary"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            {frequency === "weekly" && (
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                className="rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-text-primary"
              >
                <option value={0}>Sunday</option>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
              </select>
            )}
            {frequency === "monthly" && (
              <input
                type="number"
                min={1}
                max={28}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value))}
                className="w-24 rounded-xl border border-border-subtle bg-bg-primary px-3 py-1.5 text-text-primary"
              />
            )}
            <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={registerWinTask}
                onChange={(e) => setRegisterWinTask(e.target.checked)}
              />
              Register in Windows Task Scheduler (explicit permission)
            </label>
          </div>

          <button
            onClick={() => void createSchedule()}
            className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" /> Add Schedule
          </button>
        </div>
        {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}
      </div>

      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <CalendarClock className="h-4 w-4 text-accent" /> Active Schedules ({schedules.length})
        </div>
        {schedules.length === 0 ? (
          <div className="py-6 text-center text-xs text-text-muted">No scheduled scans configured.</div>
        ) : (
          <div className="divide-y divide-border-subtle text-xs">
            {schedules.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold text-text-primary">
                    {s.name}{" "}
                    <span className="ml-2 rounded bg-bg-elevated px-2 py-0.5 text-[10px] text-text-secondary">
                      {s.frequency} @ {s.timeOfDay}
                    </span>
                  </div>
                  <div className="text-text-muted mt-0.5">
                    Target: {s.targetPath} · Next Run: {formatTimestamp(s.nextRunAt)}
                    {s.lastRunAt ? ` · Last Run: ${formatTimestamp(s.lastRunAt)}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={async (e) => {
                        await api.saveScheduledScan({ ...s, enabled: e.target.checked });
                        await load();
                      }}
                    />
                    Enabled
                  </label>
                  <button
                    onClick={async () => {
                      setStatusMsg("Running scheduled scan...");
                      try {
                        const summary = await api.runScheduledScanNow(s);
                        setStatusMsg(summary);
                        await load();
                      } catch (err) {
                        setStatusMsg(String(err));
                      }
                    }}
                    className="flex items-center gap-1 rounded-lg bg-accent/15 px-2.5 py-1 font-semibold text-accent"
                  >
                    <Play className="h-3 w-3" /> Run Now
                  </button>
                  <button
                    onClick={async () => {
                      await api.removeScheduledScan(s.id);
                      await load();
                    }}
                    className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-border-subtle bg-bg-card p-5 space-y-2">
        <div className="text-sm font-semibold text-text-primary">Execution History</div>
        {history.length === 0 ? (
          <div className="text-xs text-text-muted">No scheduled runs logged yet.</div>
        ) : (
          <div className="divide-y divide-border-subtle text-xs">
            {history.map((h) => (
              <div key={h.id} className="flex items-center justify-between py-2 gap-3">
                <span className="text-text-primary">{h.summary}</span>
                <span className="text-text-muted shrink-0">{formatTimestamp(h.ranAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
