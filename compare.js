// compare.js — Progress → Compare: any logged number over time, and any two
// against each other (sleep against bench press, say).
//
// Everything is keyed by calendar day. Check-ins and session numbers exist only
// for days trained; body measurements only for days measured.

import { db } from './db.js';
import { rpeOn } from './effort.js';
import { checkinShown } from './checkins.js';
import { PARTS, FIELDS, PROFILE, bodyFat } from './body.js';
import { weekStartDate, estimate1rm } from './stats.js';
import {
  DAY_MS, fmtDay, fmtNum, FONT, ACCENT, TOP_LINE, CARD, TICK,
  refreshPalette, TOOLTIP, hoverLine, GAP_DAYS, dateAxis, valueAxis, dismissTips,
} from './chart-kit.js';

const { ref, computed, watch, onMounted, onUnmounted, nextTick } = Vue;

// Fewer shared points than this say nothing about a link
const MIN_PAIRS = 8;
// "Your usual": the average of the six weeks before
const USUAL_DAYS = 42;
// A body measurement is read against training this many days either side
const BODY_REACH = 14;

const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const dayKey = d => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const dayTime = day => Date.parse(day + 'T12:00:00');

// ── What can be compared ─────────────────────────────────────────────────────
const CHECKIN = [
  ['sleepTime', 'Sleep', 'h', 1], ['sleepQuality', 'Sleep quality'], ['recovery', 'Recovery'],
  ['jointPain', 'Joint pain'], ['preWorkoutStress', 'Stress'], ['motivation', 'Motivation'],
  ['overallSessionRpe', 'Session RPE'], ['performance', 'Performance'], ['sessionEnjoyment', 'Enjoyment'],
];
const SESSION = [
  ['minutes', 'Workout duration', 'min'], ['restSec', 'Average rest', 's'], ['warmupMin', 'Warm-up', 'min'],
  ['sets', 'Sets per workout'], ['avgRpe', 'Average set RPE', '', 1],
];

// Every metric with its values, one per day (two sessions on a day are averaged)
function buildMetrics(sessions, measurements) {
  const metrics = new Map();
  const add = (group, id, label, unit, dec, date, value) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    if (!metrics.has(id)) metrics.set(id, { id, group, label, unit, dec, days: new Map() });
    const m = metrics.get(id);
    m.label = label;   // latest name wins after an exercise rename
    m.days.set(date, [...(m.days.get(date) || []), value]);
  };
  for (const s of sessions) {
    const day = dayKey(s.date);
    for (const [k, label, unit = '', dec = 0] of CHECKIN)
      if (checkinShown(k)) add('Check-in', k, k === 'overallSessionRpe' && !rpeOn.value ? 'Session effort' : label, unit, dec, day, s.ev[k]);
    for (const [k, label, unit = '', dec = 0] of SESSION)
      if (k !== 'avgRpe' || rpeOn.value) add('Session', k, label, unit, dec, day, s[k]);
    for (const el of s.exercises) {
      if (!el.work.length) continue;
      const best = f => Math.max(0, ...el.work.map(f)) || null;
      const id = `ex:${el.exerciseId}:`;
      if (el.work.some(x => x.weight > 0)) {
        add('Exercises', id + 'top', `${el.exerciseName} · top weight`, 'kg', 1, day, best(x => x.weight || 0));
        add('Exercises', id + 'e1rm', `${el.exerciseName} · est. 1RM`, 'kg', 1, day,
          best(x => estimate1rm(x.weight, x.reps) || 0));
      } else {
        add('Exercises', id + 'reps', `${el.exerciseName} · best set`, 'reps', 0, day, best(x => x.reps || 0));
      }
    }
  }
  const profile = measurements.find(e => e.date === PROFILE)?.values || {};
  for (const e of measurements) {
    if (e.date === PROFILE) continue;
    for (const f of FIELDS) {
      const unit = PARTS.find(p => f.id === p.id || f.id === p.id + f.side).unit;
      add('Body', 'body:' + f.id, f.id === 'weight' ? 'Body weight' : f.name, unit, 1, e.date, e.values[f.id]);
    }
    add('Body', 'body:fat', 'Body fat', '%', 1, e.date, bodyFat(e.values, profile));
  }
  return [...metrics.values()].map(m => ({
    ...m,
    points: [...m.days].map(([day, v]) => ({ day, v: mean(v) })).sort((a, b) => a.day.localeCompare(b.day)),
  }));
}

