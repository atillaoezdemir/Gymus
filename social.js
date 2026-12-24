// social.js — data layer for the shared corners of Gymus: Music, Events and
// the weekly Leaderboard. The views only talk to what is exported here.
//
// Two backends with the same methods:
// - server: the Gymus Worker (worker/index.js) on the same origin, behind
//   Cloudflare Access. Used whenever /api answers, i.e. on Cloudflare.
// - local: this browser's localStorage, for static hosting and local
//   development where there is no /api. Nothing is shared there.
// Workout data (programmes, sessions) never goes through this module.
//
// `social` below is the reactive state the views read: connection status,
// who you are, your name and whether you joined the leaderboard. On the
// server the name and the leaderboard choice are stored per user, so they
// survive a new phone, a new browser or an app added to the home screen
// (which on iOS gets its own storage).
//
// Lists are cached on the device. Views show the cached copy at once and
// swap in the fresh one when it arrives, and still have something to show
// offline.

import { LIMITS, validateMusicPost, validateEvent, validateProfile } from './social-rules.js';
export { LIMITS, validateMusicPost, validateEvent };

const { reactive } = Vue;

const LOCAL_KEY = 'gymus-social-local';
const NAME_KEY = 'gymus-display-name';
const DEVICE_KEY = 'gymus-device-id';
const MODE_KEY = 'gymus-social-mode';     // 'server' | 'local', last seen
const ME_KEY = 'gymus-social-me';         // { userId, admin } from the server
const SHARING_KEY = 'gymus-profile-shared';
const JOINED_KEY = 'gymus-leaderboard-joined';
const PUBLISHED_KEY = 'gymus-leaderboard-published';
const CACHE_PREFIX = 'gymus-cache:';

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode, full */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  json(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } },
};

// status: null while unknown, then 'local' | 'server' | 'signed-out' | 'offline'
export const social = reactive({
  status: null,
  userId: null,
  admin: false,
  displayName: store.get(NAME_KEY) || '',
  joined: store.get(JOINED_KEY) === '1',
  syncOn: false,          // this account has agreed to sync (from the server)
  invitesWaiting: 0,      // admins only: friend requests to answer
  sharing: store.get(SHARING_KEY) === '1',   // shows a profile on the leaderboard
  setSharing(on) {
    this.sharing = on;
    if (on) store.set(SHARING_KEY, '1'); else store.remove(SHARING_KEY);
  },
  // After the account's data was deleted: forget the name and the cached lists
  // here too, or the next start would send the name up again
  forgetProfile() {
    this.displayName = '';
    this.joined = false;
    this.syncOn = false;
    this.setSharing(false);
    for (const key of [NAME_KEY, JOINED_KEY, PUBLISHED_KEY, ...['music', 'events', 'board'].map(k => CACHE_PREFIX + k)]) store.remove(key);
  },
});

export const canUse = status => status === 'local' || status === 'server';

function deviceId() {
  let id = store.get(DEVICE_KEY);
  if (!id) { id = crypto.randomUUID(); store.set(DEVICE_KEY, id); }
  return id;
}

// ── Device cache of the last lists seen ──────────────────────────────────────

const peek = key => store.json(CACHE_PREFIX + key);
function remember(key, data) {
  if (backend.kind === 'server') store.set(CACHE_PREFIX + key, JSON.stringify(data));
}

// ── Local backend ────────────────────────────────────────────────────────────

function readLocal() {
  const d = store.json(LOCAL_KEY) || {};
  return { music: d.music || [], events: d.events || [], rsvps: d.rsvps || [], board: d.board || [] };
}
const writeLocal = data => store.set(LOCAL_KEY, JSON.stringify(data));

