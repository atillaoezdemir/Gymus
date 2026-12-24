// body-map.js — the Body view as a picture (experimental): a front figure whose
// parts are shaded by how well developed they are, compared with each other or
// with their own first measurement, or (front and back) by how much the logged
// sets trained each muscle lately; and a one-part-at-a-time screen to measure.

import { ValueWheel, vSeg, vFooterSpace } from './components.js';
import { db } from './db.js';
import { onSynced } from './sync.js';
import { weeklySets } from './muscles.js';

const { ref, computed, watch, onMounted, onUnmounted } = Vue;

// Weekly sets at which a muscle is fully shaded (10–20 is the usual advice)
const ENOUGH = 12;

// How large each part typically is next to the chest (chest = 1). Men:
// McCallum's proportions, plus a usual figure for shoulders and forearm; women:
// rough population proportions. Only used to compare one's own parts with each
// other, so the absolute size does not matter.
const RATIOS = {
  male:   { neck: 0.37, shoulders: 1.18, chest: 1, arm: 0.36, forearm: 0.29, thigh: 0.53, calf: 0.34 },
  female: { neck: 0.36, shoulders: 1.12, chest: 1, arm: 0.31, forearm: 0.26, thigh: 0.62, calf: 0.39 },
};

// Starting point of the wheel for a part never measured (cm, male, female)
const TYPICAL = {
  neck: [38, 33], shoulders: [115, 100], chest: [100, 90], arm: [34, 28], forearm: [28, 24],
  waist: [82, 72], hips: [96, 98], thigh: [56, 56], calf: [37, 36], weight: [75, 62],
};

// The figure, in a 200 × 420 box. Paths are the half on the viewer's left;
// the other half is the same path mirrored. It is drawn as in a mirror: your
// left side is on the left.
const SHAPES = {
  neck: 'M91 50 h9.4 v17 h-13 c3-4 4-10 4-17z',
  shoulders: 'M85 68 C74 69 62 71 57 80 C53 87 53 96 55 103 C60 99 64 92 70 88 C76 83 86 80 98 79 V69 Z',
  chest: 'M98.5 83 C87 83 76 86 71 92 C68 100 68 110 72 119 C79 126 91 126 98.5 121 Z',
  arm: 'M54.5 106 C59 103 64 98 68 95 C68 110 66 126 62 143 C59 150 49 149 47 142 C47 128 50 116 54.5 106 Z',
  forearm: 'M46.500 148 C51 153 58 153 61 148.500 C60 166 55 186 49 204 L40 202 C39 184 41 165 46.500 148 Z',
  waist: 'M98.5 125 C91 129 82 129 74 124 C76 141 79 156 78 172 C85 176 92 176 98.5 176 Z',
  hips: 'M98.5 180 C91 180 84 179 77 176 C73 187 69 197 69 208 C78 207 90 212 98.5 220 Z',
  thigh: 'M69 212 C79 211 91 217 97.500 225 C97 250 93 276 89 297 C85 302 77 302 74 297 C68 270 66 240 69 212 Z',
  calf: 'M74.500 307 C79 311 85 311 89 307 C93 324 91 345 86 366 L83 388 H76 C74 365 69 345 70 330 C70 321 72 313 74.500 307 Z',
};
const EXTRA = [   // head, hands and feet: not measured
  'M100 8 C90 8 84 15 84 26 C84 38 91 47 100 47 Z',
  'M39.500 206 L48.500 208 C50 216 47 228 42 229 C37 229 35 218 39.500 206 Z',
  'M75 392 H83 C85 400 85 406 83 409 H68 C66 403 70 398 75 392 Z',
];

// The training picture names muscles, not tape measurements: the same outline
// seen from the front and the back. A null muscle is never shaded.
const VIEWS = [
  { id: 'Front', shapes: [
    [SHAPES.neck, null], [SHAPES.shoulders, 'shoulders'], [SHAPES.chest, 'chest'], [SHAPES.arm, 'biceps'],
    [SHAPES.forearm, 'forearms'], [SHAPES.waist, 'abs'], [SHAPES.hips, null], [SHAPES.thigh, 'quads'], [SHAPES.calf, 'calves'],
  ] },
  { id: 'Back', shapes: [
    [SHAPES.neck, 'upperBack'], [SHAPES.shoulders, 'shoulders'],
    ['M98.5 83 C93 83 87 83 82 84 C86 94 92 104 98.5 112 Z', 'upperBack'],
    ['M78 86 C74 88 71 90 70 93 C68 108 73 122 79 132 C85 140 92 145 98.5 147 V117 C91 108 83 97 78 86 Z', 'lats'],
    ['M76 133 C78 147 79 160 78 172 C85 176 92 176 98.5 176 V151 C90 149 82 142 76 133 Z', 'lowerBack'],
    [SHAPES.arm, 'triceps'], [SHAPES.forearm, 'forearms'], [SHAPES.hips, 'glutes'],
    [SHAPES.thigh, 'hamstrings'], [SHAPES.calf, 'calves'],
  ] },
];

