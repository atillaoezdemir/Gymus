// body.js — Body view (menu: "Body"): body measurements, taken every couple of
// months, so each part can be followed over time.
//
// One entry per day in db.measurements: { id, date: 'YYYY-MM-DD', values }.
// Only what was filled in is stored.

import { db } from './db.js';
import { onSynced, sync, syncSoon } from './sync.js';

const { ref, computed, onMounted, onUnmounted } = Vue;

// What is measured, and exactly where. `sides`: taken left and right, stored
// as <id>L and <id>R.
const PARTS = [
  { id: 'weight', label: 'Weight', unit: 'kg',
    how: 'Same scale each time, with little or no clothing.' },
  { id: 'neck', label: 'Neck',
    how: 'Just below the Adam\'s apple, neck relaxed, looking straight ahead.' },
  { id: 'shoulders', label: 'Shoulders',
    how: 'Around the largest point of the shoulder muscles, flexed, across chest and upper back.' },
  { id: 'chest', label: 'Chest',
    how: 'Around the largest point, chest and back flexed, after a normal breath out.' },
  { id: 'arm', label: 'Arm', sides: true,
    how: 'Around the largest point of the upper arm, biceps flexed, elbow bent.' },
  { id: 'waist', label: 'Waist',
    how: 'At navel height, belly relaxed, after a normal breath out.' },
  { id: 'hips', label: 'Hips',
    how: 'Around the largest part of the buttocks, flexed, feet together.' },
  { id: 'thigh', label: 'Thigh', sides: true,
    how: 'Around the largest point, leg flexed.' },
  { id: 'calf', label: 'Calf', sides: true,
    how: 'Around the largest point, calf flexed.' },
].map(p => ({ unit: 'cm', ...p }));

// The stored values: one per part, two for a part with sides
const keys = p => p.sides
  ? [{ id: p.id + 'L', side: 'L', name: p.label + ' (left)' }, { id: p.id + 'R', side: 'R', name: p.label + ' (right)' }]
  : [{ id: p.id, side: '', name: p.label }];
const FIELDS = PARTS.flatMap(keys);

