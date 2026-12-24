// body.js — Body view (menu: "Body"): body measurements, followed over time.
// Suggested: weight twice a week, the girths every two months.
//
// One entry per day in db.measurements: { id, date: 'YYYY-MM-DD', values }.
// Only what was filled in is stored.
//
// Height and sex, needed for the body fat estimate, sit in the same table under
// a day that never happens (PROFILE), so sync and backup carry them along.

import { db } from './db.js';
import { onSynced, sync, syncSoon } from './sync.js';
import { BodyMap, BodyMeasure } from './body-map.js';

const { ref, computed, onMounted, onUnmounted } = Vue;

// What is measured, and exactly where (`howFemale`: where the body fat formula
// wants another spot for women). `sides`: taken left and right, stored
// as <id>L and <id>R.
const PARTS = [
  { id: 'weight', label: 'Weight', unit: 'kg',
    how: 'Same scale each time, with little or no clothing. Twice a week.' },
  { id: 'neck', label: 'Neck',
    how: 'Just below the Adam\'s apple, relaxed. Every two months.' },
  { id: 'shoulders', label: 'Shoulders',
    how: 'Around the thickest part of the shoulders, across chest and upper back. Every two months.' },
  { id: 'chest', label: 'Chest',
    how: 'Around the thickest part, at nipple height or just above. Every two months.' },
  { id: 'arm', label: 'Arm', sides: true,
    how: 'Around the thickest part of the upper arm, in a classic biceps pose. Every two months.' },
  { id: 'forearm', label: 'Forearm', sides: true,
    how: 'Around the thickest part, just below the elbow, fist clenched. Every two months.' },
  { id: 'waist', label: 'Waist',
    how: 'At the navel (belly button), tape level, relaxed, after breathing out all the air you can. Every two months.',
    howFemale: 'At the narrowest part, usually a little above the navel, tape level, relaxed, after breathing out all the air you can. Every two months.' },
  { id: 'hips', label: 'Hips',
    how: 'Around the thickest part of the buttocks, feet together. Every two months.' },
  { id: 'thigh', label: 'Thigh', sides: true,
    how: 'Around the thickest part. Every two months.' },
  { id: 'calf', label: 'Calf', sides: true,
    how: 'Around the thickest part. Every two months.' },
].map(p => ({ unit: 'cm', ...p }));

// The stored values: one per part, two for a part with sides
const keys = p => p.sides
  ? [{ id: p.id + 'L', side: 'L', name: p.label + ' (left)' }, { id: p.id + 'R', side: 'R', name: p.label + ' (right)' }]
  : [{ id: p.id, side: '', name: p.label }];
const FIELDS = PARTS.flatMap(keys);

const PROFILE = '0000-00-00';

// U.S. Navy circumference method (Hodgdon & Beckett), metric, in per cent.
// Null when a measurement is missing or the numbers make no sense.
function bodyFat(v, { height, female }) {
  const girth = female ? v.waist + v.hips - v.neck : v.waist - v.neck;
  if (!(height > 0 && girth > 0)) return null;
  const density = female
    ? 1.29579 - 0.35004 * Math.log10(girth) + 0.22100 * Math.log10(height)
    : 1.0324 - 0.19077 * Math.log10(girth) + 0.15456 * Math.log10(height);
  const fat = 495 / density - 450;
  return fat >= 2 && fat <= 60 ? Math.round(fat * 10) / 10 : null;
}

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

export { PARTS, FIELDS, PROFILE, bodyFat };