const localBackend = {
  kind: 'local',

  async saveProfile() { /* the name lives in localStorage already */ },

  async listMusicPosts() {
    return readLocal().music.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async createMusicPost(post) {
    const data = readLocal();
    const row = { id: crypto.randomUUID(), userId: deviceId(), createdAt: new Date().toISOString(), ...post };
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
    const row = { id: crypto.randomUUID(), creatorId: deviceId(), createdAt: new Date().toISOString(), ...event };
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
    const userId = deviceId();
    data.rsvps = data.rsvps.filter(r => !(r.eventId === eventId && r.userId === userId));
    if (status) data.rsvps.push({ eventId, userId, displayName, status, updatedAt: new Date().toISOString() });
    writeLocal(data);
  },

  async getLeaderboard(weekStart) {
    return readLocal().board.filter(r => r.weekStart === weekStart);
  },
  async publishLeaderboardRow({ displayName, weekStart, minutes, workouts }) {
    const data = readLocal();
    const userId = deviceId();
    data.board = data.board.filter(r => !(r.userId === userId && r.weekStart === weekStart));
    data.board.push({ userId, displayName, weekStart, minutes, workouts, updatedAt: new Date().toISOString() });
    writeLocal(data);
  },
  async leaveLeaderboard() {
    const data = readLocal();
    const userId = deviceId();
    data.board = data.board.filter(r => r.userId !== userId);
    writeLocal(data);
  },
};

// ── Server backend ───────────────────────────────────────────────────────────

class SignedOutError extends Error {
  constructor() { super('Sign in to see what others shared.'); this.signedOut = true; }
}
class OfflineError extends Error {
  constructor() { super("You're offline. Showing what this phone saw last."); this.offline = true; }
}

export async function api(path, { method = 'GET', body } = {}) {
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
    if (social.status === 'server') social.status = 'offline';
    throw new OfflineError();
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    social.status = 'signed-out';
    throw new SignedOutError();
  }
  if (social.status === 'offline' || social.status === 'signed-out') social.status = 'server';
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The server could not do that.');
  return data;
}