// Each value minus the average of the weeks before it, which takes slow progress
// out of the picture: was this a good day for where you stood at the time?
function againstUsual(points) {
  return points.flatMap((p, i) => {
    const t = dayTime(p.day);
    const before = points.slice(0, i).filter(q => t - dayTime(q.day) <= USUAL_DAYS * DAY_MS);
    return before.length < 2 ? [] : [{ day: p.day, v: p.v - mean(before.map(q => q.v)) }];
  });
}

// Body measurements are too far apart for a six-week average: each side loses
// its straight-line trend over time instead
function detrend(pairs) {
  const t = pairs.map(p => dayTime(p.day) / DAY_MS), mt = mean(t);
  const tt = t.reduce((a, v) => a + (v - mt) ** 2, 0);
  if (!tt) return pairs;
  const off = key => {
    const mv = mean(pairs.map(p => p[key]));
    const slope = pairs.reduce((a, p, i) => a + (t[i] - mt) * (p[key] - mv), 0) / tt;
    return (p, i) => p[key] - mv - slope * (t[i] - mt);
  };
  const x = off('x'), y = off('y');
  return pairs.map((p, i) => ({ day: p.day, x: x(p, i), y: y(p, i) }));
}

// The points two metrics share: [{ day, x, y }] and what one point stands for
function pairUp(a, aPoints, b, bPoints) {
  const aBody = a.group === 'Body', bBody = b.group === 'Body';
  if (aBody !== bBody) {
    const [body, other] = aBody ? [aPoints, bPoints] : [bPoints, aPoints];
    const pairs = body.flatMap(p => {
      const near = other.filter(q => Math.abs(dayTime(q.day) - dayTime(p.day)) <= BODY_REACH * DAY_MS);
      if (!near.length) return [];
      const avg = mean(near.map(q => q.v));
      return [aBody ? { day: p.day, y: p.v, x: avg } : { day: p.day, y: avg, x: p.v }];
    });
    return { pairs, per: 'measurement' };
  }
  const shared = (as, bs) => {
    const byDay = new Map(bs.map(p => [p.day, p.v]));
    return as.filter(p => byDay.has(p.day)).map(p => ({ day: p.day, y: p.v, x: byDay.get(p.day) }));
  };
  const days = shared(aPoints, bPoints);
  if (days.length >= MIN_PAIRS) return { pairs: days, per: 'day' };
  // Lifts done on different days never meet: compare week by week instead
  const weekly = points => {
    const w = new Map();
    for (const p of points) {
      const k = weekStartDate(new Date(dayTime(p.day)));
      w.set(k, [...(w.get(k) || []), p.v]);
    }
    return [...w].map(([day, v]) => ({ day, v: mean(v) }));
  };
  const weeks = shared(weekly(aPoints), weekly(bPoints));
  return weeks.length > days.length ? { pairs: weeks, per: 'week' } : { pairs: days, per: 'day' };
}

// An axis without needless decimals (80, not 80.0)
const plainAxis = (extra = {}) => valueAxis(0, { ...extra,
  ticks: { ...valueAxis(0).ticks, callback: v => fmtNum(v, Number.isInteger(v) ? 0 : 1) } });

// Pearson r with the least-squares line; null when either side never changes
function fit(pairs) {
  if (pairs.length < 3) return null;
  const mx = mean(pairs.map(p => p.x)), my = mean(pairs.map(p => p.y));
  let xx = 0, yy = 0, xy = 0;
  for (const p of pairs) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
  if (xx < 1e-9 || yy < 1e-9) return null;
  return { r: xy / Math.sqrt(xx * yy), slope: xy / xx, mx, my };
}

const RANGES = [{ key: 91, label: '3 months' }, { key: 182, label: '6 months' }, { key: 0, label: 'All' }];
const MODES = [{ key: false, label: 'Values' }, { key: true, label: 'Against your usual' }];
const STORE = 'gymus-compare';