export const BodyView = {
  components: { BodyMap, BodyMeasure },
  setup() {
    const entries = ref(null);       // oldest first
    const form = ref(null);          // { id, date, values: { field: text } } while editing
    const open = ref('');            // the part whose history is shown
    const info = ref('');            // the part whose instructions are shown
    const sure = ref(false);         // delete asked once
    const error = ref('');
    const queue = ref(null);         // parts being measured one by one

    const height = ref('');
    const female = ref(false);
    const profile = ref({ height: 0, female: false });

    const load = async () => {
      const all = await db.measurements.orderBy('date').toArray();
      profile.value = { height: 0, female: false, ...all.find(e => e.date === PROFILE)?.values };
      height.value = String(profile.value.height || '');
      female.value = !!profile.value.female;
      entries.value = all.filter(e => e.date !== PROFILE);
    };

    async function saveProfile() {
      const n = Number(height.value.trim().replace(',', '.'));
      const ok = n >= 100 && n <= 250;
      error.value = height.value.trim() && !ok ? 'Height is in cm, for example 178.' : '';
      const values = { height: ok ? Math.round(n * 10) / 10 : 0, female: female.value };
      if (values.height === profile.value.height && values.female === profile.value.female) return;
      const id = (await db.measurements.where('date').equals(PROFILE).first())?.id;
      await db.measurements.put({ date: PROFILE, values, ...(id != null ? { id } : {}) });
      profile.value = values;
      syncSoon();
    }
    const setSex = f => { female.value = f; saveProfile(); };

    // Estimate per day, for the entries that have what it takes
    const fats = computed(() => new Map((entries.value || [])
      .map(e => [e.date, bodyFat(e.values, profile.value)]).filter(([, fat]) => fat != null)));
    const fatRow = computed(() => {
      const points = [...fats.value].map(([date, value]) => ({ date, value }));
      if (!points.length) return null;
      const last = points[points.length - 1], previous = points[points.length - 2];
      const x = {
        id: 'fat', side: '', points, last,
        delta: previous ? change(previous.value, last.value) : '',
        total: points.length > 2 ? change(points[0].value, last.value) : '',
      };
      const weight = entries.value.find(e => e.date === last.date).values.weight;
      const kg = weight ? Math.round(weight * last.value) / 100 : 0;
      return {
        id: 'fat', label: 'Body fat', unit: '%', series: lines([x]),
        days: [...points].reverse().map(p => ({ date: p.date, values: [p.value] })),
        chart: points.length > 1, total: !!x.total,
        how: 'An estimate from height, neck and waist' + (profile.value.female ? ' and hips' : '')
          + ' (U.S. Navy method). It can be several points off; watch the change more than the number.'
          + (kg ? ` At the last weight: about ${Math.round(kg * 10) / 10} kg fat, ${Math.round((weight - kg) * 10) / 10} kg lean.` : ''),
      };
    });
    // Why there is no estimate yet
    const fatNeeds = computed(() => {
      if (fatRow.value || !entries.value?.length) return '';
      if (!profile.value.height) return 'Add your height to see an estimate of body fat.';
      return 'For a body fat estimate, measure neck and waist' + (profile.value.female ? ' and hips.' : '.');
    });
    onMounted(load);
    onUnmounted(onSynced(load));

    const latest = computed(() => entries.value?.[entries.value.length - 1]);
    const since = computed(() => {
      if (!latest.value) return '';
      const days = daysSince(latest.value.date);
      return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
    });

    const howFor = p => (profile.value.female && p.howFemale) || p.how;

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
        ...part, how: howFor(part), series: lines(series), days,
        chart: series.some(x => x.points.length > 1),
        total: series.some(x => x.total),
      };
    }).filter(Boolean));
    const heightInput = ref(null);
    const askHeight = () => { heightInput.value.scrollIntoView({ block: 'center' }); heightInput.value.focus({ preventScroll: true }); };
    const shown = computed(() => fatRow.value ? [fatRow.value, ...rows.value] : rows.value);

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

    const toMeasure = parts => parts.map(p => ({ ...p, how: howFor(p) }));
    const measure = ids => { queue.value = toMeasure(PARTS.filter(x => [].concat(ids).includes(x.id))); window.scrollTo(0, 0); };
    // Weight first, then down the body
    const measureAll = () => { queue.value = toMeasure(PARTS); window.scrollTo(0, 0); };
    const stopMeasuring = () => { queue.value = null; window.scrollTo(0, 0); };

    // Numbers measured one at a time all land on today's entry
    async function saveSome(values, done) {
      const date = today();
      await db.transaction('rw', db.measurements, async () => {
        const same = await db.measurements.where('date').equals(date).first();
        await db.measurements.put({ date, values: { ...same?.values, ...values }, ...(same ? { id: same.id } : {}) });
      });
      await load();
      syncSoon();
      done();
    }

    async function remove() {
      if (!sure.value) { sure.value = true; return; }
      await db.measurements.delete(form.value.id);
      await load();
      syncSoon();
      close();
    }

    return {
      PARTS, keys, ICON_INFO, heightInput, askHeight, fatRow, shown, fats, fatNeeds, height, female, saveProfile, setSex, sync, entries, form, open, info, sure, error, latest, since, rows, history, filled,
      before, edit, close, save, remove, showDate, today, howFor,
      profile, queue, measure, measureAll, stopMeasuring, saveSome,
    };
  },
  template: `
    <BodyMeasure v-if="queue" :queue="queue" :entries="entries" :female="profile.female" @save="saveSome" @close="stopMeasuring" />
    <div v-else class="main-content">
      <template v-if="form">
        <p class="section-title">{{ form.id == null ? 'New measurement' : 'Edit measurement' }}</p>
        <div class="card sync-terms">
          <ul class="body-rules">
            <li>In the morning, after the toilet, before eating or drinking.</li>
            <li>At least 48 hours after training, so pump and swelling are gone. Wait longer while a muscle is still sore.</li>
            <li>Standing, breathed out as far as you can.</li>
            <li>Flex each muscle fully, except neck and waist: leave those relaxed.</li>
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
            <p v-if="info === p.id" class="body-how">{{ howFor(p) }}</p>
          </template>
        </div>
        <p v-if="error" class="pref-foot text-danger mb-4">{{ error }}</p>
        <button class="btn btn-primary mb-2" :disabled="!filled.length" @click="save">Save</button>
        <button class="btn btn-ghost" @click="close">Cancel</button>
        <button v-if="form.id != null" class="btn btn-ghost text-danger mt-3" @click="remove">{{ sure ? 'Tap again to delete' : 'Delete this entry' }}</button>
      </template>

      <template v-else-if="entries">
        <p class="section-title">Body</p>
        <p class="pref-foot mb-4">{{ latest ? 'Last measured ' + since + '.' : 'Weigh twice a week, measure the rest every two months.' }}</p>
        <BodyMap :entries="entries" :female="profile.female" :height="profile.height"
          :fat="fatRow?.days[0].values[0]" @height="askHeight" @measure="measure" @all="measureAll" />
        <button class="btn btn-ghost mb-4" @click="edit()">Type several at once</button>

        <div class="pref-list mb-4">
          <label class="pref-row pref-row--static">
            <span class="pref-name">Height</span>
            <span class="body-box">
              <input type="text" inputmode="decimal" autocomplete="off" maxlength="5" placeholder="—"
                v-model="height" ref="heightInput" @change="saveProfile" @keyup.enter="$event.target.blur()">
            </span>
            <span class="body-unit">cm</span>
          </label>
          <div class="pref-row pref-row--static">
            <span class="pref-name">Sex</span>
            <div class="seg seg--sm pref-seg" v-seg role="group" aria-label="Sex, for the body fat formula">
              <button :class="['seg-btn', !female && 'active']" @click="setSex(false)">Male</button>
              <button :class="['seg-btn', female && 'active']" @click="setSex(true)">Female</button>
            </div>
          </div>
        </div>
        <p v-if="error" class="pref-foot text-danger mb-4">{{ error }}</p>
        <p v-if="fatNeeds" class="pref-foot mb-4">{{ fatNeeds }}</p>

        <template v-if="history.length">
          <div class="pref-list">
            <template v-for="r in shown" :key="r.id">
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
                  <span v-html="ICON_INFO"></span> {{ r.id === 'fat' ? 'How this is worked out' : 'Where to measure' }}
                </button>
                <p v-if="info === r.id" class="body-how body-how--inline">{{ r.how }}</p>
              </div>
            </template>
          </div>

          <p class="label pref-head body-history">Entries</p>
          <div class="pref-list">
            <button v-for="e in history" :key="e.id" class="pref-row" @click="edit(e)">
              <span class="pref-name">{{ showDate(e.date) }}</span>
              <span class="pref-value">{{ fats.has(e.date) ? fats.get(e.date) + ' % fat' : 'Edit' }}</span>
            </button>
          </div>
        </template>

        <p v-if="sync.on" class="pref-foot mt-3">Saved to your account, like your workouts.</p>
      </template>
    </div>
  `,
};