const serverBackend = {
  kind: 'server',

  saveProfile: profile => api('/me', { method: 'PUT', body: profile }),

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
// A device that used the server before starts on it straight away (with the
// identity it saw last) and checks /api/me in the background, so opening a
// view costs one request, not two.

let backend = localBackend;

function setName(name) {
  social.displayName = name;
  store.set(NAME_KEY, name);
}
function setJoined(joined) {
  social.joined = joined;
  if (joined) store.set(JOINED_KEY, '1'); else store.remove(JOINED_KEY);
}

function applyMe(me) {
  backend = serverBackend;
  social.userId = me.userId;
  social.admin = !!me.admin;
  social.status = 'server';
  store.set(MODE_KEY, 'server');
  store.set(ME_KEY, JSON.stringify({ userId: me.userId, admin: !!me.admin }));
  // The server keeps the name; a name typed on this device before it knew
  // the server is sent up once
  if (me.displayName) setName(me.displayName);
  else if (social.displayName) serverBackend.saveProfile({ displayName: social.displayName }).catch(() => { });
  setJoined(!!me.boardJoined);
  social.syncOn = !!me.syncOn;
  social.setSharing(!!me.sharing);
  social.invitesWaiting = me.invitesWaiting || 0;
}

async function checkServer() {
  let res;
  try {
    res = await fetch('/api/me', { redirect: 'manual', credentials: 'same-origin', headers: { Accept: 'application/json' } });
  } catch {
    social.status = backend === serverBackend ? 'offline' : 'local';
    return social.status;
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    backend = serverBackend;
    store.set(MODE_KEY, 'server');
    social.status = 'signed-out';
    return social.status;
  }
  const isJson = (res.headers.get('Content-Type') || '').includes('application/json');
  if (res.ok && isJson) {
    applyMe(await res.json());
    return social.status;
  }
  backend = localBackend;
  social.userId = deviceId();
  social.admin = false;
  store.set(MODE_KEY, 'local');
  social.status = 'local';
  return social.status;
}

let readyPromise = null;

// Resolves with the status once a backend is chosen
export function ready() {
  if (readyPromise) return readyPromise;
  const me = store.json(ME_KEY);
  if (store.get(MODE_KEY) === 'server' && me?.userId) {
    backend = serverBackend;
    social.userId = me.userId;
    social.admin = !!me.admin;
    social.status = 'server';
    readyPromise = Promise.resolve('server');
    checkServer();
  } else {
    readyPromise = checkServer();
  }
  return readyPromise;
}

// The sign-in page reloads the app, so remember the screen it was asked from
const RETURN_KEY = 'gymus-after-signin';
export function takeReturn() {
  const saved = store.json(RETURN_KEY);
  store.remove(RETURN_KEY);
  return saved && Date.now() - saved.at < 15 * 60_000 ? saved : null;
}

// Ask the server again who this is (ready() may answer from what it saw last)
export const refreshMe = () => checkServer();

// Goes through the Access sign-in page and comes back to the app
function rememberScreen(forSync = false) {
  store.set(RETURN_KEY, JSON.stringify({ view: document.documentElement.dataset.view || '', page: document.documentElement.dataset.page || '', forSync, at: Date.now() }));
}
export function signIn({ forSync = false } = {}) {
  rememberScreen(forSync);
  location.href = '/api/login?to=' + encodeURIComponent(location.pathname + location.search);
}

// Signed in already: signs out first, so the sign-in page (where a passkey is
// set up) is shown
export async function openPasskeySetup() {
  // Ask first: with a session that has run out, signing out would make them
  // sign in twice
  await checkServer();
  if (social.status === 'signed-out') return signIn();
  rememberScreen();
  location.href = '/api/passkey';
}

// ── Profile ──────────────────────────────────────────────────────────────────

export const readDisplayName = () => social.displayName;

// Saves on this device at once and on the server when there is one
export async function saveDisplayName(name) {
  const { value, error } = validateProfile({ displayName: name });
  if (error) throw new Error(error);
  setName(value.displayName);
  await ready();
  await backend.saveProfile(value);
  return value.displayName;
}

// ── Music ────────────────────────────────────────────────────────────────────

export const peekMusicPosts = () => peek('music');

export async function listMusicPosts() {
  await ready();
  const posts = await backend.listMusicPosts();
  remember('music', posts);
  return posts;
}
export async function createMusicPost(post) { await ready(); return backend.createMusicPost(post); }
export async function deleteMusicPost(id) { await ready(); return backend.deleteMusicPost(id); }

// ── Events ───────────────────────────────────────────────────────────────────

// Events stay listed until the end of the day they happen on
function upcoming(raw, now = new Date()) {
  if (!raw) return null;
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  const events = (raw.events || [])
    .filter(e => new Date(e.startsAt) >= cutoff)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const ids = new Set(events.map(e => e.id));
  return { events, rsvps: (raw.rsvps || []).filter(r => ids.has(r.eventId)) };
}

export const peekEvents = () => upcoming(peek('events'));

export async function listEvents() {
  await ready();
  const raw = await backend.listEvents();
  remember('events', raw);
  return upcoming(raw);
}
export async function createEvent(event) { await ready(); return backend.createEvent(event); }
export async function deleteEvent(id) { await ready(); return backend.deleteEvent(id); }
export async function setRsvp(vote) { await ready(); return backend.setRsvp(vote); }

// ── Leaderboard ──────────────────────────────────────────────────────────────

const byTime = rows => rows.slice().sort((a, b) => b.minutes - a.minutes || b.workouts - a.workouts);

export function peekLeaderboard(weekStart) {
  const cached = peek('board');
  return cached?.weekStart === weekStart ? cached.rows : null;
}

export async function getLeaderboard(weekStart) {
  await ready();
  const rows = byTime(await backend.getLeaderboard(weekStart));
  remember('board', { weekStart, rows });
  return rows;
}

export async function joinLeaderboard(row) {
  await ready();
  await backend.publishLeaderboardRow(row);
  store.set(PUBLISHED_KEY, JSON.stringify(row));
  setJoined(true);
}

// After a workout and when the board opens. Skipped when nothing changed
// since the last time this device sent it.
export async function publishLeaderboardRow(row) {
  await ready();
  if (!social.joined || !canUse(social.status)) return;
  const sent = JSON.stringify(row);
  if (store.get(PUBLISHED_KEY) === sent) return;
  await backend.publishLeaderboardRow(row);
  store.set(PUBLISHED_KEY, sent);
}

export async function leaveLeaderboard() {
  await ready();
  await backend.leaveLeaderboard();
  store.remove(PUBLISHED_KEY);
  setJoined(false);
  social.setSharing(false);
}
