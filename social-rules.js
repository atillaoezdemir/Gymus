// social-rules.js — limits and validation for Music, Events and the
// Leaderboard. Shared by the app (social.js) and the server (worker/index.js),
// so both sides accept exactly the same input. No browser or server APIs here.

export const LIMITS = { displayName: 40, title: 120, artist: 120, place: 120, link: 500, note: 500, email: 254 };
export const MAX_WAITING_INVITES = 5;

const trimTo = (v, max) => String(v ?? '').trim().slice(0, max);

export function validateMusicPost(input = {}) {
  const value = {
    displayName: trimTo(input.displayName, LIMITS.displayName),
    title: trimTo(input.title, LIMITS.title),
    artist: trimTo(input.artist, LIMITS.artist),
    link: trimTo(input.link, LIMITS.link),
    note: trimTo(input.note, LIMITS.note),
  };
  if (!value.displayName) return { error: 'Set your name in Settings first.' };
  if (!value.title) return { error: 'Add the song title.' };
  if (value.link && !/^https?:\/\/\S+$/i.test(value.link)) return { error: 'The link must start with http:// or https://.' };
  return { value };
}

export function validateEvent(input = {}) {
  const value = {
    displayName: trimTo(input.displayName, LIMITS.displayName),
    title: trimTo(input.title, LIMITS.title),
    place: trimTo(input.place, LIMITS.place),
    startsAt: String(input.startsAt ?? ''),
  };
  if (!value.displayName) return { error: 'Set your name in Settings first.' };
  if (!value.title) return { error: 'Give the event a name.' };
  const when = new Date(value.startsAt);
  if (!value.startsAt || Number.isNaN(when.getTime())) return { error: 'Pick a date and time.' };
  value.startsAt = when.toISOString();
  return { value };
}

export const RSVP_STATUSES = ['going', 'not_going'];

export function validateRsvp(input = {}) {
  const value = {
    displayName: trimTo(input.displayName, LIMITS.displayName),
    status: input.status ?? null,
  };
  if (!value.displayName) return { error: 'Set your name in Settings first.' };
  if (value.status !== null && !RSVP_STATUSES.includes(value.status)) return { error: 'Unknown answer.' };
  return { value };
}

export function validateLeaderboardRow(input = {}) {
  const value = {
    displayName: trimTo(input.displayName, LIMITS.displayName),
    weekStart: String(input.weekStart ?? ''),
    minutes: Math.round(Number(input.minutes)),
    workouts: Math.round(Number(input.workouts)),
  };
  if (!value.displayName) return { error: 'Set your name in Settings first.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.weekStart)) return { error: 'Bad week.' };
  // A week has 10,080 minutes; nobody logs more than a few workouts a day
  if (!(value.minutes >= 0 && value.minutes <= 10080)) return { error: 'Bad training time.' };
  if (!(value.workouts >= 0 && value.workouts <= 50)) return { error: 'Bad workout count.' };
  return { value };
}

export function validateInvite(input = {}) {
  const value = { email: String(input.email ?? '').trim().toLowerCase() };
  if (value.email.length > LIMITS.email || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value.email)) {
    return { error: 'That is not an e-mail address.' };
  }
  return { value };
}

// Shared profiles: the lifts an estimated max is shown for, by exercise name
export const LIFTS = [
  { id: 'bench', label: 'Bench', names: ['bench press', 'barbell bench press', 'flat bench press'] },
  { id: 'squat', label: 'Squat', names: ['squat', 'back squat', 'barbell squat'] },
  { id: 'deadlift', label: 'Deadlift', names: ['deadlift', 'sumo deadlift', 'conventional deadlift'] },
  { id: 'ohp', label: 'Press', names: ['overhead press', 'barbell overhead press', 'military press', 'ohp'] },
];

const count = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
const list = (v, max) => Array.isArray(v) ? v.slice(0, max) : [];

export function validateShared(input = {}) {
  const weekStart = String(input.weekStart ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { error: 'Bad week.' };
  const value = { weekStart, sets: count(input.sets, 1000), programme: null };
  for (const { id } of LIFTS) {
    const kg = Number(input.lifts?.[id]);
    value[id] = kg > 0 && kg <= 600 ? kg : null;
  }
  if (input.programme) {
    value.programme = {
      name: trimTo(input.programme.name, 80),
      sessions: list(input.programme.sessions, 14).map(s => ({
        name: trimTo(s?.name, 80),
        exercises: list(s?.exercises, 30).map(e => ({ name: trimTo(e?.name, 80), sets: count(e?.sets, 20) })),
      })),
    };
  }
  return { value };
}

export function validateLive(input = {}) {
  const live = input.live;
  if (live == null) return { value: null };
  const total = count(live.total, 30);
  return { value: { session: trimTo(live.session, 80), total, left: count(live.left, total) } };
}

export function validateProfile(input = {}) {
  const value = { displayName: trimTo(input.displayName, LIMITS.displayName) };
  if (!value.displayName) return { error: 'Your name cannot be empty.' };
  return { value };
}
