// sync.js — keeps the programme and the logged workouts in step with the
// account, for people who turned sync on in Settings.
//
// The phone stays the source the app reads and writes; this module only copies.
// It never runs while a workout is in progress, and sends nothing per set.
//
// What travels: one document for the programme (with its sessions and where
// you are in the cycle), one per logged workout and one per day of body
// measurements. Local numeric ids stay on
// the device; sessions are matched by a permanent `uid`, workouts by the
// moment they started.
//
// What changed is worked out by comparing each document with the fingerprint
// it had when last synced (table syncMeta), so no screen has to report edits.
// Both live in IndexedDB: if the data is lost, so are the fingerprints, and the
// phone then downloads instead of deleting anything.

import { db } from './db.js';
import { api, social, ready } from './social.js';
import { SYNC_LIMITS, canDelete } from './sync-rules.js';

const { reactive, watch } = Vue;

const STATE = '_state';   // { key, on, off, owner, epoch, cursor, kinds, preferLocal, keepProgramme, lastAt }
// Raised when a new kind of document appears: the phone then reads the account
// from the start once, to get what an older version was not sent
const KINDS = 2;

// state: 'idle' | 'syncing' | 'offline' | 'signed-out' | 'other-account' | 'error'
export const sync = reactive({ on: false, state: 'idle', lastAt: null, error: '' });

const readState = async () => (await db.syncMeta.get(STATE)) || { key: STATE, on: false, cursor: 0 };
const writeState = async patch => db.syncMeta.put({ ...(await readState()), ...patch });

export async function loadSyncState() {
  const s = await readState();
  sync.on = !!s.on;
  sync.lastAt = s.lastAt || null;
}

// ── Documents ────────────────────────────────────────────────────────────────

const stable = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

