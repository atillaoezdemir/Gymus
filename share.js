// share.js — what a member shows on the leaderboard beyond time and workouts,
// for those who turned that on: sets this week, estimated maxes, the programme
// and how far a running workout is. No weights per set, notes or check-ins.

import { db, getAllLogs } from './db.js';
import { social, api, ready } from './social.js';
import { weekStartDate } from './stats.js';
import { LIFTS } from './social-rules.js';

const SENT_KEY = 'gymus-shared-profile';
const LIVE_KEY = 'gymus-shared-live';
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

const plainName = name => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();

// Epley, from real sets of 1–12 reps with weight on the bar
const estimate = (weight, reps) => reps === 1 ? weight : weight * (1 + reps / 30);

export function liftMaxes(logs, now = new Date()) {
  const since = now.getTime() - 84 * 86_400_000;   // the last twelve weeks
  const best = Object.fromEntries(LIFTS.map(l => [l.id, null]));
  for (const log of logs) {
    if (log.skipped || new Date(log.startedAt).getTime() < since) continue;
    for (const ex of log.exerciseLogs || []) {
      const lift = LIFTS.find(l => l.names.includes(plainName(ex.exerciseName)));
      if (!lift) continue;
      for (const s of ex.sets || []) {
        if (s.skipped || !(s.weight > 0) || !(s.reps >= 1 && s.reps <= 12)) continue;
        best[lift.id] = Math.max(best[lift.id] || 0, Math.round(estimate(s.weight, s.reps) * 2) / 2);
      }
    }
  }
  return best;
}

export function weeklySets(logs, weekStart) {
  const start = new Date(weekStart + 'T00:00:00');
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  let sets = 0;
  for (const log of logs) {
    const at = new Date(log.startedAt);
    if (log.skipped || at < start || at >= end) continue;
    for (const ex of log.exerciseLogs || []) sets += (ex.sets || []).filter(s => !s.skipped).length;
  }
  return sets;
}

async function buildProfile() {
  const weekStart = weekStartDate();
  const logs = await getAllLogs();
  const state = await db.appState.get(1);
  const program = state?.activeProgramId ? await db.programs.get(state.activeProgramId) : null;
  const templates = program ? await db.sessionTemplates.where('programId').equals(program.id).sortBy('sessionIndex') : [];
  return {
    weekStart,
    sets: weeklySets(logs, weekStart),
    lifts: liftMaxes(logs),
    programme: program ? {
      name: program.name,
      sessions: templates.map(t => ({
        name: t.name,
        exercises: (t.exercises || []).map(e => ({ name: e.name, sets: e.defaultSets || 3 })),
      })),
    } : null,
  };
}

// `force` is the moment the user turns sharing on
export async function publishProfile({ force = false } = {}) {
  await ready();
  if (social.status === 'local' || (!force && !social.sharing)) return;
  const profile = await buildProfile();
  const sent = JSON.stringify(profile);
  if (!force && read(SENT_KEY) === sent) return;
  await api('/profile', { method: 'PUT', body: profile });
  write(SENT_KEY, sent);
  social.setSharing(true);
}

export async function stopSharing() {
  await api('/profile', { method: 'DELETE' });
  write(SENT_KEY, '');
  write(LIVE_KEY, '');
  social.setSharing(false);
}

// Called on every save of a running workout; a request goes out only when the
// number of exercises left changes. null: the workout is over.
export async function reportLive(live) {
  if (!social.sharing || social.status === 'local') return;
  const sent = JSON.stringify(live);
  if (read(LIVE_KEY) === sent) return;
  write(LIVE_KEY, sent);
  try { await api('/live', { method: 'PUT', body: { live } }); }
  catch { write(LIVE_KEY, ''); }   // try again at the next save
}
