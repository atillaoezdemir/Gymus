// setup.js — Programme views (menu: "Programme")

import {
  saveProgram, getTemplates, saveTemplate, deleteTemplate,
  deleteActiveProgram, getAppState, patchAppState, db
} from './db.js';
import { DrumPicker, vFooterSpace } from './components.js';
import { parseProgramme, AI_PROMPT } from './programme-text.js';
import { suggestExercises } from './exercise-names.js';
import { sync } from './sync.js';
import { SyncInvite } from './sync-invite.js';

const { ref, computed, reactive, watch, onMounted } = Vue;

function genId() {
  return ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
}

function blankExercise() {
  return { id: genId(), name: '', defaultSets: 3 };
}

// ── Backup: export / restore ─────────────────────────────────────────────────
const TABLES = ['programs', 'sessionTemplates', 'sessionLogs', 'appState', 'exerciseDefaults', 'measurements'];

const ICON_DOWNLOAD = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>`;
const ICON_RESTORE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V9"/><path d="M7 14l5-5 5 5"/><path d="M5 4h14"/></svg>`;
const ICON_CHEVRON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;

const ICON_INFO = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r="0.6" fill="currentColor"/></svg>`;

const ICON_PLUS = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;
const ICON_X = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>`;

const ICON_GRIP = `<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true" style="display:block"><circle cx="3" cy="3" r="1.5"/><circle cx="7" cy="3" r="1.5"/><circle cx="3" cy="8" r="1.5"/><circle cx="7" cy="8" r="1.5"/><circle cx="3" cy="13" r="1.5"/><circle cx="7" cy="13" r="1.5"/></svg>`;

const ICON_GRIP_LG = `<svg width="12" height="20" viewBox="0 0 12 20" fill="currentColor" aria-hidden="true" style="display:block"><circle cx="3" cy="4" r="2"/><circle cx="9" cy="4" r="2"/><circle cx="3" cy="10" r="2"/><circle cx="9" cy="10" r="2"/><circle cx="3" cy="16" r="2"/><circle cx="9" cy="16" r="2"/></svg>`;

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Restoring wipes the device, so the file is read and checked first and the
// user confirms with the numbers in front of them before anything is cleared.
const RestoreBackup = {
  props: { variant: { type: String, default: 'row' }, hasData: Boolean },
  setup(props) {
    const pending = ref(null);   // { name, data, logs, sessions }
    const error = ref('');
    const busy = ref(false);
    const showInfo = ref(false);
    async function pick(e) {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      error.value = '';
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.programs) || !Array.isArray(data.sessionTemplates)) throw new Error();
        pending.value = { name: file.name, data, logs: data.sessionLogs?.length || 0, sessions: data.sessionTemplates.length };
      } catch {
        error.value = "That file isn't a Gymus backup.";
      }
    }
    async function confirm() {
      busy.value = true;
      try {
        const { data } = pending.value;
        await db.transaction('rw', [...TABLES.map(t => db[t]), db.syncMeta], async () => {
          for (const t of TABLES) {
            // A backup from before measurements existed leaves them alone
            if (t === 'measurements' && !data[t]) continue;
            await db[t].clear();
            if (data[t]?.length) await db[t].bulkAdd(JSON.parse(JSON.stringify(data[t])));
          }
          // What was synced no longer describes this phone: compare afresh, and
          // let the restored data win over the account's copy
          const synced = await db.syncMeta.get('_state');
          await db.syncMeta.clear();
          if (synced) await db.syncMeta.put({ ...synced, cursor: 0, preferLocal: true });
        });
        location.reload();
      } catch (err) {
        busy.value = false;
        pending.value = null;
        error.value = 'Restore failed: ' + err.message;
      }
    }
    return { sync, pending, error, busy, showInfo, pick, confirm, plural, ICON_RESTORE, ICON_CHEVRON, ICON_INFO };
  },
  template: `
    <div>
      <div v-if="pending" class="card confirm-card">
        <p style="font-weight:700; margin-bottom:4px;">Restore this backup?</p>
        <p class="text-sm text-secondary" style="line-height:1.45; margin-bottom:14px;">
          {{ pending.name }} has {{ plural(pending.sessions, 'session template') }} and {{ plural(pending.logs, 'logged workout') }}.
          <template v-if="hasData"> Everything currently on this device will be replaced.</template>
          <template v-if="sync.on"> Workouts saved to your account come back with the next sync.</template>
        </p>
        <div class="flex gap-2">
          <button class="btn btn-sm btn-ghost" :disabled="busy" @click="pending=null">Cancel</button>
          <button :class="['btn btn-sm', hasData ? 'btn-danger' : 'btn-primary']" :disabled="busy" @click="confirm">{{ busy ? 'Restoring…' : (hasData ? 'Replace my data' : 'Restore') }}</button>
        </div>
      </div>

      <div v-else-if="variant==='link'">
        <div class="link-row">
          <label class="text-link">
            Have a backup? Restore it
            <input type="file" accept=".json,application/json" hidden @change="pick">
          </label>
          <button class="info-btn" :aria-expanded="showInfo" aria-label="What is a backup?" @click="showInfo=!showInfo">
            <span v-html="ICON_INFO"></span>
          </button>
        </div>
        <p v-if="showInfo" class="info-note">
          A backup is a file you saved from Gymus, for example on your old phone. Restoring it brings back your programme and workout history.
        </p>
      </div>

      <label v-else class="action-row">
        <span class="action-row-icon" v-html="ICON_RESTORE"></span>
        <span class="action-row-text">
          <span class="action-row-title">Restore from backup</span>
          <span class="action-row-sub">{{ hasData ? 'Replaces all data on this device' : 'Load a Gymus backup file' }}</span>
        </span>
        <span class="action-row-chev" v-html="ICON_CHEVRON"></span>
        <input type="file" accept=".json,application/json" hidden @change="pick">
      </label>

      <p v-if="error" class="text-sm mt-2" :style="{ color: 'var(--danger)', textAlign: variant==='link' ? 'center' : 'left' }">{{ error }}</p>
    </div>
  `
};

