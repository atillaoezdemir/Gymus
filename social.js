// social.js — data layer for the shared corners of Gymus: Music, Events and
// the weekly Leaderboard. The views only talk to the functions exported here.
//
// Two backends with the same methods:
// - server: the Gymus Worker (worker/index.js) on the same origin, behind
//   Cloudflare Access. Used whenever /api answers, i.e. on Cloudflare.
// - local: this browser's localStorage, for static hosting and local
//   development where there is no /api. Nothing is shared there.
// Workout data (programmes, sessions) never goes through this module.

import { LIMITS, validateMusicPost, validateEvent } from './social-rules.js';
export { LIMITS, validateMusicPost, validateEvent };

const LOCAL_KEY = 'gymus-social-local';
const NAME_KEY = 'gymus-display-name';
const DEVICE_KEY = 'gymus-device-id';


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

// ── Server backend ───────────────────────────────────────────────────────────

class SignedOutError extends Error {
  constructor() { super('Sign in to see what others shared.'); this.signedOut = true; }
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      // Access answers an expired session with a redirect to its sign-in page
      redirect: 'manual',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("You're offline. Try again when you have a connection.");
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) throw new SignedOutError();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The server could not do that.');
  return data;
}

const serverBackend = {
  kind: 'server',
  userId: null,
  me() { return this.userId; },

  async listMusicPosts() { return (await api('/music')).posts; },
  createMusicPost: post => api('/music', { method: 'POST', body: post }),
  async deleteMusicPost(id) { await api('/music/' + encodeURIComponent(id), { method: 'DELETE' }); },

  listEvents: () => api('/events'),
  createEvent: event => api('/events', { method: 'POST', body: event }),
  async deleteEvent(id) { await api('/events/' + encodeURIComponent(id), { method: 'DELETE' }); },
  async setRsvp({ eventId, displayName, status }) {
    await api(`/events/${encodeURIComponent(eventId)}/rsvp`, { method: 'PUT', body: { displayName, status } });
  },

  async getLeaderboard(weekStart) { return (await api('/leaderboard?week=' + weekStart)).rows; },
  async publishLeaderboardRow(row) { await api('/leaderboard', { method: 'PUT', body: row }); },
  async leaveLeaderboard() { await api('/leaderboard', { method: 'DELETE' }); },
};

// ── Which backend ────────────────────────────────────────────────────────────
// Asked once per page load. 'server' and 'signed-out' mean the API exists;
// anything that is not the API (404, an HTML page) means local.

const MODE_KEY = 'gymus-social-mode';
let backend = localBackend;
let status = null;

async function detect() {
  try {
    const res = await fetch('/api/me', { redirect: 'manual', credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
      backend = serverBackend;
      return 'signed-out';
    }
    const isJson = (res.headers.get('Content-Type') || '').includes('application/json');
    if (res.ok && isJson) {
      serverBackend.userId = (await res.json()).userId;
      backend = serverBackend;
      return 'server';
    }
    return 'local';
  } catch {
    // Offline: keep to the backend this device used last time
    if (localStorage.getItem(MODE_KEY) === 'server') { backend = serverBackend; return 'offline'; }
    return 'local';
  }
}

// 'local' | 'server' | 'signed-out' | 'offline'
export async function getStatus({ refresh = false } = {}) {
  if (!status || refresh) {
    status = detect().then(s => {
      try { if (s !== 'offline') localStorage.setItem(MODE_KEY, s === 'local' ? 'local' : 'server'); } catch { /* ignore */ }
      return s;
    });
  }
  return status;
}

export const myUserId = () => backend.me();

// Goes through the Access sign-in page and comes back to the app
export function signIn() {
  location.href = '/api/login?to=' + encodeURIComponent(location.pathname + location.search);
}

// Every call waits for the backend to be known
const call = name => async (...args) => { await getStatus(); return backend[name](...args); };

export const listMusicPosts = call('listMusicPosts');
export const createMusicPost = call('createMusicPost');
export const deleteMusicPost = call('deleteMusicPost');

export async function listEvents({ now = new Date() } = {}) {
  await getStatus();
  const { events, rsvps } = await backend.listEvents();
  // Events stay listed until the end of the day they happen on
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  const upcoming = events
    .filter(e => new Date(e.startsAt) >= cutoff)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return { events: upcoming, rsvps };
}
export const createEvent = call('createEvent');
export const deleteEvent = call('deleteEvent');
export const setRsvp = call('setRsvp');

const JOINED_KEY = 'gymus-leaderboard-joined';
export function isLeaderboardJoined() {
  try { return localStorage.getItem(JOINED_KEY) === '1'; } catch { return false; }
}
export async function getLeaderboard(weekStart) {
  await getStatus();
  const rows = await backend.getLeaderboard(weekStart);
  return rows.slice().sort((a, b) => b.minutes - a.minutes || b.workouts - a.workouts);
}
export async function joinLeaderboard(row) {
  await getStatus();
  await backend.publishLeaderboardRow(row);
  try { localStorage.setItem(JOINED_KEY, '1'); } catch { /* ignore */ }
}
export async function publishLeaderboardRow(row) {
  if (!isLeaderboardJoined()) return;
  await getStatus();
  await backend.publishLeaderboardRow(row);
}
export async function leaveLeaderboard() {
  await getStatus();
  await backend.leaveLeaderboard();
  try { localStorage.removeItem(JOINED_KEY); } catch { /* ignore */ }
}
