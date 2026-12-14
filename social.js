// social.js — data layer for the shared corners of Gymus: Music, Events and
// the weekly Leaderboard.
//
// The views only talk to the functions exported here. For now they run on a
// LOCAL backend: everything stays in this browser's localStorage, so the
// screens can be designed and tested before a server is chosen. Connecting a
// server (e.g. a Cloudflare Worker + D1) later means writing a second backend
// with the same methods and switching `backend` below; the views stay as they
// are. Workout data (programmes, sessions) never goes through this module.

const LOCAL_KEY = 'gymus-social-local';
const NAME_KEY = 'gymus-display-name';
const DEVICE_KEY = 'gymus-device-id';

export const LIMITS = { displayName: 40, title: 120, artist: 120, place: 120, link: 500, note: 500 };

// ── Profile (per device) ─────────────────────────────────────────────────────

export function readDisplayName() {
  try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
}

export function saveDisplayName(name) {
  const clean = String(name || '').trim().slice(0, LIMITS.displayName);
  try { localStorage.setItem(NAME_KEY, clean); } catch { /* private mode */ }
  return clean;
}

function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return 'local'; }
}

// ── Validation (shared by every backend) ─────────────────────────────────────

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
  if (value.link && !/^https?:\/\//i.test(value.link)) return { error: 'The link must start with http:// or https://.' };
  return { value };
}

export function validateEvent(input = {}) {
  const value = {
    displayName: trimTo(input.displayName, LIMITS.displayName),
    title: trimTo(input.title, LIMITS.title),
    place: trimTo(input.place, LIMITS.place),
    startsAt: input.startsAt,
  };
  if (!value.displayName) return { error: 'Set your name in Settings first.' };
  if (!value.title) return { error: 'Give the event a name.' };
  if (!value.startsAt || Number.isNaN(new Date(value.startsAt).getTime())) return { error: 'Pick a date and time.' };
  return { value };
}

// ── Local backend ────────────────────────────────────────────────────────────

function readLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
    return { music: d.music || [], events: d.events || [], rsvps: d.rsvps || [], board: d.board || [] };
  } catch { return { music: [], events: [], rsvps: [], board: [] }; }
}

function writeLocal(data) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
}

const localBackend = {
  kind: 'local',
  me() { return deviceId(); },

  async listMusicPosts() {
    return readLocal().music.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async createMusicPost(post) {
    const data = readLocal();
    const row = { id: crypto.randomUUID(), userId: this.me(), createdAt: new Date().toISOString(), ...post };
    data.music.push(row);
    writeLocal(data);
    return row;
  },
  async deleteMusicPost(id) {
    const data = readLocal();
    data.music = data.music.filter(p => p.id !== id);
    writeLocal(data);
  },

  async listEvents() {
    const { events, rsvps } = readLocal();
    return { events, rsvps };
  },
  async createEvent(event) {
    const data = readLocal();
    const row = { id: crypto.randomUUID(), creatorId: this.me(), createdAt: new Date().toISOString(), ...event };
    data.events.push(row);
    writeLocal(data);
    return row;
  },
  async deleteEvent(id) {
    const data = readLocal();
    data.events = data.events.filter(e => e.id !== id);
    data.rsvps = data.rsvps.filter(r => r.eventId !== id);
    writeLocal(data);
  },
  async setRsvp({ eventId, displayName, status }) {
    const data = readLocal();
    const userId = this.me();
    data.rsvps = data.rsvps.filter(r => !(r.eventId === eventId && r.userId === userId));
    if (status) data.rsvps.push({ eventId, userId, displayName, status, updatedAt: new Date().toISOString() });
    writeLocal(data);
  },

  async getLeaderboard(weekStart) {
    return readLocal().board.filter(r => r.weekStart === weekStart);
  },
  async publishLeaderboardRow({ displayName, weekStart, minutes, workouts }) {
    const data = readLocal();
    const userId = this.me();
    data.board = data.board.filter(r => !(r.userId === userId && r.weekStart === weekStart));
    data.board.push({ userId, displayName, weekStart, minutes, workouts, updatedAt: new Date().toISOString() });
    writeLocal(data);
  },
  async leaveLeaderboard() {
    const data = readLocal();
    const userId = this.me();
    data.board = data.board.filter(r => r.userId !== userId);
    writeLocal(data);
  },
};

// Swap here when a server backend exists.
const backend = localBackend;

// ── Public API used by the views ─────────────────────────────────────────────

export const isConnected = () => backend.kind !== 'local';
export const myUserId = () => backend.me();

export const listMusicPosts = () => backend.listMusicPosts();
export const createMusicPost = post => backend.createMusicPost(post);
export const deleteMusicPost = id => backend.deleteMusicPost(id);

export async function listEvents({ now = new Date() } = {}) {
  const { events, rsvps } = await backend.listEvents();
  // Events stay listed until the end of the day they happen on
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  const upcoming = events
    .filter(e => new Date(e.startsAt) >= cutoff)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { events: upcoming, rsvps };
}
export const createEvent = event => backend.createEvent(event);
export const deleteEvent = id => backend.deleteEvent(id);
export const setRsvp = vote => backend.setRsvp(vote);

const JOINED_KEY = 'gymus-leaderboard-joined';
export function isLeaderboardJoined() {
  try { return localStorage.getItem(JOINED_KEY) === '1'; } catch { return false; }
}
export async function getLeaderboard(weekStart) {
  const rows = await backend.getLeaderboard(weekStart);
  return rows.slice().sort((a, b) => b.minutes - a.minutes || b.workouts - a.workouts);
}
export async function joinLeaderboard(row) {
  await backend.publishLeaderboardRow(row);
  try { localStorage.setItem(JOINED_KEY, '1'); } catch { /* ignore */ }
}
export async function publishLeaderboardRow(row) {
  if (isLeaderboardJoined()) await backend.publishLeaderboardRow(row);
}
export async function leaveLeaderboard() {
  await backend.leaveLeaderboard();
  try { localStorage.removeItem(JOINED_KEY); } catch { /* ignore */ }
}