// Where each label sits: side of the figure, height, and the point it names.
// Parts with a left and right show each on its own side.
const MARKS = [
  { id: 'neck', key: 'neck', at: 'left', y: 46, to: [90, 59] },
  { id: 'shoulders', key: 'shoulders', at: 'right', y: 62, to: [139, 82] },
  { id: 'chest', key: 'chest', at: 'right', y: 108, to: [122, 106] },
  { id: 'arm', key: 'armL', side: 'L', at: 'left', y: 120, to: [57, 122] },
  { id: 'arm', key: 'armR', side: 'R', at: 'right', y: 148, to: [143, 122] },
  { id: 'waist', key: 'waist', at: 'left', y: 164, to: [83, 152] },
  { id: 'forearm', key: 'forearmL', side: 'L', at: 'left', y: 208, to: [47, 175] },
  { id: 'forearm', key: 'forearmR', side: 'R', at: 'right', y: 210, to: [153, 175] },
  { id: 'hips', key: 'hips', at: 'left', y: 252, to: [78, 196] },
  { id: 'thigh', key: 'thighL', side: 'L', at: 'left', y: 296, to: [80, 254] },
  { id: 'thigh', key: 'thighR', side: 'R', at: 'right', y: 262, to: [120, 254] },
  { id: 'calf', key: 'calfL', side: 'L', at: 'left', y: 350, to: [79, 338] },
  { id: 'calf', key: 'calfR', side: 'R', at: 'right', y: 338, to: [121, 338] },
];