export const CompareView = {
  props: { sessions: { type: Array, default: () => [] } },
  setup(props) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
    const measurements = ref(null);
    const first = ref(saved.a ?? '');
    const second = ref(saved.b ?? null);    // '' = nothing
    const range = ref(saved.range ?? 0);
    const usual = ref(!!saved.usual);

    const metrics = computed(() => buildMetrics(props.sessions, measurements.value || []));
    const groups = computed(() => ['Check-in', 'Session', 'Exercises', 'Body']
      .map(name => ({ name, items: metrics.value.filter(m => m.group === name) }))
      .filter(g => g.items.length));
    const byId = id => metrics.value.find(m => m.id === id);

    // Start on the question people ask: a lift against last night's sleep
    const a = computed(() => byId(first.value)
      || metrics.value.find(m => m.id.endsWith(':e1rm')) || metrics.value[0] || null);
    const b = computed(() => second.value === '' ? null : byId(second.value) || byId('sleepTime') || null);
    const hasBody = computed(() => [a.value, b.value].some(m => m?.group === 'Body'));
    const relative = computed(() => usual.value && !hasBody.value);

    const series = (m, usually = relative.value) => {
      if (!m) return [];
      const points = usually ? againstUsual(m.points) : m.points;
      const from = range.value ? dayKey(new Date(Date.now() - range.value * DAY_MS)) : '';
      return points.filter(p => p.day >= from);
    };
    const aPoints = computed(() => series(a.value));
    const bPoints = computed(() => series(b.value));

    const show = (v, m, signed = relative.value) => {
      const d = signed ? Math.max(1, m.dec) : m.dec;
      const n = fmtNum(Math.abs(v), d);
      if (!Number(n.replace(/,/g, ''))) v = 0;   // no "+0.0"
      return (signed ? (v > 0 ? '+' : v < 0 ? '−' : '±') : v < 0 ? '−' : '') + n + (m.unit ? ' ' + m.unit : '');
    };

    const link = computed(() => {
      if (!a.value || !b.value || a.value.id === b.value.id) return null;
      // Two things that both rise over the months look linked even when they are
      // not, so the link is always read with that rise taken out
      const body = hasBody.value;
      const shared = pairUp(a.value, series(a.value, !body), b.value, series(b.value, !body));
      const per = shared.per;
      const pairs = body ? detrend(shared.pairs) : shared.pairs;
      const line = fit(pairs);
      const count = `${pairs.length} ${per}${pairs.length === 1 ? '' : 's'}`;
      const out = { pairs, per, line, count };
      if (pairs.length < MIN_PAIRS) return { ...out, line: null, title: 'Not enough yet', text: `It takes ${MIN_PAIRS} to judge a link. So far: ${count}.` };
      if (!line) return { ...out, title: 'Nothing to compare', text: 'One of the two has not changed in this period.' };
      const r = Math.abs(line.r), facts = `r = ${line.r.toFixed(2).replace('-', '−')} · ${count}`;
      // Below this, chance alone gives such an r more than about 1 time in 20
      if (r < Math.max(0.2, 2 / Math.sqrt(pairs.length - (body ? 1 : 0)))) {
        return r >= 0.3
          ? { ...out, title: 'No clear link yet', text: `With only ${count}, this could still be chance.`, facts }
          : { ...out, title: 'No clear link', text: 'These two move independently, as far as the data shows.', facts };
      }
      return { ...out, title: `${r < 0.4 ? 'Weak' : r < 0.6 ? 'Moderate' : 'Strong'} link`,
        text: `When ${b.value.label} is above your ${body ? 'trend' : 'usual'}, ${a.value.label} tends to be ${line.r > 0 ? 'above' : 'below'} it.`, facts };
    });

    const average = points => points.length ? mean(points.map(p => p.v)) : null;
    const summary = computed(() => [a.value, b.value].map((m, i) => {
      if (!m) return null;
      const points = i ? bPoints.value : aPoints.value;
      return { m, count: points.length, value: points.length ? show(average(points), m) : '–' };
    }).filter(Boolean));

    // ── Charts ───────────────────────────────────────────────────────────────
    const charts = {};
    function destroy() { for (const k of Object.keys(charts)) { charts[k].destroy(); delete charts[k]; } }
    const base = () => ({ responsive: true, maintainAspectRatio: false, animation: { duration: 250 } });
    const axisTitle = text => ({ display: true, text, color: TICK, font: { size: 11, family: FONT } });

    function timeConfig() {
      const sets = [[a.value, aPoints.value, ACCENT, 'y'], [b.value, bPoints.value, TOP_LINE, 'y2']].filter(([m]) => m);
      const xs = sets.flatMap(([, points]) => points.map(p => dayTime(p.day)));
      const axis = extra => plainAxis({ grace: '8%', ...extra });
      // Body measurements are months apart by design; elsewhere a long line is a break
      const dash = m => m.group === 'Body' ? {} : {
        segment: { borderDash: c => c.p1.parsed.x - c.p0.parsed.x > GAP_DAYS * DAY_MS ? [5, 5] : undefined } };
      return {
        type: 'line',
        data: { datasets: sets.map(([m, points, color, yAxisID], i) => ({
          label: m.label, yAxisID, order: i, metric: m,
          data: points.map(p => ({ x: dayTime(p.day), y: p.v })),
          borderColor: color, backgroundColor: color, borderWidth: i ? 1.5 : 2.5,
          pointRadius: points.length > 40 || (i && points.length > 1) ? 0 : 3, pointHoverRadius: 5, pointHitRadius: 10, ...dash(m),
        })) },
        options: {
          ...base(),
          interaction: { mode: 'nearest', axis: 'x', intersect: false },
          plugins: { legend: { display: false }, tooltip: { ...TOOLTIP, bodyFont: { size: 13, weight: '600', family: FONT }, callbacks: {
            title: items => fmtDay(items[0].parsed.x),
            label: item => `${item.dataset.label} ${show(item.parsed.y, item.dataset.metric)}`,
          } } },
          scales: {
            x: dateAxis(xs),
            y: axis(),
            ...(b.value && { y2: axis({ position: 'right', grid: { display: false } }) }),
          },
        },
        plugins: [hoverLine],
      };
    }

    const against = () => hasBody.value ? 'vs trend' : 'vs usual';
    function scatterConfig() {
      const { pairs, line, per } = link.value;
      const xs = pairs.map(p => p.x);
      const lo = Math.min(...xs), hi = Math.max(...xs);
      const trend = line ? [{ type: 'line', data: [lo, hi].map(x => ({ x, y: line.my + line.slope * (x - line.mx) })),
        borderColor: TOP_LINE, borderWidth: 1.5, borderDash: [5, 5], pointRadius: 0, pointHitRadius: 0 }] : [];
      return {
        type: 'scatter',
        data: { datasets: [
          { data: pairs, backgroundColor: ACCENT + '99', borderColor: CARD, borderWidth: 1, pointRadius: 5, pointHoverRadius: 7, pointHitRadius: 8 },
          ...trend,
        ] },
        options: {
          ...base(),
          plugins: { legend: { display: false }, tooltip: { ...TOOLTIP, bodyFont: { size: 13, weight: '600', family: FONT }, filter: item => item.datasetIndex === 0, callbacks: {
            title: items => (per === 'week' ? 'Week of ' : '') + fmtDay(dayTime(items[0].raw.day)),
            label: item => [`${a.value.label} ${show(item.raw.y, a.value, true)}`, `${b.value.label} ${show(item.raw.x, b.value, true)}`],
          } } },
          scales: {
            x: plainAxis({ grace: '5%', type: 'linear', title: axisTitle(`${b.value.label}, ${against()}`) }),
            y: plainAxis({ grace: '8%', title: axisTitle(`${a.value.label}, ${against()}`) }),
          },
        },
      };
    }

    function render() {
      destroy();
      nextTick(() => {
        if (measurements.value == null || !a.value) return;
        refreshPalette();
        const draw = (id, config) => {
          const canvas = document.getElementById(id);
          if (canvas) charts[id] = new Chart(canvas, config());
        };
        if (aPoints.value.length + bPoints.value.length) draw('cmp-time', timeConfig);
        if (link.value?.pairs.length) draw('cmp-scatter', scatterConfig);
      });
    }

    watch([first, second, range, usual], () => {
      try { localStorage.setItem(STORE, JSON.stringify({ a: first.value, b: second.value, range: range.value, usual: usual.value })); } catch {}
    });
    watch([a, b, range, relative, measurements], render);

    const onTap = e => dismissTips(charts, e);
    onMounted(async () => {
      document.addEventListener('pointerdown', onTap, true);
      measurements.value = await db.measurements.orderBy('date').toArray();
    });
    onUnmounted(() => { destroy(); document.removeEventListener('pointerdown', onTap, true); });

    const pickA = e => { first.value = e.target.value; };
    const pickB = e => { second.value = e.target.value; };
    return { measurements, groups, a, b, range, usual, hasBody, relative, aPoints, bPoints, summary, link, pickA, pickB, RANGES, MODES };
  },
  template: `
    <div class="an-stack">
      <p v-if="measurements != null && !a" class="an-empty">Nothing to compare yet.</p>
      <template v-else-if="a">
        <section class="card an-card">
          <label class="cmp-field">
            <span class="label"><i class="an-key-line"></i>Show</span>
            <select class="input" :value="a.id" @change="pickA">
              <optgroup v-for="g in groups" :key="g.name" :label="g.name">
                <option v-for="m in g.items" :key="m.id" :value="m.id">{{ m.label }}</option>
              </optgroup>
            </select>
          </label>
          <label class="cmp-field">
            <span class="label"><i class="an-key-line an-key-line--top"></i>Against</span>
            <select class="input" :value="b ? b.id : ''" @change="pickB">
              <option value="">Nothing</option>
              <optgroup v-for="g in groups" :key="g.name" :label="g.name">
                <option v-for="m in g.items" :key="m.id" :value="m.id">{{ m.label }}</option>
              </optgroup>
            </select>
          </label>
          <div class="seg seg--sm cmp-seg" v-seg>
            <button v-for="r in RANGES" :key="r.key" type="button" :class="['seg-btn', { active: range === r.key }]" @click="range = r.key">{{ r.label }}</button>
          </div>
        </section>

        <section class="card an-card">
          <div class="an-card-head"><span class="label">Over time</span><span class="an-head-note">Average</span></div>
          <div v-if="!hasBody" class="seg seg--sm cmp-seg" v-seg>
            <button v-for="m in MODES" :key="m.label" type="button" :class="['seg-btn', { active: usual === m.key }]" @click="usual = m.key">{{ m.label }}</button>
          </div>
          <p v-if="relative" class="an-sub">Each day compared with your average of the six weeks before it.</p>
          <p v-for="(s, i) in summary" :key="i" class="cmp-avg">
            <span><i :class="['an-key-line', { 'an-key-line--top': i }]"></i>{{ s.m.label }}</span><b>{{ s.value }}</b>
          </p>
          <div v-if="aPoints.length + bPoints.length" class="an-line"><canvas id="cmp-time"></canvas></div>
          <p v-else class="an-sub">No data in this period.</p>
        </section>

        <section v-if="link" class="card an-card">
          <div class="an-card-head"><span class="label">The link</span><span v-if="link.facts" class="an-head-note">{{ link.facts }}</span></div>
          <p class="cmp-verdict">{{ link.title }}</p>
          <p class="an-sub">{{ link.text }}</p>
          <div v-if="link.pairs.length" class="an-line cmp-scatter"><canvas id="cmp-scatter"></canvas></div>
          <p class="an-sub cmp-note">
            <template v-if="link.per === 'day'">One dot is one training day.</template>
            <template v-else-if="link.per === 'week'">These two rarely share a day, so one dot is one week.</template>
            <template v-else>One dot is one measurement, with training averaged over two weeks either side.</template>
            {{ hasBody ? 'Each is measured from its own trend' : 'Each day is measured from your six weeks before' }}, so steady progress alone does not count.
            A link does not show that one causes the other.
          </p>
        </section>
      </template>
    </div>
  `
};
