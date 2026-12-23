// body.js — Body view (menu: "Body"): body measurements, taken every couple of
// months, so each part can be followed over time.
//
// One entry per day in db.measurements: { id, date: 'YYYY-MM-DD', values }.
// Only what was filled in is stored.

import { db } from './db.js';
import { onSynced, sync, syncSoon } from './sync.js';

const { ref, computed, onMounted, onUnmounted } = Vue;

const FIELDS = [
  { id: 'weight', label: 'Weight', unit: 'kg' },
  { id: 'neck', label: 'Neck' },
  { id: 'shoulders', label: 'Shoulders' },
  { id: 'chest', label: 'Chest' },
  { id: 'armL', label: 'Arm, left' },
  { id: 'armR', label: 'Arm, right' },
  { id: 'waist', label: 'Waist' },
  { id: 'hips', label: 'Hips' },
  { id: 'thighL', label: 'Thigh, left' },
  { id: 'thighR', label: 'Thigh, right' },
  { id: 'calfL', label: 'Calf, left' },
  { id: 'calfR', label: 'Calf, right' },
].map(f => ({ unit: 'cm', ...f }));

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

// Points spaced by time, so a long gap looks long
function line(points) {
  const times = points.map(p => Date.parse(p.date));
  const values = points.map(p => p.value);
  const low = Math.min(...values), span = Math.max(...values) - low;
  const first = times[0], length = times[times.length - 1] - first;
  return points.map((p, i) => ({
    x: 6 + 288 * (length ? (times[i] - first) / length : 0.5),
    y: span ? 58 - 52 * (p.value - low) / span : 32,
  }));
}

export const BodyView = {
  setup() {
    const entries = ref(null);       // oldest first
    const form = ref(null);          // { id, date, values: { field: text } } while editing
    const open = ref('');            // the field whose history is shown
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

    const rows = computed(() => FIELDS.map(f => {
      const points = (entries.value || []).filter(e => e.values[f.id] != null)
        .map(e => ({ date: e.date, value: e.values[f.id] }));
      if (!points.length) return null;
      const last = points[points.length - 1], previous = points[points.length - 2];
      const dots = line(points);
      return {
        ...f, points, last,
        delta: previous ? change(previous.value, last.value) : '',
        total: points.length > 2 ? change(points[0].value, last.value) : '',
        dots, path: dots.map(d => `${d.x},${d.y}`).join(' '),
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
      window.scrollTo(0, 0);
    }
    const close = () => { form.value = null; window.scrollTo(0, 0); };

    const filled = computed(() => FIELDS.filter(f => form.value?.values[f.id]?.trim()));

    async function save() {
      const { id, date, values } = form.value;
      if (!date || date > today()) { error.value = 'Pick a day that is not in the future.'; return; }
      const clean = {};
      for (const f of filled.value) {
        const n = Number(values[f.id].trim().replace(',', '.'));
        if (!(n > 0 && n < 500)) { error.value = `Check the number for ${f.label.toLowerCase()}.`; return; }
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
      FIELDS, sync, entries, form, open, sure, error, latest, since, rows, history, filled,
      before, edit, close, save, remove, showDate, today,
    };
  },
  template: `
    <div class="main-content">
      <template v-if="form">
        <p class="section-title">{{ form.id == null ? 'New measurement' : 'Edit measurement' }}</p>
        <p class="pref-foot mb-4">Fill in what you measured; the rest can stay empty. The grey numbers are your last ones.</p>
        <div class="pref-list mb-4">
          <label class="pref-row pref-row--static">
            <span class="pref-name">Date</span>
            <input class="pref-input" type="date" :max="today()" v-model="form.date">
          </label>
          <label v-for="f in FIELDS" :key="f.id" class="pref-row pref-row--static">
            <span class="pref-name">{{ f.label }}</span>
            <input class="pref-input body-input" type="text" inputmode="decimal" autocomplete="off" maxlength="6"
              :placeholder="before(f.id) || '—'" v-model="form.values[f.id]">
            <span class="body-unit">{{ f.unit }}</span>
          </label>
        </div>
        <p v-if="error" class="pref-foot text-danger mb-4">{{ error }}</p>
        <button class="btn btn-primary mb-2" :disabled="!filled.length" @click="save">Save</button>
        <button class="btn btn-ghost" @click="close">Cancel</button>
        <button v-if="form.id != null" class="btn btn-ghost text-danger mt-3" @click="remove">{{ sure ? 'Tap again to delete' : 'Delete this entry' }}</button>
      </template>

      <template v-else-if="entries">
        <p class="section-title">Body</p>
        <p class="pref-foot mb-4">{{ latest ? 'Last measured ' + since + '.' : 'Measure every couple of months, at the same time of day, to see how each part changes.' }}</p>
        <button class="btn btn-primary mb-4" @click="edit()">New measurement</button>

        <template v-if="rows.length">
          <div class="pref-list">
            <template v-for="r in rows" :key="r.id">
              <button class="pref-row" :aria-expanded="open === r.id" @click="open = open === r.id ? '' : r.id">
                <span class="pref-name">{{ r.label }}</span>
                <span v-if="r.delta" class="body-delta">{{ r.delta }}</span>
                <span class="pref-value">{{ r.last.value }} {{ r.unit }}</span>
              </button>
              <div v-if="open === r.id" class="body-detail">
                <svg v-if="r.points.length > 1" viewBox="0 0 300 64" role="img" :aria-label="r.label + ' over time'">
                  <polyline :points="r.path" />
                  <circle v-for="(d, i) in r.dots" :key="i" :cx="d.x" :cy="d.y" r="3.5" />
                </svg>
                <p v-for="p in [...r.points].reverse()" :key="p.date" class="body-point">
                  <span>{{ showDate(p.date) }}</span><b>{{ p.value }} {{ r.unit }}</b>
                </p>
                <p v-if="r.total" class="body-point"><span>Since the first</span><b>{{ r.total }} {{ r.unit }}</b></p>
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