const round = n => Math.round(n * 10) / 10;
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);
const clamp = n => Math.min(1, Math.max(0, n));
const shade = level => `color-mix(in srgb, var(--accent-dark) ${Math.round(12 + 88 * level)}%, var(--bg-card-alt))`;
const median = list => {
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Every stored value of one field, oldest first
const pointsOf = (entries, key) => entries.filter(e => e.values[key] != null)
  .map(e => ({ date: e.date, value: e.values[key] }));

export const BodyMap = {
  components: { ValueWheel },
  directives: { seg: vSeg },
  props: { entries: Array, female: Boolean },
  emits: ['measure', 'all'],
  setup(props) {
    // What was last picked; before that, training if nothing was measured yet
    const stored = localStorage.getItem('gymus-body-mode');
    const mode = ref(['balance', 'change', 'training'].includes(stored) ? stored
      : props.entries.length ? 'balance' : 'training');
    const pick = m => { mode.value = m; localStorage.setItem('gymus-body-mode', m); };

    const logs = ref([]);
    const load = async () => { logs.value = await db.sessionLogs.toArray(); };
    onMounted(load);
    onUnmounted(onSynced(load));

    const training = computed(() => weeklySets(logs.value));
    const muscles = computed(() => [...training.value.list].sort((a, b) => b.sets - a.sets)
      .map(m => ({ ...m, level: clamp(m.sets / ENOUGH) })));
    const views = computed(() => {
      const sets = Object.fromEntries(muscles.value.map(m => [m.id, m]));
      return VIEWS.map(v => ({ id: v.id, shapes: v.shapes.flatMap(([d, muscle], i) => ['L', 'R'].map(side => ({
        key: i + side, d, side, muscle,
        fill: sets[muscle]?.sets ? shade(sets[muscle].level) : '',
      }))) }));
    });
    const picked = ref('');          // the muscle whose exercises are listed
    const choose = id => { if (id) picked.value = picked.value === id ? '' : id; };
    const trainingVerdict = computed(() => {
      if (!muscles.value.some(m => m.sets)) return 'No sets logged in the last four weeks.';
      const none = muscles.value.filter(m => !m.sets).map(m => m.label.toLowerCase());
      if (!none.length) return 'Every muscle got some work.';
      if (none.length > 4) return `${none.length} muscles got no sets.`;
      const s = none.length > 1 ? none.slice(0, -1).join(', ') + ' and ' + none[none.length - 1] : none[0];
      return `Nothing for ${s}.`;
    });

    // Newest and first value of every part
    const values = computed(() => Object.fromEntries(MARKS.map(m => {
      const p = pointsOf(props.entries, m.key);
      return [m.key, p.length ? { last: p[p.length - 1].value, first: p[0].value, count: p.length } : null];
    })));

    // Each part against what would be usual for this body: its value over its
    // ratio gives a "chest size" it speaks for; the middle of those is the body.
    const balance = computed(() => {
      const ratios = RATIOS[props.female ? 'female' : 'male'];
      const own = {};
      for (const m of MARKS) if (ratios[m.id] && values.value[m.key]) own[m.key] = values.value[m.key].last / ratios[m.id];
      // Left and right count once, so arms and legs do not outvote the trunk
      const perPart = Object.keys(RATIOS.male).map(id => MARKS.filter(m => m.id === id && own[m.key])
        .map(m => own[m.key])).filter(l => l.length).map(l => l.reduce((a, b) => a + b) / l.length);
      if (perPart.length < 3) return null;
      const middle = median(perPart);
      return Object.fromEntries(Object.entries(own).map(([k, v]) => [k, v / middle]));
    });

    const parts = computed(() => MARKS.map(m => {
      const v = values.value[m.key];
      let level = null, note = '', good = false;
      if (v && mode.value === 'balance') {
        // 10 % under the usual is pale, 10 % over is full
        const rel = balance.value?.[m.key];
        if (rel) level = clamp((rel - 0.9) / 0.2);
      } else if (v && v.count > 1) {
        const delta = round(v.last - v.first);
        // A smaller waist is progress; hips are left unjudged
        const gain = m.id === 'waist' ? -delta : m.id === 'hips' ? 0 : delta;
        level = clamp(gain / v.first / 0.08);
        good = gain > 0;
        note = signed(delta);
      }
      const name = m.id[0].toUpperCase() + m.id.slice(1);
      return {
        ...m, name, note, good,
        value: v ? v.last : null,
        fill: level == null ? '' : shade(level),
        has: !!v,
        left: m.at === 'left',
      };
    }));

    // The figure's own shapes: the left half of a sided part is the viewer's left
    const shapes = computed(() => Object.entries(SHAPES).flatMap(([id, d]) => ['L', 'R'].map(side => {
      const part = parts.value.find(p => p.id === id && (!p.side || p.side === side));
      return { id, d, side, key: id + side, fill: part.fill, has: part.has };
    })));

    // One sentence on what stands out
    const verdict = computed(() => {
      if (!parts.value.some(p => p.has)) return 'Tap a part to add its first number.';
      if (mode.value === 'change') {
        if (!parts.value.some(p => p.note)) return 'Measure a part a second time to see it change.';
        return 'Darker parts have improved more since your first measurement.';
      }
      if (!balance.value) return 'Measure at least three of neck, shoulders, chest, arm, forearm, thigh and calf to compare them.';
      const by = {};
      for (const [key, rel] of Object.entries(balance.value)) {
        const id = key.replace(/[LR]$/, '');
        (by[id] ||= []).push(rel);
      }
      const ranked = Object.entries(by).map(([id, l]) => [id, l.reduce((a, b) => a + b) / l.length])
        .sort((a, b) => b[1] - a[1]);
      const [top, bottom] = [ranked[0], ranked[ranked.length - 1]];
      if (top[1] - bottom[1] < 0.04) return 'Your measured parts are well in proportion.';
      const word = id => ({ arm: 'arms', forearm: 'forearms', thigh: 'thighs', calf: 'calves' })[id] || id;
      const s = `${word(top[0])} lead, ${word(bottom[0])} lag behind.`;
      return s[0].toUpperCase() + s.slice(1).replace(/^(.*?)(neck|chest) lead,/, '$1$2 leads,').replace(/(neck|chest) lag behind/, '$1 lags behind');
    });

    // The figures worth a glance that are not a part of the picture
    const stats = computed(() => {
      const weight = pointsOf(props.entries, 'weight').pop()?.value;
      const s = values.value.shoulders?.last, w = values.value.waist?.last;
      return [
        { id: 'weight', label: 'Weight', value: weight ?? '—', unit: weight ? 'kg' : '' },
        { id: 'taper', label: 'Shoulder ÷ waist', value: s && w ? (s / w).toFixed(2) : '—', unit: '' },
      ];
    });

    return { SHAPES, EXTRA, ENOUGH, mode, pick, parts, shapes, verdict, stats, training, muscles, views, picked, choose, trainingVerdict };
  },
  template: `
    <div>
      <div class="seg seg--sm map-seg" v-seg role="group" aria-label="What the shading shows">
        <button :class="['seg-btn', mode === 'balance' && 'active']" @click="pick('balance')">Balance</button>
        <button :class="['seg-btn', mode === 'change' && 'active']" @click="pick('change')">Progress</button>
        <button :class="['seg-btn', mode === 'training' && 'active']" @click="pick('training')">Training</button>
      </div>

      <template v-if="mode === 'training'">
        <div class="card map-card">
          <div class="map-views">
            <figure v-for="v in views" :key="v.id">
              <svg viewBox="30 0 140 420" aria-hidden="true">
                <g v-for="flip in ['', 'translate(200 0) scale(-1 1)']" :key="flip" :transform="flip">
                  <path v-for="(d, i) in EXTRA" :key="i" :d="d" class="map-extra" />
                </g>
                <path v-for="s in v.shapes" :key="s.key" :d="s.d" :transform="s.side === 'R' ? 'translate(200 0) scale(-1 1)' : null"
                  :class="['map-part', !s.muscle && 'map-part--off', s.muscle && picked === s.muscle && 'map-part--picked']"
                  :style="s.fill ? { fill: s.fill } : null" @click="choose(s.muscle)" />
              </svg>
              <figcaption class="label">{{ v.id }}</figcaption>
            </figure>
          </div>
          <div class="map-legend" aria-hidden="true"><span>None</span><i></i><span>{{ ENOUGH }}+ sets a week</span></div>
          <p class="map-verdict">{{ trainingVerdict }}</p>
        </div>

        <p class="label pref-head">Sets a week, last 4 weeks</p>
        <div class="pref-list mb-4">
          <template v-for="m in muscles" :key="m.id">
            <button class="pref-row map-muscle" :aria-expanded="picked === m.id" @click="choose(m.id)">
              <span class="pref-name">{{ m.label }}</span>
              <span class="map-bar" aria-hidden="true"><i :style="{ width: m.level * 100 + '%' }"></i></span>
              <span class="pref-value">{{ m.sets }}</span>
            </button>
            <div v-if="picked === m.id" class="body-detail">
              <p v-for="e in m.exercises" :key="e.name" class="body-point"><span>{{ e.name }}</span><b>{{ e.sets }}</b></p>
              <p v-if="!m.exercises.length" class="body-point"><span>No exercise trained this lately.</span></p>
            </div>
          </template>
        </div>
        <p class="pref-foot mb-4">A set counts once for the muscles doing the work and half for those helping, judged by the exercise's name.
          <template v-if="training.unknown.length"> Not counted, name not recognised: {{ training.unknown.join(', ') }}.</template>
        </p>
      </template>

      <template v-else>
      <div class="card map-card">
        <div class="map">
          <svg viewBox="0 0 200 420" class="map-figure" aria-hidden="true">
            <g v-for="flip in ['', 'translate(200 0) scale(-1 1)']" :key="flip" :transform="flip">
              <path v-for="(d, i) in EXTRA" :key="i" :d="d" class="map-extra" />
            </g>
            <path v-for="s in shapes" :key="s.key" :d="s.d" :transform="s.side === 'R' ? 'translate(200 0) scale(-1 1)' : null"
              :class="['map-part', 'map-part--' + s.id, !s.has && 'map-part--empty']" :style="s.fill ? { fill: s.fill } : null"
              @click="$emit('measure', s.id)" />
            <line v-for="p in parts" :key="p.key" class="map-lead" :x1="p.left ? 24 : 176" :y1="p.y" :x2="p.to[0]" :y2="p.to[1]" />
            <circle v-for="p in parts" :key="'d' + p.key" class="map-dot" :cx="p.to[0]" :cy="p.to[1]" r="2" />
          </svg>
          <button v-for="p in parts" :key="p.key" type="button" :class="['map-label', p.left ? 'map-label--left' : 'map-label--right']"
            :style="{ top: (p.y / 420 * 100) + '%' }" :aria-label="'Measure ' + p.name + (p.side ? ' ' + p.side : '')"
            @click="$emit('measure', p.id)">
            <span>{{ p.name }}<i v-if="p.side"> {{ p.side }}</i></span>
            <b v-if="p.has">{{ mode === 'change' && p.note ? p.note : p.value }}</b>
            <b v-else class="map-add">+</b>
          </button>
        </div>
        <div class="map-legend" aria-hidden="true">
          <span>{{ mode === 'balance' ? 'Behind' : 'Same' }}</span><i></i><span>{{ mode === 'balance' ? 'Ahead' : 'Improved' }}</span>
        </div>
        <p class="map-verdict">{{ verdict }}</p>
      </div>

      <div class="map-stats">
        <button v-for="s in stats" :key="s.id" type="button" class="map-stat" @click="$emit('measure', s.id === 'taper' ? 'shoulders' : s.id)">
          <span class="label">{{ s.label }}</span>
          <b>{{ s.value }}<small v-if="s.unit"> {{ s.unit }}</small></b>
        </button>
      </div>
      <button class="btn btn-primary mb-4" @click="$emit('all')">Measure step by step</button>
      </template>
    </div>
  `,
};

// One part per screen, on the same ruler sets are entered with. `queue` holds
// the parts still to go; a tour is simply a longer queue.
export const BodyMeasure = {
  components: { ValueWheel },
  directives: { footerSpace: vFooterSpace },
  props: { queue: Array, entries: Array, female: Boolean },
  emits: ['save', 'close'],
  setup(props, { emit }) {
    const index = ref(0);
    const part = computed(() => props.queue[index.value]);
    const fields = computed(() => part.value.sides
      ? [{ key: part.value.id + 'L', label: 'Left' }, { key: part.value.id + 'R', label: 'Right' }]
      : [{ key: part.value.id, label: part.value.label }]);

    const draft = ref({});
    const touched = ref(false);
    const history = key => pointsOf(props.entries, key);
    watch(part, () => {
      touched.value = false;
      draft.value = Object.fromEntries(fields.value.map(f => [f.key,
        history(f.key).pop()?.value ?? TYPICAL[part.value.id][props.female ? 1 : 0]]));
    }, { immediate: true });
    const set = (key, v) => { draft.value = { ...draft.value, [key]: v }; touched.value = true; };

    const last = computed(() => fields.value.map(f => ({ ...f, point: history(f.key).pop() })));
    // A part never measured has to be moved first, or a made-up number is saved
    const canSave = computed(() => touched.value || last.value.every(f => f.point));
    const tour = computed(() => props.queue.length > 1);

    const next = () => { if (index.value < props.queue.length - 1) index.value++; else emit('close'); };
    const busy = ref(false);
    async function save() {
      if (busy.value) return;
      busy.value = true;
      await new Promise(done => emit('save', { ...draft.value }, done));
      busy.value = false;
      next();
    }
    const showDate = date => new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

    const shapesFor = computed(() => Object.entries(SHAPES).flatMap(([id, d]) =>
      ['', 'translate(200 0) scale(-1 1)'].map((t, i) => ({ key: id + i, d, t, on: id === part.value.id }))));

    return { index, part, fields, draft, set, last, canSave, tour, next, save, showDate, shapesFor, EXTRA };
  },
  template: `
    <div class="main-content map-measure">
      <p class="section-title">{{ part.label }}</p>
      <p v-if="tour" class="pref-foot">{{ index + 1 }} of {{ queue.length }}</p>

      <svg v-if="part.id !== 'weight'" viewBox="0 0 200 420" class="map-mini" aria-hidden="true">
        <g v-for="flip in ['', 'translate(200 0) scale(-1 1)']" :key="flip" :transform="flip">
          <path v-for="(d, i) in EXTRA" :key="i" :d="d" class="map-extra" />
        </g>
        <path v-for="s in shapesFor" :key="s.key" :d="s.d" :transform="s.t || null" :class="['map-mini-part', s.on && 'on']" />
      </svg>
      <p class="map-how">{{ part.how }}</p>

      <div class="map-wheels">
        <div v-for="f in last" :key="part.id + f.key">
          <ValueWheel :model-value="draft[f.key]" @update:model-value="v => set(f.key, v)"
            :label="f.label + ' · ' + part.unit" :step="0.5" :grain="0.1" :min="1" :max="300" :major="2" :px="22" :coast="12" />
          <p class="map-last">{{ f.point ? 'Last ' + f.point.value + ' · ' + showDate(f.point.date) : 'Not measured yet' }}</p>
        </div>
      </div>

      <div class="footer-bar-spacer" v-footer-space></div>
      <div class="footer-bar">
        <div class="flex gap-2">
          <button class="btn btn-outline" style="flex:1;" @click="$emit('close')">{{ tour ? 'Finish' : 'Cancel' }}</button>
          <button v-if="tour" class="btn btn-outline" style="flex:1;" @click="next">Skip</button>
          <button class="btn btn-accent" style="flex:2;" :disabled="!canSave" @click="save">Save</button>
        </div>
      </div>
    </div>
  `,
};