export async function saveBackup() {
  const out = {};
  for (const t of TABLES) out[t] = await db[t].toArray();
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `gymus-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const ImportExportView = {
  props: { activeTemplateId: { type: Number, default: null } },
  components: { RestoreBackup },
  setup() {
    const counts = ref(null);
    const exported = ref(false);
    Promise.all([db.programs.count(), db.sessionLogs.count(), db.measurements.where('date').above('0000-00-00').count()])
      .then(([programs, logs, measured]) => { counts.value = { programs, logs, measured }; });
    const hasData = computed(() => !!counts.value && (counts.value.programs > 0 || counts.value.logs > 0 || counts.value.measured > 0));

    async function doExport() {
      await saveBackup();
      exported.value = true;
    }
    return { sync, counts, hasData, exported, doExport, plural, ICON_DOWNLOAD, ICON_CHEVRON };
  },
  template: `
    <div v-if="counts">
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">{{ sync.on ? 'Your workouts are also saved to your account. A backup file is still worth keeping.' : 'Your data lives only on this device. Save a backup file to keep it safe or move it to another phone.' }}</p>

      <button v-if="hasData" class="action-row mb-2" @click="doExport">
        <span class="action-row-icon" v-html="ICON_DOWNLOAD"></span>
        <span class="action-row-text">
          <span class="action-row-title">{{ exported ? 'Backup saved' : 'Save backup' }}</span>
          <span class="action-row-sub">Programme, {{ plural(counts.logs, 'logged workout') }} and measurements as a JSON file</span>
        </span>
        <span class="action-row-chev" v-html="ICON_CHEVRON"></span>
      </button>

      <div v-if="activeTemplateId != null" class="card" style="border-color:var(--accent); background:var(--bg-card-alt); padding:14px 16px;">
        <p class="text-sm" style="font-weight:600; margin-bottom:2px;">Session in progress</p>
        <p class="text-xs text-secondary" style="line-height:1.45;">Restoring replaces all data, including the session you're doing now. Finish it first.</p>
      </div>
      <RestoreBackup v-else :has-data="hasData" />
    </div>
  `
};


// ── Exercise name with suggestions ───────────────────────────────────────────
// Names the user already has, in the programme or in past workouts
const ownNames = ref([]);
async function loadOwnNames() {
  const [templates, logs] = await Promise.all([db.sessionTemplates.toArray(), db.sessionLogs.toArray()]);
  const names = [
    ...templates.flatMap(t => (t.exercises || []).map(e => e.name)),
    ...logs.reverse().flatMap(l => (l.exerciseLogs || []).map(e => e.exerciseName)),
  ];
  ownNames.value = [...new Set(names.map(n => n?.trim()).filter(Boolean))];
}

// While a name is being typed, its whole card stays in view just above the pinned
// footer or the keyboard: the page slides up only as far as the card needs, and
// back down as the suggestions get fewer. Under the last card "Add exercise" stays
// in view too; onRows tells how many suggestions fit. One card is followed at a time.
const MAX_EXERCISES = 20;   // in one session
const ROW = 45, MAX_ROWS = 4;   // .ex-suggest button height
let follower = null;
function followCard(card, onRows) {
  const scroller = card.closest('.main-content');
  if (!scroller) return null;
  const start = scroller.scrollTop;
  follower?.stop();
  const GAP = 8;    // the space between cards, so nothing of the next item peeks out
  const footer = scroller.querySelector('.footer-bar');
  const adder = scroller.querySelector('.add-slot');
  const vv = window.visualViewport;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const room = scroller.appendChild(document.createElement('div'));   // lets the last card rise above the keyboard
  // Taking over from another card: stay exactly where that one left the page
  room.style.height = Math.max(0, Math.ceil(start + scroller.clientHeight - scroller.scrollHeight)) + 'px';
  scroller.scrollTop = start;
  let base = scroller.scrollTop, pos = base, set = base;
  let frame = 0, last = 0, releasedAt = 0, releasing = 0;

  function step(now) {
    frame = 0;
    if (!card.isConnected) return stop();
    // Scrolled by something else (finger, browser): carry on from there
    if (Math.abs(scroller.scrollTop - set) > 2) pos = scroller.scrollTop;
    const view = scroller.getBoundingClientRect(), box = card.getBoundingClientRect();
    let top = view.top, bottom = footer ? footer.getBoundingClientRect().top : view.bottom;
    if (vv && !releasedAt) {
      top = Math.max(top, vv.offsetTop);
      bottom = Math.min(bottom, vv.offsetTop + vv.height);
    }
    const at = scroller.scrollTop;
    const natural = Math.max(0, scroller.scrollHeight - room.offsetHeight - scroller.clientHeight);
    const below = adder?.getBoundingClientRect();
    const end = below && below.top >= box.bottom && below.top - box.bottom < 40 ? below.bottom : box.bottom;
    const list = card.querySelector('.ex-suggest');
    const listSpace = list ? list.offsetHeight + parseFloat(getComputedStyle(list).marginTop) : 0;
    const spare = bottom - top - 2 * GAP - (end - box.top - listSpace) - 8;
    if (!releasedAt) onRows(Math.min(MAX_ROWS, Math.max(1, Math.floor(spare / ROW))));
    const showBottom = at + end + GAP - bottom;
    const showTop = at + box.top - GAP - top;       // a card taller than the view keeps its name visible
    const target = Math.max(0, Math.min(Math.max(Math.min(base, natural), showBottom), showTop));

    const dt = last ? Math.min(50, now - last) : 16;
    last = now;
    pos += (target - pos) * (still ? 1 : 1 - Math.exp(-dt / 45));
    const settled = Math.abs(target - pos) < 0.5;
    if (settled) pos = target;
    room.style.height = Math.max(0, Math.ceil(pos - natural)) + 'px';
    scroller.scrollTop = pos;
    set = scroller.scrollTop;

    if (!settled || (releasedAt && now - releasedAt < 400)) wake();
    else { last = 0; if (releasedAt) stop(); }
  }
  function wake() { if (!frame) frame = requestAnimationFrame(step); }
  // The user scrolls by hand: that becomes the resting place
  function byHand() { cancelAnimationFrame(frame); frame = 0; last = 0; base = pos = set = scroller.scrollTop; }

  const sizes = new ResizeObserver(wake);
  sizes.observe(card);
  if (footer) sizes.observe(footer);
  vv?.addEventListener('resize', wake);
  vv?.addEventListener('scroll', wake);
  scroller.addEventListener('touchmove', byHand, { passive: true });
  scroller.addEventListener('wheel', byHand, { passive: true });
  scroller.style.overflowAnchor = 'none';

  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(releasing);
    sizes.disconnect();
    vv?.removeEventListener('resize', wake);
    vv?.removeEventListener('scroll', wake);
    scroller.removeEventListener('touchmove', byHand);
    scroller.removeEventListener('wheel', byHand);
    scroller.style.overflowAnchor = '';
    room.remove();
    if (follower === self) follower = null;
  }
  // Typing is over: ease back to where the page would rest, then let go. The short
  // wait keeps a button that was tapped to end the typing under the finger.
  function release() { releasing = setTimeout(() => { releasedAt = performance.now(); wake(); }, 120); }
  const self = { stop, release };
  follower = self;
  wake();
  return self;
}

// The list unfolds under the name while typing; free text is always fine.
const ExerciseNameField = {
  props: { modelValue: String, autofocus: Boolean },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const typing = ref(false);
    const input = ref(null);
    const rows = ref(MAX_ROWS);
    const matches = computed(() => typing.value ? suggestExercises(props.modelValue || '', ownNames.value, rows.value) : []);
    function onInput(e) { typing.value = true; emit('update:modelValue', e.target.value); }
    function choose(name) {
      emit('update:modelValue', name);
      typing.value = false;
      input.value.blur();
    }
    let following = null;
    function onFocus() { following = followCard(input.value.closest('.card'), n => { rows.value = n; }); }
    function hide() { typing.value = false; }
    function onBlur() { hide(); following?.release(); following = null; }
    onMounted(() => { if (props.autofocus) input.value.focus({ preventScroll: true }); });
    return { ROW, input, matches, onInput, choose, hide, onFocus, onBlur };
  },
  template: `
    <div class="ex-name">
      <div class="flex items-center">
        <input ref="input" class="ex-name-input" maxlength="50" :value="modelValue" placeholder="Exercise name" aria-label="Exercise name"
          autocomplete="off" autocorrect="off" enterkeyhint="done"
          @input="onInput" @focus="onFocus" @blur="onBlur" @keydown.enter="$event.target.blur()" @keydown.esc="hide" />
        <slot></slot>
      </div>
      <!-- mousedown.prevent keeps the field focused, so the list is still there for the click -->
      <div class="ex-suggest" :style="{ height: matches.length * ROW + 'px', marginTop: matches.length ? '8px' : 0 }" @mousedown.prevent>
        <button v-for="name in matches" :key="name" type="button" @click="choose(name)">{{ name }}</button>
      </div>
    </div>
  `
};

// ── Smooth drag-to-reorder ───────────────────────────────────────────────────
// The list is not reordered while dragging: the held item follows the finger
// and the items it passes slide out of the way. On release the item glides
// into its slot, then the array is reordered with animations off for a frame.
const SLIDE = 'transform 240ms cubic-bezier(.2, .8, .2, 1)';
function useDragSort(listRef, selector, commit) {
  const st = reactive({ from: -1, to: -1, offset: 0, settling: false, frozen: false });
  let startY = 0, rects = [], shift = 0;

  const point = e => (e.touches ? e.touches[0] : e).clientY;

  function start(e, idx) {
    if (st.settling) return;
    const els = [...listRef.value.querySelectorAll(selector)];
    rects = els.map(el => el.getBoundingClientRect());
    if (rects.length < 2) return;
    const gap = idx + 1 < rects.length ? rects[idx + 1].top - rects[idx].bottom : rects[idx].top - rects[idx - 1].bottom;
    shift = rects[idx].height + gap;
    startY = point(e);
    Object.assign(st, { from: idx, to: idx, offset: 0 });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', end);
  }

  function move(e) {
    if (st.from < 0) return;
    e.preventDefault();
    const r = rects[st.from];
    const min = rects[0].top - r.top, max = rects[rects.length - 1].bottom - r.bottom;
    st.offset = Math.min(max, Math.max(min, point(e) - startY));
    // Swap once the held item's leading edge crosses a neighbour's midline, so
    // items of different heights can always pass each other.
    const top = r.top + st.offset, bottom = r.bottom + st.offset;
    let to = st.from;
    for (let i = st.from + 1; i < rects.length; i++) if (bottom > rects[i].top + rects[i].height / 2) to = i;
    for (let i = st.from - 1; i >= 0; i--) if (top < rects[i].top + rects[i].height / 2) to = i;
    st.to = to;
  }

  function end() {
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', end);
    if (st.from < 0) return;
    const { from, to } = st;
    const r = rects[from];
    st.settling = true;
    st.offset = to > from ? rects[to].bottom - r.bottom : to < from ? rects[to].top - r.top : 0;
    setTimeout(() => {
      st.frozen = true;
      if (to !== from) commit(from, to);
      Object.assign(st, { from: -1, to: -1, offset: 0, settling: false });
      requestAnimationFrame(() => requestAnimationFrame(() => { st.frozen = false; }));
    }, 240);
  }

  function style(i) {
    if (st.from < 0) return st.frozen ? { transition: 'none' } : {};
    if (i === st.from) {
      return { transform: `translateY(${st.offset}px)`, transition: st.settling ? SLIDE : 'none', position: 'relative', zIndex: 10, boxShadow: 'var(--shadow-lg)' };
    }
    let y = 0;
    if (st.from < i && i <= st.to) y = -shift;
    else if (st.to <= i && i < st.from) y = shift;
    return { transform: y ? `translateY(${y}px)` : '', transition: SLIDE };
  }

  return { start, style, state: st };
}

// ── Session editor step (one session at a time) ───────────────────────────────
const SessionEditor = {
  props: { session: Object, index: Number, total: Number, reviewing: Boolean },
  emits: ['next', 'prev', 'update'],
  components: { DrumPicker, ExerciseNameField },
  directives: { footerSpace: vFooterSpace },
  setup(props, { emit }) {
    const editingIdx = ref(null);
    const sessionName = ref(props.session.name || '');
    const addedId = ref(null);   // the exercise just added: its name field takes the focus

    watch(() => props.session, (newSession) => {
      sessionName.value = newSession.name || '';
    });

    function updateName() {
      emit('update', { ...props.session, name: sessionName.value });
    }

    function addExercise() {
      const exercises = [...(props.session.exercises || [])];
      const ex = blankExercise();
      exercises.push(ex);
      addedId.value = ex.id;
      emit('update', { ...props.session, name: sessionName.value, exercises });
    }

    function removeExercise(idx) {
      const exercises = props.session.exercises.filter((_, i) => i !== idx);
      emit('update', { ...props.session, name: sessionName.value, exercises });
    }

    const unnamedEx = () => (props.session.exercises || []).some(ex => !ex.name?.trim());
    const listEl = ref(null);
    const exSort = useDragSort(listEl, '.ex-card', (from, to) => {
      const exercises = [...props.session.exercises];
      exercises.splice(to, 0, exercises.splice(from, 1)[0]);
      emit('update', { ...props.session, name: sessionName.value, exercises });
    });

    function canNext() { return sessionName.value.trim() && props.session.exercises?.length > 0 && !unnamedEx(); }

    // Says exactly what is still missing, so the disabled button never feels arbitrary.
    const missing = computed(() => {
      const noName = !sessionName.value.trim();
      const noEx = !(props.session.exercises?.length > 0);
      if (noName && noEx) return 'Name the session and add an exercise to continue';
      if (noName) return 'Name the session to continue';
      if (noEx) return 'Add an exercise to continue';
      if (unnamedEx()) return 'Name every exercise to continue';
      return '';
    });

    function next() {
      if (!canNext()) return;
      emit('update', { ...props.session, name: sessionName.value.trim() });
      emit('next');
    }

    return { MAX_EXERCISES, editingIdx, sessionName, addedId, addExercise, removeExercise, canNext, next, updateName, missing, listEl, exSort, ICON_PLUS, ICON_X, ICON_GRIP_LG };
  },
  template: `
    <div>
      <p class="step-caption">Session {{ index + 1 }} of {{ total }}</p>
      <div class="step-bars">
        <div v-for="i in total" :key="i" :class="['step-bar', i-1<index ? 'done' : '', i-1===index ? 'current' : '']"></div>
      </div>

      <label class="field-label" for="session-name">Session name</label>
      <input id="session-name" class="title-input mb-6" maxlength="40" v-model="sessionName" @blur="updateName" placeholder="e.g. Legs" autocomplete="off" />

      <p class="field-label">Exercises</p>
      <p v-if="!session.exercises?.length" class="text-sm text-secondary mb-3" style="line-height:1.45;">
        List the exercises you do in this session. You'll log weights and reps while training.
      </p>

      <div ref="listEl">
      <div v-for="(ex, i) in session.exercises" :key="ex.id" class="card mb-2 ex-card"
        :style="exSort.style(i)">
        <div v-if="session.exercises.length > 1" class="drag-handle card-grip" aria-label="Drag to reorder exercise"
          @touchstart.prevent="exSort.start($event, i)" @mousedown.prevent="exSort.start($event, i)" v-html="ICON_GRIP_LG"></div>
        <ExerciseNameField v-model="ex.name" :autofocus="ex.id === addedId" class="mb-2">
          <button class="icon-btn text-danger ex-card-x" aria-label="Remove exercise" @click="removeExercise(i)" v-html="ICON_X"></button>
        </ExerciseNameField>
        <div class="flex gap-4">
          <div style="flex:1;">
            <span class="text-xs text-secondary" style="font-weight:600; letter-spacing:1px; text-transform:uppercase; display:block; text-align:center;">Sets</span>
            <DrumPicker v-model="ex.defaultSets" :small="true" :min="1" :max="20" />
          </div>
        </div>
      </div>
      </div>
      <button v-if="!(session.exercises?.length >= MAX_EXERCISES)" class="add-slot" @click="addExercise">
        <span v-html="ICON_PLUS"></span> Add exercise
      </button>
      <p v-else class="footer-hint mt-4">{{ MAX_EXERCISES }} exercises is the most for one session.</p>

      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <p v-if="missing" class="footer-hint">{{ missing }}</p>
        <div class="flex gap-2">
          <button v-if="index > 0 && !reviewing" class="btn btn-outline" style="flex:1;" @click="$emit('prev')">Previous</button>
          <button class="btn btn-primary" style="flex:1;" :disabled="!canNext()" @click="next">
            {{ reviewing ? 'Back to review' : index === total - 1 ? 'Review' : 'Continue' }}
          </button>
        </div>
      </div>
    </div>
  `
};

// ── Configure Cycle View ──────────────────────────────────────────────────────
export const ConfigureCycleView = {
  props: { hasProgram: Boolean },
  components: { DrumPicker, SessionEditor, RestoreBackup, SyncInvite },
  directives: { footerSpace: vFooterSpace },
  emits: ['saved'],
  setup(_, { emit }) {
    loadOwnNames();
    const step = ref('count');  // 'count' | 'paste' | 'sessions' | 'summary'
    const sessionCount = ref(3);
    const sessions = ref([]);
    const curIdx = ref(0);
    const saving = ref(false);

    // ── Programme pasted as text: read it, then hand it to the review ─────────
    const pasteText = ref('');
    const pasteError = ref('');
    const copied = ref(false);
    const imported = ref(null);   // { notes: [text] } once a pasted programme is under review

    async function copyPrompt() {
      try {
        await navigator.clipboard.writeText(AI_PROMPT);
        copied.value = true;
        setTimeout(() => { copied.value = false; }, 2500);
      } catch {
        pasteError.value = "Couldn't copy. Your browser blocked the clipboard.";
      }
    }

    function readPaste() {
      const found = parseProgramme(pasteText.value);
      if (!found.sessions.length) {
        pasteError.value = 'No exercises found. Put each one on its own line, like “Bench Press 4x8”.';
        return;
      }
      pasteError.value = '';
      sessions.value = found.sessions.map((s, i) => ({
        tempId: genId(), name: s.name, sessionIndex: i,
        exercises: s.exercises.map(e => ({ ...blankExercise(), name: e.name, defaultSets: e.sets }))
      }));
      sessionCount.value = sessions.value.length;
      const assumed = found.sessions.flatMap(s => s.exercises).filter(e => e.assumed).map(e => e.name);
      const notes = [];
      if (found.firstWeekOnly) notes.push('Only the first week was taken, because a cycle repeats by itself.');
      if (assumed.length) notes.push(`No set count found, so set to 3: ${assumed.join(', ')}.`);
      if (found.skipped.length) notes.push(`Left out: ${found.skipped.join(', ')}.`);
      imported.value = { notes };
      removed.value = null;
      step.value = 'summary';
    }

    function confirmCount() {
      imported.value = null;
      sessions.value = Array.from({ length: sessionCount.value }, (_, i) => ({
        tempId: genId(), name: '', exercises: [], sessionIndex: i
      }));
      curIdx.value = 0;
      step.value = 'sessions';
    }

    function updateSession(updated) {
      sessions.value[curIdx.value] = { ...sessions.value[curIdx.value], ...updated };
    }

    // Editing one session from the review returns straight to the review.
    const reviewing = ref(false);
    function nextSession() {
      if (reviewing.value) { reviewing.value = false; step.value = 'summary'; return; }
      if (curIdx.value < sessionCount.value - 1) curIdx.value++;
      else step.value = 'summary';
    }
    function editSession(idx) {
      curIdx.value = idx;
      reviewing.value = true;
      step.value = 'sessions';
    }

    function prevSession() { if (curIdx.value > 0) curIdx.value--; }

    // ── Review management ─────────────────────────────────────────
    // Removing is one tap, so it can always be undone from the footer.
    const removed = ref(null);   // { kind, item, sIdx, eIdx, sessionId, label }
    let removedTimer = null;
    function remember(entry) {
      removed.value = entry;
      clearTimeout(removedTimer);
      removedTimer = setTimeout(() => { removed.value = null; }, 6000);
    }

    function reindex() {
      sessions.value.forEach((s, i) => { s.sessionIndex = i; });
      sessionCount.value = sessions.value.length;
    }

    function deleteSession(idx) {
      if (sessions.value.length <= 1) return;
      const [item] = sessions.value.splice(idx, 1);
      reindex();
      remember({ kind: 'session', item, sIdx: idx, label: item.name });
    }
    function deleteExercise(sIdx, eIdx) {
      const session = sessions.value[sIdx];
      const item = session.exercises[eIdx];
      const exercises = session.exercises.filter((_, i) => i !== eIdx);
      sessions.value[sIdx] = { ...session, exercises };
      remember({ kind: 'exercise', item, eIdx, sessionId: session.tempId, label: item.name });
    }

    function undoRemove() {
      const r = removed.value;
      if (!r) return;
      if (r.kind === 'session') {
        sessions.value.splice(Math.min(r.sIdx, sessions.value.length), 0, r.item);
        reindex();
      } else {
        const sIdx = sessions.value.findIndex(s => s.tempId === r.sessionId);
        if (sIdx !== -1) {
          const exercises = [...sessions.value[sIdx].exercises];
          exercises.splice(Math.min(r.eIdx, exercises.length), 0, r.item);
          sessions.value[sIdx] = { ...sessions.value[sIdx], exercises };
        }
      }
      removed.value = null;
      clearTimeout(removedTimer);
    }

    const saveMissing = computed(() => {
      const empty = sessions.value.find(s => !s.exercises?.length);
      return empty ? `Add an exercise to ${empty.name || 'every session'} or remove it` : '';
    });

    const reviewList = ref(null);
    const sessionSort = useDragSort(reviewList, '.review-card', (from, to) => {
      sessions.value.splice(to, 0, sessions.value.splice(from, 1)[0]);
      reindex();
    });

    // Save programme (iterates sessions array correctly)
    async function saveProg() {
      if (saveMissing.value) return;
      saving.value = true;
      try {
        const pid = await saveProgram('My Programme', sessionCount.value);
        for (let i = 0; i < sessions.value.length; i++) {
          const s = sessions.value[i];
          // JSON round-trip strips Vue reactive proxies — required for IndexedDB structured clone
          const exercises = JSON.parse(JSON.stringify(s.exercises || []));
          await saveTemplate({ programId: pid, sessionIndex: i, name: s.name, exercises });
        }
        emit('saved');
      } finally { saving.value = false; }
    }

    const pasteInfo = ref(false);

    return { pasteInfo, ICON_INFO, pasteText, pasteError, copied, imported, copyPrompt, readPaste, step, sessionCount, sessions, curIdx, confirmCount, updateSession, nextSession, prevSession, deleteSession, deleteExercise, reviewList, sessionSort, saveProg, saving, reviewing, editSession, removed, undoRemove, saveMissing, plural, ICON_GRIP, ICON_GRIP_LG, ICON_X };
  },
  template: `
    <div>
      <!-- STEP: Count -->
      <transition name="slide-up" mode="out-in">
        <div v-if="step === 'count'" key="count">
          <p class="section-title">Configure training cycle</p>
          <div class="card" style="padding:32px 24px;">
            <DrumPicker v-model="sessionCount" :min="1" :max="30" />
            <p style="text-align:center; margin-top:12px; font-size:14px; color:var(--text-secondary);">
              session{{ sessionCount !== 1 ? 's' : '' }} per cycle
            </p>
          </div>
          <button class="btn btn-primary mt-4" @click="confirmCount">Confirm</button>
          <div class="link-row mt-2">
            <button class="text-link" @click="step='paste'">Have a programme as text? Paste it</button>
            <button class="info-btn" :aria-expanded="pasteInfo" aria-label="What is a programme as text?" @click="pasteInfo=!pasteInfo">
              <span v-html="ICON_INFO"></span>
            </button>
          </div>
          <p v-if="pasteInfo" class="info-note">
            A plan written out in words, for example by an AI assistant or in your notes, with one exercise per line like "Bench Press 4x8". Gymus reads the sessions, exercises and set counts, and you check them before saving.
          </p>
          <RestoreBackup v-if="!hasProgram" variant="link" />
          <SyncInvite v-if="!hasProgram" />
        </div>

        <!-- STEP: Paste -->
        <div v-else-if="step === 'paste'" key="paste">
          <p class="section-title">Paste a programme</p>
          <p class="text-sm text-secondary mb-4" style="line-height:1.45;">From an AI assistant, a note or a table. Gymus takes the sessions, exercises and set counts; you check them before saving.</p>
          <textarea class="input paste-area" v-model="pasteText" aria-label="Programme text" autocomplete="off" autocorrect="off" spellcheck="false"
            placeholder="Day 1: Push&#10;Bench Press 4x8&#10;Lateral Raise 3x12&#10;&#10;Day 2: Pull&#10;Lat Pulldown 4x10" @input="pasteError=''"></textarea>
          <button class="text-action mt-2" style="color:var(--accent-dark);" @click="copyPrompt" aria-live="polite">{{ copied ? 'Copied. Paste it into your AI assistant' : 'Copy a prompt for your AI assistant' }}</button>

          <div class="footer-bar-spacer" v-footer-space></div>
          <div class="footer-bar">
            <p v-if="pasteError" class="footer-hint" role="alert">{{ pasteError }}</p>
            <div class="flex gap-2">
              <button class="btn btn-outline" style="flex:1;" @click="step='count'">Back</button>
              <button class="btn btn-primary" style="flex:1;" :disabled="!pasteText.trim()" @click="readPaste">Review</button>
            </div>
          </div>
        </div>

        <!-- STEP: Sessions -->
        <div v-else-if="step === 'sessions'" key="sessions">
          <SessionEditor
            :session="sessions[curIdx]"
            :index="curIdx"
            :total="sessionCount"
            :reviewing="reviewing"
            @update="updateSession"
            @next="nextSession"
            @prev="prevSession"
          />
        </div>

        <!-- STEP: Summary -->
        <div v-else-if="step === 'summary'" key="summary">
          <p class="section-title">Review your cycle</p>
          <p class="text-sm text-secondary mb-4" style="line-height:1.45;">You'll train these sessions in this order, then start again. Drag to reorder; tap Edit to change exercises.</p>
          <div v-if="imported" class="mb-4">
            <p v-for="n in imported.notes" :key="n" class="text-sm text-secondary paste-note">{{ n }}</p>
            <button class="text-link paste-back" @click="step='paste'">Back to the text</button>
          </div>

          <div ref="reviewList">
          <div v-for="(s, sIdx) in sessions" :key="s.tempId" class="card review-card" :style="sessionSort.style(sIdx)">
            <div class="drag-handle review-grip" aria-label="Drag to reorder session"
              @touchstart.prevent="sessionSort.start($event, sIdx)"
              @mousedown.prevent="sessionSort.start($event, sIdx)" v-html="ICON_GRIP_LG"></div>
            <div class="review-row review-row--head">
              <span class="review-num">{{ sIdx + 1 }}</span>
              <p class="review-title">{{ s.name }}</p>
              <button class="review-edit" @click="editSession(sIdx)">Edit</button>
              <button v-if="sessions.length > 1" class="review-x" :aria-label="'Remove ' + s.name" @click="deleteSession(sIdx)" v-html="ICON_X"></button>
            </div>

            <div v-for="ex in s.exercises" :key="ex.id" class="review-row review-row--ex">
              <span class="review-ex">{{ ex.name }}</span>
              <span class="review-sets">{{ plural(ex.defaultSets, 'set') }}</span>
            </div>
            <p v-if="!s.exercises.length" class="review-empty">No exercises left. <button class="text-link" style="display:inline; padding:0;" @click="editSession(sIdx)">Add some</button></p>
          </div>
          </div>

          <div class="footer-bar-spacer" v-footer-space></div>
          <div class="footer-bar">
            <div v-if="removed" class="undo-bar">
              <span>Removed “{{ removed.label }}”</span>
              <button @click="undoRemove">Undo</button>
            </div>
            <p v-else-if="saveMissing" class="footer-hint">{{ saveMissing }}</p>
            <button class="btn btn-accent" :disabled="saving || !!saveMissing" @click="saveProg">
              {{ saving ? 'Saving…' : 'Save programme' }}
            </button>
          </div>
        </div>
      </transition>
    </div>
  `
};

// ── Edit Existing Programme ───────────────────────────────────────────────────
export const EditProgrammeView = {
  props: { program: Object, templates: Array, activeTemplateId: { type: Number, default: null } },
  emits: ['deleted', 'refresh'],
  components: { DrumPicker, ExerciseNameField },
  directives: { footerSpace: vFooterSpace },
  setup(props, { emit }) {
    loadOwnNames();
    const confirmDelete = ref(false);
    const editingTpl = ref(null);

    async function doDelete() {
      await deleteActiveProgram();
      emit('deleted');
    }

    function startEditTpl(tpl) { editingTpl.value = JSON.parse(JSON.stringify(tpl)); confirmDeleteTpl.value = false; }

    // A new session goes to the end of the cycle
    function startNewTpl() {
      editingTpl.value = { programId: props.program.id, sessionIndex: props.templates.length, name: '', exercises: [blankExercise()] };
      confirmDeleteTpl.value = false;
    }

    // Sessions per cycle follows the number of sessions
    async function syncCount(n) { await db.programs.update(props.program.id, { sessionCount: n }); }

    // ── Renamed exercises with history: ask whether that history follows the new name
    const renameQueue = ref([]);     // [{ ex, from, to, logs }]
    const renameAsk = computed(() => renameQueue.value[0] || null);
    let renameChoices = [];

    async function saveTpl() {
      if (tplMissing.value) return;
      const t = editingTpl.value;
      const before = props.templates.find(x => x.id === t.id);
      const renamed = (before?.exercises || []).map(old => {
        const ex = t.exercises.find(e => e.id === old.id);
        return ex && ex.name.trim() !== old.name.trim() ? { ex, from: old.name.trim(), to: ex.name.trim() } : null;
      }).filter(Boolean);
      if (renamed.length) {
        const logs = await db.sessionLogs.toArray();
        for (const r of renamed) {
          r.logs = logs.filter(l => (l.exerciseLogs || []).some(el => el.exerciseId === r.ex.id && (el.sets || []).some(st => !st.skipped))).length;
        }
      }
      renameChoices = [];
      renameQueue.value = renamed.filter(r => r.logs);
      if (!renameQueue.value.length) await commitTpl();
    }
    async function answerRename(keep) {
      renameChoices.push({ ...renameQueue.value[0], keep });
      renameQueue.value = renameQueue.value.slice(1);
      if (!renameQueue.value.length) await commitTpl();
    }
    // Backdrop tap: go back to editing without saving
    function cancelRename() { renameQueue.value = []; renameChoices = []; }

    async function commitTpl() {
      const t = editingTpl.value;
      const logs = renameChoices.length ? await db.sessionLogs.toArray() : [];
      for (const c of renameChoices) {
        if (c.keep) {
          // Past logs take the new name, so History and Analytics read the same
          for (const l of logs) {
            let hit = false;
            for (const el of (l.exerciseLogs || [])) if (el.exerciseId === c.ex.id) { el.exerciseName = c.to; hit = true; }
            if (hit) await db.sessionLogs.put(l);
          }
        } else {
          // A new identity: the old logs stay under the old name as a separate exercise
          c.ex.id = genId();
        }
      }
      renameChoices = [];
      const isNew = !t.id;
      await saveTemplate(t);
      if (isNew) await syncCount(props.templates.length + 1);
      emit('refresh');
      editingTpl.value = null;
    }

    // ── Deleting a session: logged workouts keep their own copy of names and sets
    const confirmDeleteTpl = ref(false);
    async function deleteTpl() {
      const t = editingTpl.value;
      const idx = props.templates.findIndex(x => x.id === t.id);
      await deleteTemplate(t.id);
      const rest = props.templates.filter(x => x.id !== t.id);
      for (let i = 0; i < rest.length; i++) if (rest[i].sessionIndex !== i) await db.sessionTemplates.update(rest[i].id, { sessionIndex: i });
      await syncCount(rest.length);
      // Keep "what's next" pointing at the same session; if that was the one deleted,
      // the next one in the rotation is up (the first of the next cycle after the last)
      const st = await getAppState();
      let cur = st.currentSessionIndex || 0, cycle = st.currentCycleNumber || 1;
      if (idx < cur) cur--;
      else if (idx === cur && cur >= rest.length) { cur = 0; cycle++; }
      await patchAppState({ currentSessionIndex: cur, currentCycleNumber: cycle });
      confirmDeleteTpl.value = false;
      editingTpl.value = null;
      emit('refresh');
    }

    const addedId = ref(null);   // the exercise just added: its name field takes the focus
    function addEx() {
      const ex = blankExercise();
      editingTpl.value.exercises.push(ex);
      addedId.value = ex.id;
    }

    function removeEx(i) { editingTpl.value.exercises.splice(i, 1); }

    const tplMissing = computed(() => {
      const t = editingTpl.value;
      if (!t) return '';
      if (!t.name?.trim()) return 'Name the session to save';
      if (!t.exercises?.length) return 'Add an exercise to save';
      if (t.exercises.some(ex => !ex.name?.trim())) return 'Name every exercise to save';
      return '';
    });

    return { confirmDelete, doDelete, editingTpl, startEditTpl, startNewTpl, saveTpl, addedId, addEx, removeEx, tplMissing,
      renameAsk, answerRename, cancelRename, confirmDeleteTpl, deleteTpl, MAX_EXERCISES, plural, ICON_PLUS, ICON_X };
  },
  template: `
    <div>
      <div class="flex items-center justify-between mb-4">
        <div>
          <p class="section-title" style="margin-bottom:2px;">{{ program.name }}</p>
          <p class="text-sm text-secondary">{{ program.sessionCount }} sessions per cycle</p>
        </div>
      </div>

      <div v-if="activeTemplateId != null" class="card mb-4" style="border-color:var(--accent); background:var(--bg-card-alt); padding:14px 16px;">
        <p class="text-sm" style="font-weight:600; margin-bottom:2px;">Session in progress</p>
        <p class="text-xs text-secondary" style="line-height:1.45;">The session you're doing now can't be edited and the programme can't be deleted until you finish it. Other sessions can still be edited.</p>
      </div>

      <!-- Template list -->
      <div v-if="!editingTpl">
        <div v-for="tpl in templates" :key="tpl.id" class="card mb-3">
          <div class="flex items-center justify-between">
            <div>
              <p style="font-weight:700; font-size:16px;">{{ tpl.name }}</p>
              <p class="text-xs text-secondary mt-1">{{ plural(tpl.exercises?.length || 0, 'exercise') }}</p>
            </div>
            <span v-if="tpl.id === activeTemplateId" class="text-xs text-muted" style="font-weight:600;">In progress</span>
            <button v-else class="btn btn-sm btn-outline" style="width:auto;" @click="startEditTpl(tpl)">Edit</button>
          </div>
        </div>
        <button class="add-slot" @click="startNewTpl"><span v-html="ICON_PLUS"></span> Add session</button>

        <template v-if="activeTemplateId == null">
          <button v-if="!confirmDelete" class="text-action text-danger mt-4" @click="confirmDelete=true">Delete programme</button>
          <div v-else class="card mt-4" style="border-color:var(--danger); background:var(--danger-light);">
            <p class="text-sm mb-3" style="color:var(--danger); font-weight:600;">Delete this programme? This won't remove historical logs.</p>
            <div class="flex gap-2">
              <button class="btn btn-danger" style="flex:1;" @click="doDelete">Yes, delete</button>
              <button class="btn btn-ghost"  style="flex:1;" @click="confirmDelete=false">Cancel</button>
            </div>
          </div>
        </template>
      </div>

      <!-- Editing a template -->
      <div v-else>
        <div class="flex items-center justify-between mb-4" style="border-bottom: 2px solid var(--border); padding-bottom: 8px;">
          <input v-model="editingTpl.name" class="title-input" maxlength="40" placeholder="Session name" style="border:none; padding:0; flex:1;" />
          <button class="icon-btn" aria-label="Close" @click="editingTpl=null" v-html="ICON_X"></button>
        </div>

        <div v-for="(ex, i) in editingTpl.exercises" :key="ex.id" class="card mb-2" style="padding:12px; border:1px solid var(--border);">
          <ExerciseNameField v-model="ex.name" :autofocus="ex.id === addedId" class="mb-2">
            <button class="icon-btn text-danger" aria-label="Remove exercise" @click="removeEx(i)" v-html="ICON_X"></button>
          </ExerciseNameField>
          <div class="flex gap-4">
            <div style="flex:1;">
              <span class="text-xs text-secondary" style="font-weight:600; letter-spacing:1px; text-transform:uppercase; display:block; text-align:center;">Sets</span>
              <DrumPicker v-model="ex.defaultSets" :small="true" :min="1" :max="20" />
            </div>
          </div>
        </div>
        <button v-if="editingTpl.exercises.length < MAX_EXERCISES" class="add-slot" @click="addEx"><span v-html="ICON_PLUS"></span> Add exercise</button>
        <p v-else class="footer-hint mt-4">{{ MAX_EXERCISES }} exercises is the most for one session.</p>

        <!-- The actions stay in reach however long the list is -->
        <div class="footer-bar-spacer" v-footer-space></div>
        <div class="footer-bar">
          <p v-if="tplMissing" class="footer-hint">{{ tplMissing }}</p>
          <button class="btn btn-accent" :disabled="!!tplMissing" @click="saveTpl">{{ editingTpl.id ? 'Save changes' : 'Add session' }}</button>
          <!-- Rare and destructive: plain text, confirmed before anything goes -->
          <button v-if="editingTpl.id && templates.length > 1" class="text-action text-danger" @click="confirmDeleteTpl=true">Delete this session</button>
        </div>

        <div v-if="confirmDeleteTpl" class="overlay-backdrop" @click.self="confirmDeleteTpl=false">
          <div class="bottom-sheet">
            <p class="text-sm mb-3" style="color:var(--danger); font-weight:600; text-align:center;">Delete {{ editingTpl.name || 'this session' }}? Workouts you already logged stay in your history.</p>
            <div class="flex gap-2">
              <button class="btn btn-danger" style="flex:1;" @click="deleteTpl">Yes, delete</button>
              <button class="btn btn-ghost" style="flex:1;" @click="confirmDeleteTpl=false">Cancel</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Renamed an exercise that has history: one question per exercise -->
      <div v-if="renameAsk" class="overlay-backdrop" @click.self="cancelRename">
        <div class="bottom-sheet">
          <p style="font-size:20px; font-weight:700; text-align:center; margin-bottom:6px;">{{ renameAsk.from }} → {{ renameAsk.to }}</p>
          <p class="text-sm text-secondary" style="text-align:center; line-height:1.45; margin-bottom:20px;">
            {{ renameAsk.from }} has {{ plural(renameAsk.logs, 'logged workout') }}. Should they count as {{ renameAsk.to }}?
          </p>
          <button class="btn btn-accent mb-3" @click="answerRename(true)">Yes, keep the history</button>
          <button class="btn btn-ghost" @click="answerRename(false)">No, start a new record</button>
        </div>
      </div>
    </div>
  `
};

// ── Setup Root ────────────────────────────────────────────────────────────────
export const SetupView = {
  props: { program: Object, templates: Array, activeTemplateId: { type: Number, default: null } },
  emits: ['saved', 'refresh'],
  components: { ConfigureCycleView, EditProgrammeView },
  setup(props, { emit }) {
    const tab = ref(props.program ? 'edit' : 'configure');
    // Creating or deleting a programme changes which tabs exist
    watch(() => !!props.program, has => { tab.value = has ? 'edit' : 'configure'; });
    // New programme created → tell App to reload data AND navigate to session
    function onSaved() { emit('saved'); }
    // Template edited / programme deleted → just reload data, stay on Setup
    function onDeleted() { tab.value = 'configure'; emit('refresh'); }
    function onRefresh() { emit('refresh'); }
    return { tab, onSaved, onDeleted, onRefresh };
  },
  template: `
    <div class="main-content">
      <!-- Backup lives in Settings: it is rare and about the whole device, not the programme -->
      <transition name="fade" mode="out-in">
        <ConfigureCycleView v-if="!program || tab==='configure'" key="cfg" :has-program="!!program" @saved="onSaved" />
        <EditProgrammeView  v-else-if="tab==='edit'" key="edit" :program="program" :templates="templates" :active-template-id="activeTemplateId" @deleted="onDeleted" @refresh="onRefresh" />
      </transition>
    </div>
  `
};