const ICON_INFO = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r="0.6" fill="currentColor"/></svg>`;

// The phone's own calendar day
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const showDate = date => new Date(date + 'T00:00:00')
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const daysSince = date => Math.round((Date.parse(today()) - Date.parse(date)) / 86_400_000);
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);
const change = (from, to) => signed(Math.round((to - from) * 10) / 10);

// Points spaced by time, so a long gap looks long. Both sides share one scale.
function lines(series) {
  const all = series.flatMap(x => x.points);
  const times = all.map(p => Date.parse(p.date));
  const values = all.map(p => p.value);
  const low = Math.min(...values), span = Math.max(...values) - low;
  const first = Math.min(...times), length = Math.max(...times) - first;
  return series.map(x => {
    const dots = x.points.map(p => ({
      x: 6 + 288 * (length ? (Date.parse(p.date) - first) / length : 0.5),
      y: span ? 58 - 52 * (p.value - low) / span : 32,
    }));
    return { ...x, dots, path: dots.map(d => `${d.x},${d.y}`).join(' ') };
  });
}

export const BodyView = {
  setup() {
    const entries = ref(null);       // oldest first
    const form = ref(null);          // { id, date, values: { field: text } } while editing
    const open = ref('');            // the part whose history is shown
    const info = ref('');            // the part whose instructions are shown
    const sure = ref(false);         // delete asked once
    const error = ref('');

    const load = async () => { entries.value = await db.measurements.orderBy('date').toArray(); };
    onMounted(load);
    onUnmounted(onSynced(load));

    const latest = computed(() => entries.value?.[entries.value.length - 1]);
    const since = computed(() => {
      if (!latest.value) return '';
      const days = daysSince(latest.value.date);
      return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
    });

    const rows = computed(() => PARTS.map(part => {
      const series = keys(part).map(k => {
        const points = (entries.value || []).filter(e => e.values[k.id] != null)
          .map(e => ({ date: e.date, value: e.values[k.id] }));
        if (!points.length) return null;
        const last = points[points.length - 1], previous = points[points.length - 2];
        return {
          ...k, points, last,
          delta: previous ? change(previous.value, last.value) : '',
          total: points.length > 2 ? change(points[0].value, last.value) : '',
        };
      }).filter(Boolean);
      if (!series.length) return null;
      // One line per day that has either side, newest first
      const days = [...new Set(series.flatMap(x => x.points.map(p => p.date)))].sort().reverse()
        .map(date => ({ date, values: series.map(x => x.points.find(p => p.date === date)?.value ?? '—') }));
      return {
        ...part, series: lines(series), days,
        chart: series.some(x => x.points.length > 1),
        total: series.some(x => x.total),
      };
    }).filter(Boolean));

    const history = computed(() => [...(entries.value || [])].reverse());

    // The value a field had before the day being entered, as a hint
    const before = id => {
      const earlier = (entries.value || []).filter(e => e.date < form.value.date && e.values[id] != null);
      return earlier.length ? String(earlier[earlier.length - 1].values[id]) : '';
    };

    function edit(entry) {
      form.value = {
        id: entry?.id ?? null,
        date: entry?.date ?? today(),
        values: Object.fromEntries(Object.entries(entry?.values || {}).map(([k, v]) => [k, String(v)])),
      };
      sure.value = false;
      error.value = '';
      info.value = '';
      window.scrollTo(0, 0);
    }
    const close = () => { form.value = null; info.value = ''; window.scrollTo(0, 0); };

    const filled = computed(() => FIELDS.filter(f => form.value?.values[f.id]?.trim()));

    async function save() {
      const { id, date, values } = form.value;
      if (!date || date > today()) { error.value = 'Pick a day that is not in the future.'; return; }
      const clean = {};
      for (const f of filled.value) {
        const n = Number(values[f.id].trim().replace(',', '.'));
        if (!(n > 0 && n < 500)) { error.value = `Check the number for ${f.name.toLowerCase()}.`; return; }
        clean[f.id] = Math.round(n * 10) / 10;
      }
      await db.transaction('rw', db.measurements, async () => {
        // A second entry on the same day adds to the first
        const same = await db.measurements.where('date').equals(date).first();
        const other = same && same.id !== id;
        const merged = other ? { ...same.values, ...clean } : clean;
        const keep = other ? same.id : id;
        if (other && id != null) await db.measurements.delete(id);
        await db.measurements.put({ date, values: merged, ...(keep != null ? { id: keep } : {}) });
      });
      await load();
      syncSoon();
      close();
    }

    async function remove() {
      if (!sure.value) { sure.value = true; return; }
      await db.measurements.delete(form.value.id);
      await load();
      syncSoon();
      close();
    }

    return {
      PARTS, keys, ICON_INFO, sync, entries, form, open, info, sure, error, latest, since, rows, history, filled,
      before, edit, close, save, remove, showDate, today,
    };
  },
  template: `
    <div class="main-content">
      <template v-if="form">
        <p class="section-title">{{ form.id == null ? 'New measurement' : 'Edit measurement' }}</p>
        <div class="card sync-terms">
          <ul class="body-rules">
            <li>In the morning, after the toilet, before eating or drinking.</li>
            <li>At least 48 hours after training, so pump and swelling are gone. Wait longer while a muscle is still sore.</li>
            <li>Standing. Flex the muscle and measure its largest point; neck and waist stay relaxed. Tape level and snug, not squeezing.</li>
          </ul>
        </div>
        <p class="pref-foot mb-4">Fill in what you measured; the rest can stay empty. The grey numbers are your last ones.</p>
        <div class="pref-list mb-4">
          <label class="pref-row pref-row--static">
            <span class="pref-name">Date</span>
            <input class="pref-input" type="date" :max="today()" v-model="form.date">
          </label>
          <template v-for="p in PARTS" :key="p.id">
            <div class="pref-row pref-row--static">
              <span class="pref-name body-name">{{ p.label }}
                <button type="button" class="body-info" :aria-expanded="info === p.id" :aria-label="'Where to measure: ' + p.label"
                  @click="info = info === p.id ? '' : p.id" v-html="ICON_INFO"></button>
              </span>
              <label v-for="k in keys(p)" :key="k.id" class="body-box">
                <span v-if="k.side" aria-hidden="true">{{ k.side }}</span>
                <input type="text" inputmode="decimal" autocomplete="off" maxlength="6" :aria-label="k.name"
                  :placeholder="before(k.id) || '—'" v-model="form.values[k.id]">
              </label>
              <span class="body-unit">{{ p.unit }}</span>
            </div>
            <p v-if="info === p.id" class="body-how">{{ p.how }}</p>
          </template>
        </div>
        <p v-if="error" class="pref-foot text-danger mb-4">{{ error }}</p>
        <button class="btn btn-primary mb-2" :disabled="!filled.length" @click="save">Save</button>
        <button class="btn btn-ghost" @click="close">Cancel</button>
        <button v-if="form.id != null" class="btn btn-ghost text-danger mt-3" @click="remove">{{ sure ? 'Tap again to delete' : 'Delete this entry' }}</button>
      </template>

      <template v-else-if="entries">
        <p class="section-title">Body</p>
        <p class="pref-foot mb-4">{{ latest ? 'Last measured ' + since + '.' : 'Measure every couple of months to see how each part changes.' }}</p>
        <button class="btn btn-primary mb-4" @click="edit()">New measurement</button>

        <template v-if="rows.length">
          <div class="pref-list">
            <template v-for="r in rows" :key="r.id">
              <button class="pref-row" :aria-expanded="open === r.id" @click="open = open === r.id ? '' : r.id; info = ''">
                <span class="pref-name">{{ r.label }}</span>
                <span class="body-values">
                  <span v-for="x in r.series" :key="x.id" class="body-value">
                    <span class="body-side">{{ x.side }}</span>
                    <span class="body-delta">{{ x.delta }}</span>
                    <span class="pref-value">{{ x.last.value }} {{ r.unit }}</span>
                  </span>
                </span>
              </button>
              <div v-if="open === r.id" class="body-detail">
                <svg v-if="r.chart" viewBox="0 0 300 64" role="img" :aria-label="r.label + ' over time'">
                  <g v-for="x in r.series" :key="x.id" :class="x.side === 'R' && 'body-right'">
                    <polyline :points="x.path" />
                    <circle v-for="(d, i) in x.dots" :key="i" :cx="d.x" :cy="d.y" r="3.5" />
                  </g>
                </svg>
                <p v-if="r.sides" class="body-point body-point--head">
                  <span></span><b v-for="x in r.series" :key="x.id"><i :class="['body-key', x.side === 'R' && 'body-right']"></i>{{ x.side === 'L' ? 'Left' : 'Right' }}</b>
                </p>
                <p v-for="day in r.days" :key="day.date" class="body-point">
                  <span>{{ showDate(day.date) }}</span><b v-for="(v, i) in day.values" :key="i">{{ v }}</b>
                </p>
                <p v-if="r.total" class="body-point">
                  <span>Since the first</span><b v-for="x in r.series" :key="x.id">{{ x.total || '—' }}</b>
                </p>
                <button type="button" class="body-where" :aria-expanded="info === r.id" @click="info = info === r.id ? '' : r.id">
                  <span v-html="ICON_INFO"></span> Where to measure
                </button>
                <p v-if="info === r.id" class="body-how body-how--inline">{{ r.how }}</p>
              </div>
            </template>
          </div>

          <p class="label pref-head body-history">Entries</p>
          <div class="pref-list">
            <button v-for="e in history" :key="e.id" class="pref-row" @click="edit(e)">
              <span class="pref-name">{{ showDate(e.date) }}</span>
              <span class="pref-value">Edit</span>
            </button>
          </div>
        </template>

        <p v-if="sync.on" class="pref-foot mt-3">Saved to your account, like your workouts.</p>
      </template>
    </div>
  `,
};