// FNV-1a over two seeds: only used to notice that a document changed
function fingerprint(text) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return `${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

const logKey = log => 'log:' + new Date(log.startedAt).toISOString();

// Everything on this phone as documents: key → { data, hash }
async function localDocs() {
  const docs = new Map();
  const add = (key, doc) => { const data = stable(doc); docs.set(key, { data, hash: fingerprint(data) }); };

  const state = await db.appState.get(1);
  const templates = await db.sessionTemplates.toArray();
  for (const t of templates) {
    if (!t.uid) { t.uid = crypto.randomUUID(); await db.sessionTemplates.update(t.id, { uid: t.uid }); }
  }

  const program = state?.activeProgramId ? await db.programs.get(state.activeProgramId) : null;
  if (program) {
    add('programme', {
      name: program.name,
      sessionCount: program.sessionCount,
      createdAt: program.createdAt,
      cycle: state.currentCycleNumber,
      sessionIndex: state.currentSessionIndex,
      templates: templates.filter(t => t.programId === program.id)
        .sort((a, b) => a.sessionIndex - b.sessionIndex)
        .map(({ id, programId, _sessionCount, ...t }) => t),
    });
  }

  const uidById = new Map(templates.map(t => [t.id, t.uid]));
  for (const log of await db.sessionLogs.toArray()) {
    if (!log.startedAt) continue;
    if (!log.templateUid && uidById.has(log.templateId)) {
      log.templateUid = uidById.get(log.templateId);
      await db.sessionLogs.update(log.id, { templateUid: log.templateUid });
    }
    const { id, templateId, ...doc } = log;
    add(logKey(log), doc);
  }
  for (const { id, ...doc } of await db.measurements.toArray()) add('measure:' + doc.date, doc);
  return docs;
}

async function applyProgramme(doc) {
  const state = await db.appState.get(1);
  const current = state.activeProgramId ? await db.programs.get(state.activeProgramId) : null;
  const old = current ? await db.sessionTemplates.where('programId').equals(current.id).toArray() : [];

  if (!doc) {   // deleted on another device
    await db.sessionTemplates.bulkDelete(old.map(t => t.id));
    if (current) await db.programs.delete(current.id);
    await db.appState.update(1, { activeProgramId: null, currentCycleNumber: 1, currentSessionIndex: 0 });
    return;
  }

  const row = { name: doc.name, sessionCount: doc.sessionCount, createdAt: doc.createdAt };
  let programId = current?.id;
  if (current) await db.programs.update(programId, row);
  else programId = await db.programs.add(row);

  // A session that is already here keeps its local id
  const idByUid = new Map(old.filter(t => t.uid).map(t => [t.uid, t.id]));
  const kept = new Set();
  for (const t of doc.templates || []) {
    const id = idByUid.get(t.uid);
    if (id != null) { kept.add(id); await db.sessionTemplates.put({ ...t, id, programId }); }
    else await db.sessionTemplates.add({ ...t, programId });
  }
  await db.sessionTemplates.bulkDelete(old.filter(t => !kept.has(t.id)).map(t => t.id));
  await db.appState.update(1, { activeProgramId: programId, currentCycleNumber: doc.cycle || 1, currentSessionIndex: doc.sessionIndex || 0 });
}

// Point every workout at its session on this phone, for "last time" and history
async function relinkLogs() {
  const templates = await db.sessionTemplates.toArray();
  const byUid = new Map(templates.map(t => [t.uid, t.id]));
  const byName = new Map(templates.map(t => [t.name, t.id]));
  await db.sessionLogs.toCollection().modify(log => {
    const id = byUid.get(log.templateUid) ?? byName.get(log.sessionName) ?? log.templateId ?? null;
    if (id !== log.templateId) log.templateId = id;
  });
}

const tables = () => [db.programs, db.sessionTemplates, db.sessionLogs, db.measurements, db.appState, db.syncMeta];

// Merge what came from the account. Where both sides changed, this phone wins
// if it had synced that document before (it is the newer edit); on a first sync
// the account wins, unless a backup was just restored here.
// Returns null if a workout is in progress, else whether anything changed.
function merge(records, preferLocal, keepProgramme) {
  return db.transaction('rw', tables(), async () => {
    if ((await db.appState.get(1))?.activeSessionLog) return null;
    const local = await localDocs();
    const meta = new Map((await db.syncMeta.toArray()).filter(m => m.key !== STATE).map(m => [m.key, m.hash]));
    const logIds = new Map((await db.sessionLogs.toArray()).filter(l => l.startedAt).map(l => [logKey(l), l.id]));
    const applied = [];

    // Programme first, so workouts can be linked to its sessions
    records.sort((a, b) => (b.id === 'programme') - (a.id === 'programme'));
    for (const r of records) {
      const here = local.get(r.id)?.hash;
      const last = meta.get(r.id);
      if (r.deleted) {
        // Only something this phone had synced, and not changed since
        if (r.id === 'programme' && here && here === last) { await applyProgramme(null); applied.push(r.id); }
        if (r.id.startsWith('measure:') && here && here === last) {
          await db.measurements.where('date').equals(r.id.slice(8)).delete();
          applied.push(r.id);
        }
        if (here === last) await db.syncMeta.delete(r.id);
        continue;
      }
      let doc;
      try { doc = JSON.parse(r.data); } catch { continue; }
      const theirs = fingerprint(stable(doc));
      const changedHere = here !== last;
      const keepHere = preferLocal || (keepProgramme && r.id === 'programme');
      if (here === theirs || (changedHere && (last || keepHere))) {
        await db.syncMeta.put({ key: r.id, hash: theirs });
        continue;
      }
      if (r.id === 'programme') await applyProgramme(doc);
      else if (r.id.startsWith('measure:')) {
        const id = (await db.measurements.where('date').equals(doc.date).first())?.id;
        await db.measurements.put({ ...doc, ...(id != null ? { id } : {}) });
      }
      else if (r.id.startsWith('log:')) await db.sessionLogs.put({ ...doc, templateId: null, ...(logIds.has(r.id) ? { id: logIds.get(r.id) } : {}) });
      applied.push(r.id);
    }

    if (applied.length) {
      await relinkLogs();
      const after = await localDocs();
      for (const key of applied) {
        if (after.has(key)) await db.syncMeta.put({ key, hash: after.get(key).hash });
      }
    }
    return applied.length > 0;
  });
}

// What has changed here since the last sync
async function pending() {
  const local = await db.transaction('rw', tables(), localDocs);
  const meta = new Map((await db.syncMeta.toArray()).filter(m => m.key !== STATE).map(m => [m.key, m.hash]));
  const changes = [...local].filter(([key, d]) => meta.get(key) !== d.hash)
    .map(([key, d]) => ({ id: key, data: d.data, hash: d.hash }));
  for (const key of meta.keys()) if (canDelete(key) && !local.has(key)) changes.push({ id: key, data: null });
  return changes;
}

function batches(changes) {
  const out = [];
  let batch = [], chars = 0;
  for (const c of changes) {
    const size = c.data?.length || 0;
    if (size > SYNC_LIMITS.docChars) continue;    // never happens in practice
    if (batch.length && (batch.length >= SYNC_LIMITS.pushCount || chars + size > SYNC_LIMITS.pushChars)) {
      out.push(batch); batch = []; chars = 0;
    }
    batch.push(c); chars += size;
  }
  if (batch.length) out.push(batch);
  return out;
}

// ── One round ────────────────────────────────────────────────────────────────

async function round() {
  let state = await readState();
  if (!state.on) return false;
  if (await ready() === 'local') return false;
  if ((await db.appState.get(1))?.activeSessionLog) return false;
  sync.state = 'syncing';

  // Download
  let cursor = state.kinds === KINDS ? state.cursor || 0 : 0;
  let records = [];
  for (;;) {
    const res = await api(`/sync?since=${cursor}&v=${KINDS}`);
    if (res.off) {   // the account's data was deleted on the server
      await forget();
      return false;
    }
    if (state.owner && state.owner !== res.userId) { sync.state = 'other-account'; return false; }
    if (state.epoch !== res.epoch) {
      // First sync of this phone with this account: compare from the start
      await db.syncMeta.where('key').notEqual(STATE).delete();
      await writeState({ owner: res.userId, epoch: res.epoch, cursor: 0 });
      state = await readState();
      records = [];
      if (cursor) { cursor = 0; continue; }
    }
    records.push(...res.records);
    cursor = res.cursor;
    if (!res.more) break;
  }

  const changed = await merge(records, !!state.preferLocal, !!state.keepProgramme);
  if (changed === null) { sync.state = 'idle'; return false; }   // a workout started meanwhile
  await writeState({ cursor, kinds: KINDS, preferLocal: false, keepProgramme: false });

  // Upload
  for (const batch of batches(await pending())) {
    await api('/sync', { method: 'POST', body: { epoch: state.epoch, changes: batch.map(({ id, data }) => ({ id, data })) } });
    await db.transaction('rw', db.syncMeta, async () => {
      for (const c of batch) {
        if (c.data === null) await db.syncMeta.delete(c.id);
        else await db.syncMeta.put({ key: c.id, hash: c.hash });
      }
    });
  }

  sync.lastAt = new Date().toISOString();
  await writeState({ lastAt: sync.lastAt });
  sync.state = 'idle';
  return changed;
}

let running = null, again = false, timer = 0, lastRun = 0;
const listeners = new Set();
// Called after a sync brought something new, so the screens can reload
export const onSynced = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function syncNow() {
  clearTimeout(timer);
  timer = 0;
  if (running) { again = true; return running; }
  running = (async () => {
    let changed = false;
    try {
      do { again = false; changed = (await round()) || changed; } while (again);
      lastRun = Date.now();
      sync.error = '';
    } catch (err) {
      sync.state = err?.offline ? 'offline' : err?.signedOut ? 'signed-out' : 'error';
      sync.error = err?.message || 'Sync failed.';
      console.warn('[sync]', err);
    }
    running = null;
    if (changed) listeners.forEach(fn => fn());
  })();
  return running;
}

// After an edit: wait for the edits to settle, then send them in one go. Moving
// around the app calls this too, so nothing is requested unless something here
// actually changed.
export function syncSoon(ms = 4000) {
  if (!sync.on) return;
  clearTimeout(timer);
  timer = setTimeout(sendChanges, ms);
}

async function sendChanges() {
  clearTimeout(timer);
  timer = 0;
  if ((await pending()).length) await syncNow();
}

export async function startSync() {
  await loadSyncState();
  window.addEventListener('online', () => { if (sync.on) syncNow(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (timer) sendChanges(); }
    else if (sync.on && Date.now() - lastRun > 5 * 60_000) syncNow();   // look for news
  });
  if (sync.on) syncNow();
  watch(() => social.syncOn, on => { if (on) joinSync(); }, { immediate: true });
}

// The account already agreed to sync: a phone with no programme of its own (new,
// or reinstalled) just starts. One that has a programme is asked first, because
// the account's would replace it, and one switched off here stays off.
async function joinSync() {
  const state = await readState();
  if (state.on || state.off || (state.owner && state.owner !== social.userId)) return;
  if ((await db.appState.get(1))?.activeProgramId) return;
  await writeState({ on: true });
  sync.on = true;
  await syncNow();
}

// ── Turning it on and off ────────────────────────────────────────────────────

// Session names and exercises, enough to tell two programmes apart
const outline = (name, templates) => ({
  name,
  sessions: templates.map(t => t.name),
  signature: JSON.stringify(templates.map(t => [t.name, (t.exercises || []).map(e => [e.name, e.defaultSets])])),
});

// When this phone and the account hold different programmes: both, so the user
// can choose. Otherwise null, and there is nothing to ask.
export async function programmeConflict() {
  const state = await db.appState.get(1);
  const program = state?.activeProgramId ? await db.programs.get(state.activeProgramId) : null;
  if (!program) return null;
  const { data } = await api('/sync/programme');
  if (!data) return null;
  const theirs = JSON.parse(data);
  const mine = await db.sessionTemplates.where('programId').equals(program.id).sortBy('sessionIndex');
  const phone = outline(program.name, mine);
  const account = outline(theirs.name, theirs.templates || []);
  return phone.signature === account.signature ? null : { phone, account };
}

// keep: 'account' or 'phone', once the user chose between two programmes
export async function turnOnSync(keep) {
  await ready();
  const { userId } = await api('/sync/consent', { method: 'POST' });
  const state = await readState();
  if (state.owner && state.owner !== userId) {
    sync.state = 'other-account';
    throw new Error("This phone's workouts belong to another account.");
  }
  await writeState({ on: true, off: false });
  if (keep) {
    // Compare from the start, so the choice applies even if this phone synced before
    await db.syncMeta.delete('programme');
    await writeState({ cursor: 0, keepProgramme: keep === 'phone' });
  }
  sync.on = true;
  social.syncOn = true;
  await syncNow();
}

export async function turnOffSync() {
  clearTimeout(timer);
  await writeState({ on: false, off: true });
  sync.on = false;
  sync.state = 'idle';
}

// The account no longer holds anything: forget what was synced. The workouts
// on this phone stay.
async function forget() {
  await db.syncMeta.clear();
  sync.on = false;
  sync.state = 'idle';
  sync.lastAt = null;
}

export async function deleteServerData() {
  clearTimeout(timer);
  if (running) await running;
  await api('/me/data', { method: 'DELETE' });
  await forget();
  social.forgetProfile();
}
