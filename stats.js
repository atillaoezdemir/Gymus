// stats.js — small weekly aggregates over session logs (pure, no DB access).

// Estimated one-rep max (Epley), from sets of 1–12 reps with weight on the bar.
// A single is the max itself: the formula would add 3% to it.
export const estimate1rm = (weight, reps) =>
  !(weight > 0 && reps >= 1 && reps <= 12) ? null : reps === 1 ? weight : weight * (1 + reps / 30);

// Monday of the week containing `date`, as a local YYYY-MM-DD string.
export function weekStartDate(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Trust the recorded duration when plausible (max 4 h), otherwise rebuild it
// from set and rest timings, as the analytics do.
function sessionMinutes(log) {
  const d = log?.totalDuration;
  if (d != null && d >= 0 && d <= 240) return d;
  let ms = 0;
  if (log?.warmupMs > 0 && log.warmupMs <= 15 * 60 * 1000) ms += log.warmupMs;
  for (const el of (log?.exerciseLogs || [])) {
    for (const s of (el.sets || [])) {
      if (s.setDurationMs > 0 && s.setDurationMs <= 10 * 60 * 1000) ms += s.setDurationMs;
      if (s.restDurationMs > 0 && s.restDurationMs <= 15 * 60 * 1000) ms += s.restDurationMs;
    }
  }
  return ms ? Math.round(ms / 60000) : 0;
}

// Finished, non-skipped sessions that started in the current Monday–Sunday week.
export function weeklyTrainingStats(logs = [], now = new Date()) {
  const weekStart = weekStartDate(now);
  const start = new Date(weekStart + 'T00:00:00');
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  let minutes = 0, workouts = 0;
  for (const log of logs || []) {
    if (log?.skipped) continue;
    if (!log?.endedAt && log?.totalDuration == null) continue;
    const started = new Date(log.startedAt);
    if (Number.isNaN(started.getTime()) || started < start || started >= end) continue;
    minutes += sessionMinutes(log);
    workouts += 1;
  }
  return { weekStart, minutes, workouts };
}

export function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}
