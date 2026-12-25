// session.js — Session tab (pre-session, active session, evaluation)

import {
  getAppState, patchAppState, getAllLogs,
  getLogsForTemplate, getLastLogForTemplate,
  addSessionLog, putSessionLog
} from './db.js';
import { SyncInvite } from './sync-invite.js';
import { DrumPicker, SetIndicator, useStopwatch, ValueWheel, SetEditor, vFooterSpace } from './components.js';
import { keepAwake } from './wake-lock.js';
import { buzz } from './appearance.js';
import { rpeOn, hasRpe } from './effort.js';
import { checkins } from './checkins.js';
import { reportLive } from './share.js';
import { readRestReminder, primeSound, playRestSound } from './sound.js';

const { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

function genId() {
  return ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, c =>
    (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
}

// Reopening a session after this much inactivity pauses the clock for the gap
const STALE_SESSION_MS = 60 * 60 * 1000;

const ICON_CHEVRON_DOWN = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block"><path d="M6 9l6 6 6-6"/></svg>`;

const ICON_TICK = `<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

// Phases that are restored when the Session tab is reopened mid-session
const RESUMABLE_PHASES = ['break', 'in-set', 'data-entry'];   // an old 'post-set' resumes as a break

function fmt2(n) { return String(n).padStart(2, '0'); }
function fmtSecs(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${fmt2(m)}:${fmt2(sec)}` : `${fmt2(m)}:${fmt2(sec)}`;
}

// ── Check-in questions ───────────────────────────────────────────────────────
// Every answer is a whole number from 0 to 10, with both ends named (sleep is
// counted in hours, 0 to 14, where 14 means 14 or more). Before the
// session: how the body arrives (sleep, recovery, pain since last time, stress,
// motivation). After: how the session went. Every question starts blank, so an
// untouched one is never recorded; `first` is where the ruler sits meanwhile,
// and the last answer is only shown beside it.
const LOW = 'Not at all', HIGH = 'Extremely';
export const BEFORE_QUESTIONS = [
  { key: 'sleepTime', q: 'How many hours did you sleep last night?', lo: 'None', hi: 'or more', first: 7, max: 14 },
  { key: 'sleepQuality', q: 'How well did you sleep?', lo: 'Very poorly', hi: 'Excellent', first: 5 },
  { key: 'recovery', q: 'How recovered do you feel?', lo: 'Not at all', hi: 'Fully', first: 5 },
  { key: 'jointPain', q: 'Any joint or tendon pain since your last workout?', lo: 'None', hi: 'Worst', first: 0 },
  { key: 'preWorkoutStress', q: 'How stressed do you feel?', lo: LOW, hi: HIGH, first: 5 },
  { key: 'motivation', q: 'How motivated are you to train?', lo: LOW, hi: HIGH, first: 5 },
];
export const AFTER_QUESTIONS = [
  { key: 'overallSessionRpe', q: 'How hard was the whole session?', lo: 'Rest', hi: 'Maximal', first: 5 },
  { key: 'performance', q: 'How did you perform compared to what you expected?', lo: 'Far worse', hi: 'Far better', first: 5 },
  { key: 'sessionEnjoyment', q: 'How much did you enjoy this session?', lo: LOW, hi: 'Very much', first: 5 },
];

// The finished session beside the last time it was done: minutes, working sets,
// and each exercise's top set against the last one that had it
function buildSummary(log, earlier) {
  const work = el => (el?.sets || []).filter(s => !s.skipped);
  const count = l => (l.exerciseLogs || []).reduce((n, el) => n + work(el).length, 0);
  const top = sets => sets.reduce((a, s) => s.weight > a.weight || (s.weight === a.weight && s.reps > a.reps) ? s : a);
  const signed = (v, unit = '') => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(parseFloat(v.toFixed(2))) + unit;
  const prev = earlier[0] || null;
  const rows = (log.exerciseLogs || []).filter(el => work(el).length).map(el => {
    const now = top(work(el));
    let before = null;
    for (const l of earlier) {
      const found = work((l.exerciseLogs || []).find(e => e.exerciseId === el.exerciseId));
      if (found.length) { before = top(found); break; }
    }
    let delta = 'First time', up = false;
    if (before) {
      const kg = now.weight - before.weight, reps = now.reps - before.reps;
      up = kg > 0 || (!kg && reps > 0);
      delta = kg ? signed(kg, ' kg') : reps ? signed(reps, Math.abs(reps) === 1 ? ' rep' : ' reps') : 'Same';
    }
    return {
      id: el.exerciseId, name: el.exerciseName, delta, up,
      value: now.weight ? `${now.reps} × ${now.weight}` : `${now.reps} reps`,
      before: before ? (before.weight ? `${before.reps} × ${before.weight}` : `${before.reps} reps`) : '',
    };
  });
  const sets = count(log);
  // A duration over four hours is a session that was left open, not training
  const prevMin = prev?.totalDuration > 0 && prev.totalDuration <= 240 ? prev.totalDuration : null;
  return {
    name: log.sessionName,
    prevDate: prev ? new Date(prev.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '',
    facts: [
      { label: 'Minutes', value: log.totalDuration, delta: prevMin == null ? '' : signed(log.totalDuration - prevMin), up: false },
      { label: 'Sets', value: sets, delta: prev ? signed(sets - count(prev)) : '', up: !!prev && sets > count(prev) },
    ],
    rows,
  };
}

// Last answer given to each question, newest session first
async function lastAnswers(keys) {
  const out = {};
  for (const log of await getAllLogs()) {
    const ev = log.evaluation || {};
    for (const k of keys) if (out[k] == null && typeof ev[k] === 'number') out[k] = ev[k];
    if (keys.every(k => out[k] != null)) break;
  }
  return out;
}

// One question per screen, same layout as set entry: progress segments on top,
// the question, a 0–10 wheel with its ends named, Skip / Next in the footer.
export const CheckIn = {
  props: {
    questions: Array,
    finishLabel: { type: String, default: 'Next' },
  },
  emits: ['done'],
  components: { ValueWheel },
  directives: { footerSpace: vFooterSpace },
  setup(props, { emit }) {
    const step = ref(0);
    const reached = ref(0);                 // furthest question seen; going back keeps later ones tappable
    const answers = reactive({});
    const lasts = ref({});
    const val = ref(5);
    const touched = ref(false);
    const skipRow = ref(0);
    const askSkipAll = ref(false);
    const ready = ref(false);
    const cur = computed(() => props.questions[step.value]);
    const last = computed(() => step.value === props.questions.length - 1);

    // Coming back to a question shows the answer given; a new one is blank
    const show = q => { touched.value = answers[q.key] != null; val.value = answers[q.key] ?? q.first; };
    onMounted(async () => {
      lasts.value = await lastAnswers(props.questions.map(q => q.key));
      show(cur.value);
      ready.value = true;
    });

    function go(i) {
      if (i >= props.questions.length) { emit('done', { ...answers }); return; }
      step.value = i;
      reached.value = Math.max(reached.value, i);
      show(cur.value);
    }
    function next() { if (!touched.value) return; answers[cur.value.key] = val.value; skipRow.value = 0; go(step.value + 1); }
    function skip() {
      if (++skipRow.value >= 2) { askSkipAll.value = true; return; }
      answers[cur.value.key] = null;
      go(step.value + 1);
    }
    function skipAll() {
      for (let i = step.value; i < props.questions.length; i++) answers[props.questions[i].key] = null;
      askSkipAll.value = false;
      emit('done', { ...answers });
    }
    function keepGoing() { askSkipAll.value = false; skipRow.value = 0; }
    function jump(i) { skipRow.value = 0; go(i); }
    return { step, reached, answers, cur, last, val, touched, lasts, ready, askSkipAll, next, skip, skipAll, keepGoing, jump };
  },
  template: `
    <div class="entry checkin">
      <!-- Progress segments; tap one already seen to jump to it -->
      <div class="checkin-steps">
        <button v-for="(q, i) in questions" :key="q.key" type="button" class="checkin-step" :disabled="i === step || i > reached" @click="jump(i)"
          :aria-label="'Question ' + (i + 1) + ' of ' + questions.length" :aria-current="i === step ? 'step' : null">
          <i :class="i === step ? 'active' : q.key in answers ? (answers[q.key] == null ? 'skipped' : 'done') : ''"></i>
        </button>
      </div>
      <div v-if="ready" class="entry-body checkin-body">
        <div class="checkin-q">
          <h2>{{ cur.q }}</h2>
        </div>
        <div class="checkin-scale">
          <ValueWheel :key="cur.key" v-model="val" :label="''" :step="1" :grain="1" :min="0" :max="cur.max ?? 10" :major="5" :px="120" :coast="3" :typeable="false" peek :unset="!touched" @touch="touched = true" />
          <div class="checkin-ends" aria-hidden="true">
            <span><b>0</b>{{ cur.lo }}</span>
            <span><b>{{ cur.max ?? 10 }}</b>{{ cur.hi }}</span>
          </div>
          <p v-if="lasts[cur.key] != null" class="checkin-last">Last time: {{ lasts[cur.key] }}</p>
        </div>
      </div>
      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <div class="flex gap-2">
          <button class="btn btn-outline" style="flex:1;" @click="skip">Skip</button>
          <button class="btn btn-accent" style="flex:2;" :disabled="!touched" @click="next">{{ last ? finishLabel : 'Next' }}</button>
        </div>
      </div>
      <div v-if="askSkipAll" class="overlay-backdrop" @click.self="keepGoing">
        <div class="bottom-sheet">
          <p style="font-size:20px; font-weight:700; text-align:center; margin-bottom:16px;">Skip the remaining questions?</p>
          <button class="btn btn-accent mb-3" @click="skipAll">Skip all</button>
          <button class="btn btn-ghost" @click="keepGoing">Keep answering</button>
        </div>
      </div>
    </div>
  `
};

// ── No Program View ───────────────────────────────────────────────────────────
export const NoProgramView = {
  emits: ['go-setup'],
  components: { SyncInvite },
  template: `
    <div class="main-content" style="display:flex; flex-direction:column; justify-content:center; min-height:60vh;">
      <div class="card" style="text-align:center; padding:40px 28px;">
        <div style="margin-bottom:24px;"><svg class="brand-mark" width="96" height="48" viewBox="185 352 654 320" fill="currentColor" aria-hidden="true"><path d="M185 397L208 361Q214 352 226 352H330Q342 352 349 361L372 397V457Q374 478 396 477Q512 458 628 477Q650 478 652 457V397L675 361Q682 352 694 352H798Q810 352 816 361L839 397V627L816 663Q810 672 798 672H694Q682 672 675 663L652 627V567Q650 546 628 547Q512 566 396 547Q374 546 372 567V627L349 663Q342 672 330 672H226Q214 672 208 663L185 627Z"/></svg></div>
        <h2 style="font-size:26px; font-weight:800; letter-spacing:-0.5px; margin-bottom:8px;">Still on the couch?</h2>
        <p style="font-size:16px; color:var(--text-secondary); margin-bottom:28px;">
          You don't have a programme yet.<br>Set one up and get to work.
        </p>
        <button class="btn btn-primary" @click="$emit('go-setup')">Configure training</button>
        <SyncInvite />
      </div>
    </div>
  `
};

// ── Pre-Session View ──────────────────────────────────────────────────────────
export const PreSessionView = {
  props: { tpl: Object, appState: Object },
  emits: ['start', 'skip'],
  components: { SyncInvite },
  directives: { footerSpace: vFooterSpace },
  setup(props) {
    const lastDate = ref(null);
    // The card stays mounted while it moves on to another session (skip, finish)
    watch(() => [props.tpl?.id, props.appState?.currentCycleNumber], async ([id]) => {
      const last = id ? await getLastLogForTemplate(id) : null;   // no id: DB is in bad state
      if (id !== props.tpl?.id) return;
      lastDate.value = last ? new Date(last.startedAt) : null;
    }, { immediate: true });
    const lastDateStr = computed(() => {
      if (!lastDate.value) return 'First time';
      // Calendar days, not 24-hour blocks: last night counts as yesterday
      const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const days = Math.round((midnight(new Date()) - midnight(lastDate.value)) / 86400000);
      if (days <= 0) return 'Today';
      return days === 1 ? 'Yesterday' : days + ' days ago';
    });
    return { lastDateStr };
  },
  template: `
    <div class="main-content" style="display:flex; flex-direction:column; justify-content:center; min-height:60vh;">
      <div class="card" style="padding:32px 24px; margin-bottom:16px;">
        <p class="text-xs text-secondary" style="font-weight:700; letter-spacing:1.5px; text-transform:uppercase; margin-bottom:8px;">
          Cycle {{ appState.currentCycleNumber }}
        </p>
        <h2 style="font-size:28px; font-weight:800; letter-spacing:-0.5px; line-height:1.2; margin-bottom:8px;">
          {{ tpl.name }}
        </h2>
        <p class="text-sm text-secondary" style="margin-bottom:24px; line-height:1.6;">
          Last performed: <strong>{{ lastDateStr }}</strong>
        </p>
        <div style="background:var(--bg-card-alt); border-radius:var(--radius-sm); padding:14px;">
          <p class="text-xs text-muted mb-2" style="font-weight:700; letter-spacing:1px; text-transform:uppercase;">Exercises</p>
          <div v-for="ex in tpl.exercises" :key="ex.id" class="flex items-center gap-2" style="padding:4px 0;">
            <span style="font-size:15px; font-weight:500; min-width:0; overflow-wrap:anywhere;">{{ ex.name }}</span>
            <span class="text-xs text-muted" style="flex-shrink:0; white-space:nowrap;">{{ ex.defaultSets }} sets</span>
          </div>
        </div>
      </div>
      <SyncInvite variant="card" />
      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <div class="flex gap-2">
          <button class="btn btn-outline" style="flex:1;" @click="$emit('skip')">Skip</button>
          <button class="btn btn-accent" style="flex:2;" @click="$emit('start')">Let's do it</button>
        </div>
      </div>
    </div>
  `
};

// ── Active Session ───────────────────────────────────────────────────────────
export const ActiveSessionView = {
  props: { tpl: Object, appState: Object, preEval: Object },
  emits: ['session-done', 'leave'],
  components: { DrumPicker, SetIndicator, ValueWheel, CheckIn, SetEditor },
  directives: { footerSpace: vFooterSpace },
  setup(props, { emit }) {
    // ── Session-level state ────────────────────────────────────────────────────
    const phase = ref('break');     // 'break' | 'in-set' | 'data-entry' | 'eval'
    const exIdx = ref(0);           // current exercise index
    const showExList = ref(false);

    // Timers
    const sessionSecs = ref(0);
    const phaseSecs = ref(0);
    let sessionTimer = null;
    let phaseTimer = null;
    let phaseStart = Date.now();
    let sessionStart = Date.now();
    let pausedMs = 0;                 // idle time excluded from the session clock

    // ── Resume or start fresh ──────────────────────────────────────────────────
    const sessionLog = ref(null);         // the in-progress log object
    const prevLogs = ref([]);          // completed logs for this template, newest first

    // Per-exercise notes (ref map)
    const notes = ref({});           // exerciseId -> string

    // Drum values for current data-entry card
    const drumMass = ref(0);
    const drumReps = ref(8);
    const drumRpe = ref(7);

    // Previous set data for current exercise+set
    const prevSetData = ref(null);
    let lastSetDurationMs = 0;

    // Completed sets per exerciseId
    const completedSets = ref({});           // exerciseId -> [set objects]

    // ── Sorted exercises ───────────────────────────────────────────────────────
    // Starts as the programme's order; picking another exercise rearranges this
    // session only. Started exercises always come first, in the order started.
    const exOrder = ref([]);         // exercise ids, empty = programme order
    const exercises = computed(() => {
      const exs = [...(props.tpl.exercises || [])];
      exs.sort((a, b) => a.order - b.order);
      const rank = id => { const i = exOrder.value.indexOf(id); return i < 0 ? exOrder.value.length : i; };
      return exs.sort((a, b) => rank(a.id) - rank(b.id));
    });
    const isStarted = ex => (completedSets.value[ex.id] || []).length > 0;
    const isComplete = ex => (completedSets.value[ex.id] || []).length >= (ex.defaultSets || 3);
    // Left with "Next exercise": never offered again automatically
    const closedIds = ref([]);
    const curEx = computed(() => exercises.value[exIdx.value] || null);

    // sets for current exercise
    const curSets = computed(() => completedSets.value[curEx.value?.id] || []);
    const curSetNum = computed(() => curSets.value.length); // 0-based index of NEXT set

    // One group per exercise, one entry per set: 'done' | 'skipped' | 'active' | ''
    const progressGroups = computed(() => exercises.value.map((ex, i) => {
      const logged = completedSets.value[ex.id] || [];
      const current = i === exIdx.value;
      const total = current ? totalSets.value : Math.max(logged.length, ex.defaultSets || 3);
      const sets = Array.from({ length: total }, (_, k) =>
        k < logged.length ? (logged[k].skipped ? 'skipped' : 'done')
          : current && k === logged.length ? 'active' : '');
      return { id: ex.id, name: ex.name, current, complete: logged.length >= total, started: logged.length > 0, sets };
    }));

    // Stepper geometry. Nodes are rendered in programme order, which never changes
    // during a session, and placed with transforms: moving a node in the DOM would
    // cut its transition short.
    const trackW = ref(0);
    const trackReady = ref(false);   // transitions on, after the first placement
    let trackEl = null, trackRO = null;
    function setTrack(el) {
      if (el === trackEl) return;
      trackRO?.disconnect();
      trackEl = el;
      trackReady.value = false;
      if (!el) return;
      trackRO = new ResizeObserver(() => { trackW.value = el.clientWidth; });
      trackRO.observe(el);
      nextTick(() => {
        trackW.value = el.clientWidth;
        requestAnimationFrame(() => requestAnimationFrame(() => { trackReady.value = trackEl === el; }));
      });
    }
    const stepNodes = computed(() => {
      const groups = progressGroups.value;
      const place = new Map(groups.map((g, i) => [g.id, i]));
      return (props.tpl.exercises || []).map(ex => {
        const i = place.get(ex.id), g = groups[i];
        const w = g.current ? 14 + g.sets.length * 10 - 4 : g.complete ? 16 : 10;
        const h = g.current ? 20 : w;
        const f = groups.length > 1 ? i / (groups.length - 1) : 0.5;
        const x = f * (trackW.value - w);
        return { ...g, i, style: { width: w + 'px', height: h + 'px', marginTop: -h / 2 + 'px', transform: `translateX(${x}px)` },
                 hit: { transform: `translateX(${x + w / 2 - 22}px)` } };
      });
    });
    const stepLines = computed(() => {
      const n = progressGroups.value.length - 1;
      return progressGroups.value.slice(0, -1).map((g, i) => ({ i, done: g.complete && !g.current, style: { left: i * 100 / n + '%', width: 100 / n + '%' } }));
    });

    // sets allowed for current exercise
    const totalSets = computed(() => {
      if (!curEx.value) return 1;
      return Math.max(curSetNum.value + 1, curEx.value.defaultSets || 3);
    });

    // Set table rows: every planned set (plus any extra), last time beside today
    const setRows = computed(() => {
      if (!curEx.value) return [];
      return Array.from({ length: totalSets.value }, (_, n) => ({
        n: n + 1,
        last: getPrevSetForExercise(curEx.value.id, n),
        today: curSets.value[n] || null,
        current: n === curSetNum.value,
      }));
    });
    // The table shows three rows and scrolls inside itself; keep the set
    // that's up next (or the last one) in view
    const setRowsEl = ref(null);
    function revealSetRow() {
      nextTick(() => {
        const box = setRowsEl.value;
        if (!box) return;
        const row = box.children[Math.min(curSetNum.value, box.children.length - 1)];
        if (!row) return;
        box.scrollTop = Math.max(0, row.offsetTop + row.offsetHeight - box.clientHeight);
      });
    }
    watch(() => [curEx.value?.id, curSetNum.value, phase.value], revealSetRow);

    // ── Timer helpers ──────────────────────────────────────────────────────────
    function tickSession() { sessionSecs.value = Math.floor((Date.now() - sessionStart - pausedMs) / 1000); }
    // Rest reminder (Settings): two soft notes once, when a break between sets
    // crosses the chosen length. Not in the warm-up, and not on reopening the
    // app with the break already past it.
    const restReminder = readRestReminder();
    let lastPhaseSecs = null;
    function tickPhase() {
      const secs = Math.floor((Date.now() - phaseStart) / 1000);
      const prev = lastPhaseSecs ?? secs;
      lastPhaseSecs = secs;
      phaseSecs.value = secs;
      if (restReminder && phase.value === 'break' && !isWarmup.value && prev < restReminder && secs >= restReminder) playRestSound();
    }
    function resetPhase() {
      phaseStart = Date.now();
      phaseSecs.value = 0;
      lastPhaseSecs = 0;
      try { localStorage.setItem('gymus_phase_start', phaseStart.toString()); } catch {}
    }

    // Nothing logged yet → the current break is the warm-up
    const isWarmup = computed(() =>
      phase.value === 'break' && Object.values(completedSets.value).every(sets => !sets?.length));

    function startTimers() {
      sessionTimer = setInterval(tickSession, 500);
      phaseTimer = setInterval(tickPhase, 500);
    }

    // A session left open for hours (app closed or backgrounded mid-workout) must
    // not count that gap as training time, otherwise duration/rest charts blow up.
    function absorbIdleGap() {
      const log = sessionLog.value;
      if (!log) return false;
      // Every Ready/Done/set writes gymus_phase_start, so it marks the last interaction
      let lsPhaseStart = 0;
      try { lsPhaseStart = parseInt(localStorage.getItem('gymus_phase_start'), 10) || 0; } catch {}
      const lastActive = Math.max(
        new Date(log.lastActiveAt || log.startedAt).getTime(),
        log.ui?.phaseStartedAt || 0,
        lsPhaseStart
      );
      const idleMs = Date.now() - lastActive;
      if (idleMs <= STALE_SESSION_MS) return false;
      pausedMs += idleMs;
      log.pausedMs = pausedMs;
      log.lastActiveAt = new Date().toISOString();
      return true;
    }

    async function onVisibility() {
      if (document.visibilityState !== 'visible' || evalPhase.value) return;
      if (absorbIdleGap()) {
        resetPhase();
        tickSession();
        await persist();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    onUnmounted(keepAwake());

    onUnmounted(() => {
      clearInterval(sessionTimer); clearInterval(phaseTimer);
      trackRO?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    });

    // ── Prev data helpers ──────────────────────────────────────────────────────
    const findExLog = (log, exerciseId) => (log.exerciseLogs || []).find(e => e.exerciseId === exerciseId);
    const wasPerformed = el => (el?.sets || []).some(s => !s.skipped);

    // Most recent real (non-skipped) attempt at this set; skipped sets and
    // exercises left out of an ended-early session fall back to older sessions
    function getPrevSetForExercise(exerciseId, setIndex) {
      for (const log of prevLogs.value) {
        const set = findExLog(log, exerciseId)?.sets?.[setIndex];
        if (set && !set.skipped) return set;
      }
      return null;
    }

    // The note to start from: last session's. An empty note counts when the
    // exercise was performed (it was cleared on purpose); a note written on an
    // exercise that was then skipped counts too.
    function getPrevNote(exerciseId) {
      for (const log of prevLogs.value) {
        const el = findExLog(log, exerciseId);
        if (el?.note || wasPerformed(el)) return el.note || '';
      }
      return '';
    }
    // Only for exercises with no note yet: on resume an empty note was cleared
    // on purpose and stays empty.
    function loadNoteDefaults() {
      for (const ex of exercises.value) {
        if (notes.value[ex.id] === undefined) notes.value[ex.id] = getPrevNote(ex.id);
      }
    }

    function loadDrumDefaults(exerciseId, setIndex) {
      const prevSet = getPrevSetForExercise(exerciseId, setIndex);
      // Nothing to go by from earlier sessions: carry on from today's last real set
      const start = prevSet || (completedSets.value[exerciseId] || []).filter(s => !s.skipped).pop();
      drumMass.value = start?.weight ?? 0;
      drumReps.value = start?.reps || 8;
      drumRpe.value = start?.rpe || 7;
      prevSetData.value = prevSet;
    }

    // ── Mount: resume or new ───────────────────────────────────────────────────
    onMounted(async () => {
      prevLogs.value = (await getLogsForTemplate(props.tpl.id)).reverse();
      const aState = await getAppState();
      const savedEntry = aState.activeSessionLog?.ui?.entry;

      if (aState.activeSessionLog) {
        // Auto-resume
        sessionLog.value = aState.activeSessionLog;
        sessionStart = new Date(sessionLog.value.startedAt).getTime();
        pausedMs = sessionLog.value.pausedMs || 0;
        const stale = absorbIdleGap();
        // Reconstruct completedSets
        for (const el of (sessionLog.value.exerciseLogs || [])) {
          completedSets.value[el.exerciseId] = el.sets || [];
          notes.value[el.exerciseId] = el.note || '';
        }
        exOrder.value = (sessionLog.value.exerciseLogs || []).map(el => el.exerciseId);
        loadNoteDefaults();   // exercises added to the programme since
        const ui = sessionLog.value.ui;
        closedIds.value = ui?.closedIds || [];
        if (ui && exercises.value[ui.exIdx]) {
          // Resume exactly where the user left off (tab switch, reload)
          exIdx.value = ui.exIdx;
          phase.value = RESUMABLE_PHASES.includes(ui.phase) ? ui.phase : 'break';
          lastSetDurationMs = ui.lastSetDurationMs || 0;
          phaseStart = ui.phaseStartedAt || Date.now();
        } else {
          // Legacy log without UI state: first incomplete exercise, in break
          const incomplete = exercises.value.findIndex(ex => {
            const done = (completedSets.value[ex.id] || []).length;
            return done < (ex.defaultSets || 3);
          });
          exIdx.value = incomplete >= 0 ? incomplete : 0;
          phase.value = 'break';
          let saved = null;
          try { saved = localStorage.getItem('gymus_phase_start'); } catch {}
          phaseStart = parseInt(saved, 10) || Date.now();
        }
        if (stale) {
          // Idle gap was excluded from the session clock; don't count it as an
          // in-progress set either
          if (phase.value === 'in-set') phase.value = 'break';
          resetPhase();
          await persist();
        }
        tickPhase();
      } else {
        // New session
        sessionLog.value = {
          templateId: props.tpl.id,
          cycleNumber: props.appState.currentCycleNumber,
          sessionIndex: props.appState.currentSessionIndex,
          startedAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
          pausedMs: 0,
          endedAt: null,
          totalDuration: null,
          skipped: false,
          evaluation: { ...(props.preEval || {}) },
          warmupMs: null,
          exerciseLogs: []
        };
        // Before the first save, or a reload would find empty notes
        loadNoteDefaults();
        resetPhase();
        await persist();
      }

      await loadDrumDefaults(curEx.value?.id, curSetNum.value);
      if (phase.value === 'data-entry' && savedEntry) {
        drumMass.value = savedEntry.weight; drumReps.value = savedEntry.reps || 8; drumRpe.value = savedEntry.rpe || 7;
      }
      startTimers();
    });

    // ── Persist after every set ────────────────────────────────────────────────
    // Strip Vue reactivity before IndexedDB writes (structured clone can't serialize Proxy)
    function plain(obj) { return JSON.parse(JSON.stringify(obj)); }

    // Exercise logs in today's order. performedOrder (0-based) ranks the exercises
    // that had a real set; ones never performed get null.
    function buildExerciseLogs() {
      let performed = 0;
      return exercises.value.map(ex => {
        const sets = plain(completedSets.value[ex.id] || []);
        return {
          exerciseId: ex.id,
          exerciseName: ex.name,
          type: ex.type,
          performedOrder: sets.some(s => !s.skipped) ? performed++ : null,
          duration: null,
          note: notes.value[ex.id] || '',
          sets
        };
      });
    }

    async function persist() {
      const exerciseLogs = buildExerciseLogs();
      sessionLog.value.exerciseLogs = exerciseLogs;
      sessionLog.value.ui = { phase: phase.value, exIdx: exIdx.value, phaseStartedAt: phaseStart, lastSetDurationMs, closedIds: closedIds.value,
        entry: phase.value === 'data-entry' ? { weight: drumMass.value, reps: drumReps.value, rpe: drumRpe.value } : null };
      sessionLog.value.lastActiveAt = new Date().toISOString();
      await patchAppState({ activeSessionLog: plain(sessionLog.value) });
      const total = exercises.value.length;
      const left = exercises.value.filter(ex => !isComplete(ex) && !closedIds.value.includes(ex.id)).length;
      reportLive({ session: props.tpl.name, left, total });   // only if shared; not awaited
    }

    // A note is saved as it is typed. Waiting for the next button press lost it
    // whenever the page went away first (another menu page, iOS closing the app).
    let noteTimer = null;
    function onNoteInput(text) {
      notes.value[curEx.value.id] = text;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(flushNote, 300);
    }
    function flushNote() {
      if (!noteTimer) return;
      clearTimeout(noteTimer);
      noteTimer = null;
      return persist();
    }
    // The session is over: a late save would bring it back as in progress
    function dropNoteSave() { clearTimeout(noteTimer); noteTimer = null; }
    function onHidden() { if (document.visibilityState === 'hidden') flushNote(); }
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', flushNote);
    onUnmounted(() => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', flushNote);
      flushNote();
    });

    // ── Exercise navigation ────────────────────────────────────────────────────
    // The picker unfolds under the title, so the stepper above it stays visible
    const pickerAnchor = ref(null);
    const pickerTop = ref(0);        // viewport y where the panel starts
    const picking = ref(false);      // a choice is animating; ignore further taps
    let pickTimer = null;
    function placePicker() {
      if (pickerAnchor.value) pickerTop.value = Math.round(pickerAnchor.value.getBoundingClientRect().bottom);
    }
    function closePicker() {
      clearTimeout(pickTimer);
      picking.value = false;
      showExList.value = false;
    }
    function togglePicker() {
      if (showExList.value) { closePicker(); return; }
      placePicker();
      showExList.value = true;
    }
    function onPickerKey(e) { if (e.key === 'Escape' && showExList.value) closePicker(); }
    // Taps outside (header, menu) close it; taps on the backdrop are handled there
    function onOutside(e) {
      if (showExList.value && !e.target.closest?.('.picker-anchor, .picker-backdrop')) closePicker();
    }
    document.addEventListener('keydown', onPickerKey);
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('resize', placePicker);
    onUnmounted(() => {
      clearTimeout(pickTimer);
      document.removeEventListener('keydown', onPickerKey);
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('resize', placePicker);
    });

    async function goToExercise(idx) {
      if (picking.value) return;
      if (idx === exIdx.value) { closePicker(); return; }
      const picked = exercises.value[idx];
      closedIds.value = closedIds.value.filter(id => id !== picked.id);
      let movedInList = false;
      if (!isStarted(picked)) {
        // Bring it right behind the started ones; the rest keep their order
        const started = exercises.value.filter(isStarted);
        const rest = exercises.value.filter(ex => !isStarted(ex) && ex.id !== picked.id);
        exOrder.value = [...started, picked, ...rest].map(ex => ex.id);
        movedInList = idx !== started.length;
        idx = started.length;
      }
      exIdx.value = idx;
      // Let the row glide to its new place before the panel folds away
      picking.value = true;
      nextTick(placePicker);   // a longer name can make the title taller
      pickTimer = setTimeout(closePicker, movedInList ? 640 : 240);
      // Switching exercise during warm-up keeps the warm-up clock running
      if (!isWarmup.value) resetPhase();
      phase.value = 'break';
      // Use exercises.value[idx] directly — curEx computed may lag one tick
      const ex = exercises.value[idx];
      if (ex) await loadDrumDefaults(ex.id, (completedSets.value[ex.id] || []).length);
      await persist();
    }

    // ── Set controls ───────────────────────────────────────────────────────────
    // A set beyond the planned ones (after "Keep going") can be cancelled but
    // never skipped: skipping it would just reopen the End sheet, forever
    const extraSet = computed(() => !!curEx.value && curSetNum.value >= (curEx.value.defaultSets || 3));
    let breakStartedAt = 0;          // so a cancelled extra set gives the rest clock back

    async function onReady() {
      buzz(10);
      primeSound();
      // Break between sets of the same exercise belongs to the previous set
      const last = [...curSets.value].reverse().find(s => !s.skipped);
      const restMs = Math.round(phaseSecs.value * 1000);
      breakStartedAt = phaseStart;
      if (isWarmup.value && sessionLog.value.warmupMs == null) sessionLog.value.warmupMs = restMs;
      phase.value = 'in-set';
      resetPhase();
      if (last && !last.restDurationMs) last.restDurationMs = restMs;
      await persist();
    }

    async function onDone() {
      buzz([12, 40, 12]);
      primeSound();
      lastSetDurationMs = Math.round(phaseSecs.value * 1000);
      phase.value = 'data-entry';
      resetPhase();
      await persist();
    }

    // On the first set this is "Skip exercise": every planned set is skipped.
    // Later it is "Skip set" and drops just the one that's up.
    async function onSkipSet() {
      if (extraSet.value) return;
      const ex = curEx.value;
      const planned = ex.defaultSets || 3;
      const setNum = curSetNum.value + 1;
      const skippedSet = (n, restMs = 0) => ({
        setNumber: n, skipped: true, weight: 0, reps: 0, rpe: 0, setDurationMs: 0, restDurationMs: restMs
      });
      if (!completedSets.value[ex.id]) completedSets.value[ex.id] = [];
      const sets = completedSets.value[ex.id];
      if (setNum === 1) {
        let restMs = Math.round(phaseSecs.value * 1000);
        if (isWarmup.value && sessionLog.value.warmupMs == null) { sessionLog.value.warmupMs = restMs; restMs = 0; }
        sets.push(skippedSet(1, restMs));
        for (let n = 2; n <= planned; n++) sets.push(skippedSet(n));
        resetPhase();
        await toNextExercise();
        return;
      }
      // A rest already running carries on; a set that had started is dropped
      if (phase.value === 'in-set') resetPhase();
      sets.push(skippedSet(setNum));
      if (setNum < planned) {
        phase.value = 'break';
        await loadDrumDefaults(ex.id, setNum);
        await persist();
      } else {
        await toNextExercise();
      }
    }

    // ── Correcting a logged set ────────────────────────────────────────────────
    const editing = ref(null);       // { exId, index, title, set }
    function openEdit(row) {
      if (!row.today) return;
      const ex = curEx.value, done = row.today;
      // A skipped set starts from last time, so it only needs confirming
      const start = !done.skipped ? done
        : row.last || curSets.value.filter(s => !s.skipped).pop() || { weight: 0, reps: 8, rpe: 7 };
      editing.value = { exId: ex.id, index: row.n - 1, title: ex.name + ' · Set ' + row.n,
        set: { weight: start.weight, reps: start.reps, rpe: done.skipped && !rpeOn.value ? null : start.rpe } };
    }
    async function saveEdit(values) {
      const { exId, index } = editing.value;
      const sets = completedSets.value[exId];
      sets[index] = { ...sets[index], ...values, skipped: false };
      editing.value = null;
      if (phase.value !== 'data-entry') await loadDrumDefaults(curEx.value.id, curSetNum.value);
      await persist();
    }

    async function cancelExtraSet() {
      if (phase.value !== 'in-set' || !extraSet.value) return;
      phase.value = 'break';
      if (breakStartedAt) { phaseStart = breakStartedAt; try { localStorage.setItem('gymus_phase_start', phaseStart.toString()); } catch {} lastPhaseSecs = null; tickPhase(); }
      else resetPhase();
      await persist();
    }

    // Back from set entry: the set never ended, so its clock picks up where it was
    async function backToSet() {
      if (phase.value !== 'data-entry') return;
      phase.value = 'in-set';
      phaseStart -= lastSetDurationMs;
      try { localStorage.setItem('gymus_phase_start', phaseStart.toString()); } catch {}
      tickPhase();
      await persist();
    }

    async function saveSet() {
      if (phase.value !== 'data-entry') return;   // double tap
      primeSound();
      const exerciseId = curEx.value.id;
      if (!completedSets.value[exerciseId]) completedSets.value[exerciseId] = [];
      completedSets.value[exerciseId].push({
        setNumber: curSetNum.value + 1,
        skipped: false,
        weight: drumMass.value,
        reps: drumReps.value,
        rpe: rpeOn.value ? drumRpe.value : null,
        setDurationMs: lastSetDurationMs,
        restDurationMs: 0
      });
      if (curSetNum.value < (curEx.value.defaultSets || 3)) {
        phase.value = 'break';
        loadDrumDefaults(exerciseId, curSetNum.value);
        await persist();
      } else {
        await toNextExercise();   // the rest clock keeps running into the next exercise
      }
    }

    // Keep half-entered values safe from a reload
    let entryTimer = null;
    watch([drumMass, drumReps, drumRpe], () => {
      if (phase.value !== 'data-entry') return;
      clearTimeout(entryTimer);
      entryTimer = setTimeout(() => { if (phase.value === 'data-entry') persist(); }, 300);
    });
    onUnmounted(() => clearTimeout(entryTimer));

    // Weight 0 is a bodyweight set
    const fmtLoad = (reps, weight) => weight ? reps + ' × ' + weight : reps + (reps === 1 ? ' rep' : ' reps');

    // Next unfinished exercise after the current one; then any left half-done
    function findNext() {
      const open = exercises.value.map((ex, i) => ({ ex, i }))
        .filter(({ ex, i }) => i !== exIdx.value && !isComplete(ex) && !closedIds.value.includes(ex.id));
      return open.find(o => o.i > exIdx.value) || open[0] || null;
    }

    // After an exercise's last set: straight on to the next one. After the
    // session's last set, offer to finish; "Keep going" stays here, where Ready
    // adds an extra set.
    async function toNextExercise() {
      const exId = curEx.value.id;
      const next = findNext();
      phase.value = 'break';
      if (!closedIds.value.includes(exId)) closedIds.value.push(exId);
      if (next) {
        exIdx.value = next.i;
        await loadDrumDefaults(curEx.value?.id, curSetNum.value);
      }
      await persist();
      if (!next) askEndSession();
    }

    // ── End session ────────────────────────────────────────────────────────────
    const showEndOverlay = ref(false);
    function askEndSession() { showEndOverlay.value = true; }
    // Nothing logged yet: ending means skipping the session or coming back later
    const nothingLogged = computed(() => !Object.values(completedSets.value).some(sets => sets.some(st => !st.skipped)));
    async function leaveEmpty(how) {
      dropNoteSave();
      showEndOverlay.value = false;
      clearInterval(phaseTimer); clearInterval(sessionTimer);
      await patchAppState({ activeSessionLog: null });
      reportLive(null);
      emit('leave', how);   // 'skip' moves on to the next session, 'later' keeps this one up next
    }

    // ── After-session check-in, then notes ────────────────────────────────────
    const evalPhase = ref(false);
    const showNotesStep = ref(false);
    const evalNotes = ref('');
    const afterAnswers = ref({});

    function startEval() {
      showEndOverlay.value = false;
      evalPhase.value = true;
      showNotesStep.value = !checkins.after;   // questions off: straight to the notes
      clearInterval(phaseTimer); clearInterval(sessionTimer);
    }
    function afterDone(answers) { afterAnswers.value = answers; showNotesStep.value = true; }

    async function saveAndFinish() {
      dropNoteSave();
      const durationMin = Math.round(sessionSecs.value / 60);
      const { ui, ...logData } = sessionLog.value;
      const finalLog = plain({
        ...logData,
        sessionName: props.tpl.name,
        endedAt: new Date().toISOString(),
        totalDuration: durationMin,
        evaluation: { ...(sessionLog.value.evaluation || {}), ...afterAnswers.value, notes: evalNotes.value },
        exerciseLogs: buildExerciseLogs()
      });

      if (sessionLog.value.id) {
        await putSessionLog({ ...finalLog, id: sessionLog.value.id });
      } else {
        await addSessionLog(finalLog);
      }

      // Advance session index
      const count = props.tpl._sessionCount || props.appState._totalSessions || 1;
      let nextIdx = props.appState.currentSessionIndex + 1;
      let nextCycle = props.appState.currentCycleNumber;
      if (nextIdx >= count) { nextIdx = 0; nextCycle++; }

      await patchAppState({ activeSessionLog: null, currentSessionIndex: nextIdx, currentCycleNumber: nextCycle });
      reportLive(null);
      emit('session-done', buildSummary(finalLog, prevLogs.value));
    }

    return {
      phase, exIdx, showExList, exercises, curEx, curSets, curSetNum, totalSets, progressGroups, stepNodes, stepLines, setTrack, trackReady, ICON_TICK, ICON_CHEVRON_DOWN,
      sessionSecs, phaseSecs, fmtSecs, isWarmup,
      drumMass, drumReps, drumRpe, prevSetData, rpeOn, hasRpe,
      notes, onNoteInput, completedSets,
      showEndOverlay, checkins, nothingLogged, leaveEmpty, showNotesStep, evalPhase, evalNotes, AFTER_QUESTIONS, afterDone,
      onReady, onDone, onSkipSet, cancelExtraSet, extraSet, saveSet, backToSet, fmtLoad,
      pickerAnchor, pickerTop, picking, togglePicker, closePicker,
      goToExercise, askEndSession, startEval, saveAndFinish,
      getPrevSetForExercise, setRows, setRowsEl, editing, openEdit, saveEdit,
    };
  },
  template: `
  <div style="display:flex; flex-direction:column; height:100%;">

    <!-- ── AFTER-SESSION CHECK-IN, THEN NOTES ─────────────────────────────── -->
    <div v-if="evalPhase && showNotesStep" class="entry">
      <div class="entry-body" style="align-items:stretch;">
        <div class="checkin-q">
          <span class="label">Notes</span>
          <h2>Anything to remember about this session?</h2>
        </div>
        <textarea class="input" style="min-height:120px; resize:none;" v-model="evalNotes" placeholder="Optional"></textarea>
      </div>
      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <button class="btn btn-accent" @click="saveAndFinish">Save and finish</button>
      </div>
    </div>
    <CheckIn v-else-if="evalPhase" :questions="AFTER_QUESTIONS" finishLabel="Next" @done="afterDone" />

    <!-- ── DATA ENTRY PHASE (MASS / REPs / RPE) ───────────────────────────── -->
    <div v-else-if="phase==='data-entry'" class="entry">
      <div class="entry-sets" role="img" :aria-label="'Set ' + (curSetNum + 1) + ' of ' + totalSets">
        <i v-for="(st, si) in progressGroups[exIdx]?.sets" :key="si" :class="st"></i>
      </div>
      <div class="entry-body">
        <ValueWheel v-model="drumReps" label="Reps" :step="1" :min="1" :max="100" :major="5" :px="40" tune="reps" />
        <ValueWheel v-model="drumMass" :label="drumMass ? 'Weight · kg' : 'Bodyweight'" :step="1.25" :grain="0.05" :max="500" :major="5" :coast="16" tune="weight" />
        <ValueWheel v-if="rpeOn" v-model="drumRpe" label="RPE" :step="0.5" :grain="0.5" :min="1" :max="10" :major="1" :px="34" tune="rpe" />
        <p v-if="prevSetData" class="entry-last">Last time <b>{{ fmtLoad(prevSetData.reps, prevSetData.weight) }}</b><template v-if="hasRpe(prevSetData)"> RPE {{ prevSetData.rpe }}</template></p>
        <p v-else class="entry-last">No previous data</p>
      </div>

      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <div class="flex gap-2">
          <button class="btn btn-outline" style="flex:1;" @click="backToSet">Back</button>
          <button class="btn btn-accent" style="flex:2;" @click="saveSet">{{ drumMass ? 'Save set' : 'Save as bodyweight' }}</button>
        </div>
      </div>
    </div>

    <!-- ── MAIN ACTIVE SESSION UI ─────────────────────────────────────────── -->
    <template v-else>

      <Teleport to="#header-right">
        <button class="header-end" @click="askEndSession">End</button>
      </Teleport>

      <!-- Scrollable area -->
      <div class="scrollable session-body" style="flex:1;">

        <!-- Exercise name: wraps freely; in a break, tap it to switch exercise -->
        <div class="picker-anchor" ref="pickerAnchor">
        <div class="ex-title">
          <button v-if="phase==='break'" :class="['ex-title-text', (curEx?.name || '').length > 18 && 'long']" @click="togglePicker" :aria-expanded="showExList">{{ curEx?.name }}<span :class="['ex-title-chev', showExList && 'open']" v-html="ICON_CHEVRON_DOWN"></span></button>
          <h2 v-else :class="['ex-title-text', (curEx?.name || '').length > 18 && 'long']">{{ curEx?.name }}</h2>
        </div>

        <!-- Whole session at a glance: a stepper of exercises; the current step
             opens up to show its sets, finished steps close with a tick -->
        <div class="stepper">
          <div :ref="setTrack" :class="['step-track', trackReady && 'ready']">
            <!-- In a rest, tap a step to switch to that exercise (as from the picker) -->
            <template v-if="phase==='break'">
              <button v-for="g in stepNodes" :key="'hit' + g.id" type="button" class="step-hit" :style="g.hit"
                :aria-label="g.name" :aria-current="g.current || null" @click="goToExercise(g.i)"></button>
            </template>
            <div v-for="l in stepLines" :key="l.i" :class="['step-line', l.done && 'done']" :style="l.style"></div>
            <div v-for="g in stepNodes" :key="g.id" :style="g.style"
              :class="['step-node', g.current ? 'step-node--current' : g.complete ? 'step-node--done' : g.started && 'step-node--started']">
              <span class="step-dots"><i v-for="(st, si) in g.sets" :key="si" :class="['step-set', st]"></i></span>
              <span class="step-tick" v-html="ICON_TICK"></span>
            </div>
          </div>
        </div>

        <!-- Exercise picker -->
        <transition name="picker">
          <div v-if="showExList" class="picker-panel" :style="{ maxHeight: 'calc(100svh - ' + (pickerTop + 24) + 'px)' }">
            <p class="label picker-label">Choose exercise</p>
            <TransitionGroup tag="div" name="picker-row">
              <button v-for="(g, i) in progressGroups" :key="g.id" :aria-current="g.current || null" @click="goToExercise(i)"
                :class="['picker-row', g.current ? 'current' : g.complete ? 'complete' : g.started && 'started']">
                <span class="picker-mark"><span v-if="g.complete" v-html="ICON_TICK"></span></span>
                <span class="picker-name">{{ g.name }}</span>
                <span class="picker-sets" aria-hidden="true"><i v-for="(st, si) in g.sets" :key="si" :class="st"></i></span>
              </button>
            </TransitionGroup>
          </div>
        </transition>
        </div>
        <transition name="fade">
          <div v-if="showExList" class="picker-backdrop" :style="{ top: pickerTop + 'px' }" @click="closePicker" @wheel.prevent @touchmove.prevent></div>
        </transition>

        <!-- The clock you're watching right now, with the session total under it -->
        <div class="hero-timer">
          <span class="label">{{ isWarmup ? 'Warm-up' : phase==='break' ? 'Rest' : 'Set' }}</span>
          <span class="hero-time">{{ fmtSecs(phaseSecs) }}</span>
          <span class="hero-sub">Session {{ fmtSecs(sessionSecs) }}</span>
        </div>

        <!-- This exercise's sets, last time beside today. One row per planned
             set from the start, so nothing on the screen moves as sets get done -->
        <div class="set-table" role="table" aria-label="Sets">
          <div class="set-table-head" role="row">
            <span role="columnheader"></span>
            <span role="columnheader">Last time</span>
            <span role="columnheader">Today</span>
          </div>
          <div class="set-table-rows" ref="setRowsEl">
          <div v-for="r in setRows" :key="r.n" role="row"
            :class="['set-table-row', r.current && 'current', r.today && (r.today.skipped ? 'skipped' : 'done'), r.today && 'editable']"
            :tabindex="r.today ? 0 : null" :aria-label="r.today ? 'Edit set ' + r.n : null" @click="openEdit(r)" @keydown.enter="openEdit(r)">
            <span class="set-table-num">{{ r.n }}</span>
            <span class="set-table-cell">
              <template v-if="r.last">{{ fmtLoad(r.last.reps, r.last.weight) }}<small v-if="hasRpe(r.last)">RPE {{ r.last.rpe }}</small></template>
              <span v-else class="set-table-none">–</span>
            </span>
            <span class="set-table-cell set-table-today">
              <span v-if="r.today && r.today.skipped" class="set-table-none">Skipped</span>
              <template v-else-if="r.today">{{ fmtLoad(r.today.reps, r.today.weight) }}<small v-if="hasRpe(r.today)">RPE {{ r.today.rpe }}</small></template>
            </span>
          </div>
          </div>
        </div>

        <!-- Sticky note area -->
        <div class="note-area">
          <p class="label mb-1">Note</p>
          <textarea :value="notes[curEx?.id]||''" @input="onNoteInput($event.target.value)" placeholder="Add a note for this exercise…"></textarea>
        </div>

        <!-- MAIN exercise controls, pinned to the bottom like the setup footer -->
        <div class="footer-bar-spacer" v-footer-space></div>
        <div class="footer-bar">
          <div v-if="phase==='break'" class="flex gap-2">
            <button v-if="!extraSet" class="btn btn-outline" style="flex:1;" @click="onSkipSet">{{ curSetNum ? 'Skip set' : 'Skip exercise' }}</button>
            <button class="btn btn-accent" style="flex:2;" @click="onReady">Ready</button>
          </div>
          <div v-else-if="phase==='in-set'" class="flex gap-2">
            <button v-if="extraSet" class="btn btn-outline" style="flex:1;" @click="cancelExtraSet">Cancel</button>
            <button v-else class="btn btn-outline" style="flex:1;" @click="onSkipSet">{{ curSetNum ? 'Skip set' : 'Skip exercise' }}</button>
            <button class="btn btn-primary" style="flex:2;" @click="onDone">Done</button>
          </div>
        </div>
      </div>

    </template>

      <SetEditor v-if="editing" :title="editing.title" :set="editing.set" @save="saveEdit" @cancel="editing=null" />

      <!-- End session overlay: outside the phase branches so it opens from any screen -->
      <div v-if="showEndOverlay" class="overlay-backdrop" @click.self="showEndOverlay=false">
        <div class="bottom-sheet">
          <template v-if="nothingLogged">
            <p style="font-size:20px; font-weight:700; text-align:center; margin-bottom:4px;">Nothing logged yet</p>
            <p class="text-sm text-secondary" style="text-align:center; margin-bottom:16px;">Skip this session, or do it later?</p>
            <button class="btn btn-accent mb-3" @click="leaveEmpty('later')">Do it later</button>
            <button class="btn btn-outline mb-3" @click="leaveEmpty('skip')">Skip session</button>
            <button class="btn btn-ghost"        @click="showEndOverlay=false">Keep going</button>
          </template>
          <template v-else>
            <p style="font-size:20px; font-weight:700; text-align:center; margin-bottom:16px;">End session?</p>
            <button class="btn btn-accent mb-3" @click="startEval">{{ checkins.after ? 'Yes, rate &amp; finish' : 'Yes, finish' }}</button>
            <button class="btn btn-ghost"        @click="showEndOverlay=false">Keep going</button>
          </template>
        </div>
      </div>

  </div>
  `
};

// ── Session Summary ───────────────────────────────────────────────────────────
export const SummaryView = {
  props: { summary: Object },
  emits: ['done'],
  directives: { footerSpace: vFooterSpace },
  setup(props) {
    // A long session shows its first five; six would leave a button for one row
    const all = ref(false);
    const rows = computed(() => all.value || props.summary.rows.length <= 6 ? props.summary.rows : props.summary.rows.slice(0, 5));
    return { all, rows };
  },
  template: `
    <div class="main-content sum">
      <div>
        <p class="label">Session saved</p>
        <h2 class="sum-title">{{ summary.name }}</h2>
        <p class="text-sm text-secondary">{{ summary.prevDate ? 'Compared with ' + summary.prevDate : 'Nice start. Your next session will be compared with this one.' }}</p>
      </div>
      <div class="sum-facts">
        <div v-for="f in summary.facts" :key="f.label" class="card sum-fact">
          <span class="label">{{ f.label }}</span>
          <b>{{ f.value }}</b>
          <span :class="['sum-delta', f.up && 'up']">{{ f.delta || ' ' }}</span>
        </div>
      </div>
      <div v-if="summary.rows.length" class="card sum-list">
        <div v-for="r in rows" :key="r.id" class="sum-row">
          <div>
            <p class="sum-name">{{ r.name }}</p>
            <p class="sum-sub">{{ r.value }}<template v-if="r.before"> · last {{ r.before }}</template></p>
          </div>
          <span :class="['sum-delta', r.up && 'up']">{{ r.delta }}</span>
        </div>
        <button v-if="rows.length < summary.rows.length" type="button" class="text-action sum-more" @click="all = true">Show all {{ summary.rows.length }} exercises</button>
      </div>
      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <button class="btn btn-accent" @click="$emit('done')">Done</button>
      </div>
    </div>
  `
};

// ── Session Root ──────────────────────────────────────────────────────────────
export const SessionView = {
  props: { program: Object, templates: Array, appState: Object },
  emits: ['session-done', 'go-setup', 'refresh'],
  components: { NoProgramView, PreSessionView, ActiveSessionView, CheckIn, SummaryView },
  setup(props, { emit }) {
    // An in-progress session always takes over the Session tab
    const active = ref(!!props.appState?.activeSessionLog);
    // Before-session check-in sits between "Let's do it" and the session clock
    const checking = ref(false);
    const preEval = ref(null);
    function onChecked(answers) { preEval.value = answers; checking.value = false; active.value = true; }

    const curTemplate = computed(() => {
      if (!props.templates?.length) return null;
      const idx = props.appState?.currentSessionIndex || 0;
      const tpl = props.templates[idx] || props.templates[0];
      // Attach session count so ActiveSession can advance the index correctly
      if (tpl) tpl._sessionCount = props.templates.length;
      return tpl;
    });

    // Augment appState with _totalSessions for use inside ActiveSession
    const augmentedAppState = computed(() => ({
      ...(props.appState || {}),
      _totalSessions: props.templates?.length || 1
    }));

    // A skip can be taken back for a few seconds. Several in a row undo together.
    const UNDO_MS = 5000;
    const undo = ref(null);          // { from: where we were, name, count }
    let undoTimer = null;
    function dropUndo() { clearTimeout(undoTimer); undo.value = null; }
    onUnmounted(dropUndo);

    function onSkip() {
      const count = props.templates.length;
      const { currentSessionIndex, currentCycleNumber } = props.appState;
      let nextIdx = (currentSessionIndex + 1) % count;
      let nextCycle = currentCycleNumber;
      if (nextIdx === 0) nextCycle++;
      clearTimeout(undoTimer);
      undo.value = {
        from: undo.value?.from || { currentSessionIndex, currentCycleNumber },
        name: curTemplate.value?.name, count: (undo.value?.count || 0) + 1,
      };
      undoTimer = setTimeout(dropUndo, UNDO_MS);
      patchAppState({ currentSessionIndex: nextIdx, currentCycleNumber: nextCycle }).then(() => emit('refresh'));
    }
    async function undoSkip() {
      const from = undo.value?.from;
      if (!from) return;
      dropUndo();
      await patchAppState(from);
      emit('refresh');
    }
    function onStart() {
      dropUndo();
      if (checkins.before) checking.value = true;
      else onChecked({});
    }

    const summary = ref(null);       // shown once, right after saving
    function onSessionDone(result) { summary.value = result; active.value = false; preEval.value = null; emit('session-done'); }
    // Ended with nothing logged: no log is kept either way
    function onLeave(how) {
      active.value = false; preEval.value = null;
      if (how === 'skip') onSkip(); else emit('refresh');
    }

    return { active, checking, preEval, onChecked, augmentedAppState, curTemplate, onSkip, undo, undoSkip, onStart, summary, onSessionDone, onLeave, BEFORE_QUESTIONS };
  },
  template: `
    <div style="flex:1; display:flex; flex-direction:column;">
      <SummaryView    v-if="summary" :summary="summary" @done="summary=null" />
      <NoProgramView  v-else-if="!program || !curTemplate" @go-setup="$emit('go-setup')" />
      <ActiveSessionView v-else-if="active" :tpl="curTemplate" :appState="augmentedAppState" :preEval="preEval" @session-done="onSessionDone" @leave="onLeave" />
      <CheckIn v-else-if="checking" :questions="BEFORE_QUESTIONS" finishLabel="Start session" @done="onChecked" />
      <PreSessionView    v-else :tpl="curTemplate" :appState="appState" @start="onStart" @skip="onSkip" />
      <div v-if="undo && !active && !checking && !summary" :key="undo.count" class="undo-toast" role="status">
        <span>{{ undo.count > 1 ? 'Skipped ' + undo.count + ' sessions' : 'Skipped ' + undo.name }}</span>
        <button type="button" @click="undoSkip">Undo</button>
      </div>
    </div>
  `
};

// Re-export patchAppState so session.js is self-contained when needed
export { patchAppState };
