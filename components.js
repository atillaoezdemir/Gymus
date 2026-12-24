// components.js — shared reusable components

import { rpeOn } from './effort.js';

const { ref, computed, watch, onMounted, onUnmounted } = Vue;

// ── DrumPicker ────────────────────────────────────────────────────────────────
// Horizontal drag-to-select numeric input snapping to `step` multiples.
export const DrumPicker = {
  props: {
    modelValue: { type: Number, default: 0 },
    step: { type: Number, default: 1 },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 9999 },
    unit: { type: String, default: '' },
    decimals: { type: Number, default: 0 },
    small: { type: Boolean, default: false }
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const startX = ref(null);
    const baseVal = ref(props.modelValue);
    const liveVal = ref(props.modelValue);
    const dragging = ref(false);
    const PX = 72; // pixels per step

    watch(() => props.modelValue, v => { baseVal.value = v; liveVal.value = v; });

    function clampSnap(v) {
      const snapped = Math.round(v / props.step) * props.step;
      const clamped = Math.max(props.min, Math.min(props.max, snapped));
      return parseFloat(clamped.toFixed(10)); // avoid float drift
    }

    function fmt(v) { return Number(v).toFixed(props.decimals); }

    const leftVal = computed(() => {
      const raw = liveVal.value - props.step;
      return raw < props.min ? '•' : fmt(clampSnap(raw));
    });
    const rightVal = computed(() => {
      const raw = liveVal.value + props.step;
      return raw > props.max ? '•' : fmt(clampSnap(raw));
    });

    function onStart(x) { startX.value = x; baseVal.value = props.modelValue; dragging.value = true; }

    function onMove(x) {
      if (!dragging.value) return;
      const delta = startX.value - x;
      const steps = Math.round(delta / PX);
      liveVal.value = clampSnap(baseVal.value + steps * props.step);
    }

    function onEnd() {
      if (!dragging.value) return;
      dragging.value = false;
      emit('update:modelValue', liveVal.value);
    }

    return { liveVal, leftVal, rightVal, fmt, dragging, onStart, onMove, onEnd };
  },
  template: `
    <div style="user-select:none; touch-action:none; cursor:ew-resize;"
         :class="{'drum-small': small}"
         @touchstart.prevent="onStart($event.touches[0].clientX)"
         @touchmove.prevent="onMove($event.touches[0].clientX)"
         @touchend="onEnd"
         @mousedown="onStart($event.clientX)"
         @mousemove="dragging && onMove($event.clientX)"
         @mouseup="onEnd"
         @mouseleave="dragging && onEnd()">
      <div class="drum-container" style="display:flex; justify-content:center; align-items:center;">
        <div class="drum-item" style="flex:1; display:flex; justify-content:flex-end;"><span class="drum-side">{{ leftVal }}</span></div>
        <div class="drum-item" style="flex:none; display:flex; justify-content:center; align-items:baseline; min-width:inherit;" :class="small ? 'drum-center-box-small' : 'drum-center-box'">
          <span class="drum-center-val" style="min-width:auto; text-align:right;">{{ fmt(liveVal) }}</span>
          <span v-if="unit" class="drum-unit" style="padding-left:6px;">{{ unit }}</span>
        </div>
        <div class="drum-item" style="flex:1; display:flex; justify-content:flex-start;"><span class="drum-side">{{ rightVal }}</span></div>
      </div>
    </div>
  `
};



// ── SetIndicator ──────────────────────────────────────────────────────────────
export const SetIndicator = {
  props: {
    total: { type: Number, default: 0 },
    current: { type: Number, default: 0 },
    sets: { type: Array, default: () => [] },
  },
  template: `
    <div class="set-indicator">
      <div v-for="i in total" :key="i"
           :class="['set-dot',
             sets[i-1]?.skipped ? 'skipped' :
             i - 1 < current ? 'done' :
             i - 1 === current ? 'active' : '']">
      </div>
    </div>
  `
};



// ── Stopwatch composable ──────────────────────────────────────────────────────
export function useStopwatch(autoStart = false) {
  const elapsed = ref(0);
  const running = ref(false);
  let startTime = null;
  let interval = null;

  function start() {
    if (running.value) return;
    startTime = Date.now() - elapsed.value * 1000;
    running.value = true;
    interval = setInterval(() => { elapsed.value = Math.floor((Date.now() - startTime) / 1000); }, 500);
  }
  function stop() { running.value = false; clearInterval(interval); }
  function reset() { stop(); elapsed.value = 0; }
  function restart() { reset(); start(); }

  function fmt(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  onUnmounted(() => clearInterval(interval));
  if (autoStart) onMounted(() => start());

  return { elapsed, running, start, stop, reset, restart, fmt };
}

// ── Fixed footer spacer ──────────────────────────────────────────────────────
// Reserves exactly the footer's height (it grows with hints or Undo) so the
// last item rests 16px above it, instead of guessing with a fixed spacer.
export const vFooterSpace = {
  mounted(el) {
    const footer = el.nextElementSibling;
    const fit = () => {
      const prev = el.previousElementSibling;
      const prevMargin = prev ? parseFloat(getComputedStyle(prev).marginBottom) || 0 : 0;
      const scroller = el.closest('.main-content');
      const pad = scroller ? parseFloat(getComputedStyle(scroller).paddingBottom) || 0 : 0;
      el.style.height = Math.max(0, footer.offsetHeight + 16 - pad - prevMargin) + 'px';
    };
    el._ro = new ResizeObserver(fit);
    el._ro.observe(footer);
    fit();
  },
  unmounted(el) { el._ro?.disconnect(); }
};

// ── Segmented control: the selection slides ─────────────────────────────────
// On a .seg, v-seg adds one highlight behind the buttons that slides to
// whichever .seg-btn has .active (as on iOS), in place of each button fading
// its own background. With no active button it hides, and the next pick
// appears in place rather than sliding in from the side.
export const vSeg = {
  mounted(el) {
    const thumb = document.createElement('span');
    thumb.className = 'seg-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    el.prepend(thumb);
    el.classList.add('has-thumb');
    let shown = false;
    const place = animate => {
      const btn = el.querySelector('.seg-btn.active');
      if (!btn) { thumb.style.opacity = '0'; shown = false; return; }
      const still = !animate || !shown;
      if (still) thumb.classList.add('still');
      thumb.style.width = btn.offsetWidth + 'px';
      thumb.style.height = btn.offsetHeight + 'px';
      thumb.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
      thumb.style.opacity = '1';
      shown = true;
      if (still) { void thumb.offsetWidth; thumb.classList.remove('still'); }
    };
    const mo = new MutationObserver(list => {
      if (list.some(m => m.target !== thumb)) place(true);
    });
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
    const ro = new ResizeObserver(() => place(false));
    ro.observe(el);
    el._seg = { mo, ro };
    place(false);
  },
  unmounted(el) { el._seg?.mo.disconnect(); el._seg?.ro.disconnect(); }
};

// ── ValueWheel ───────────────────────────────────────────────────────────────
// One big number over a ruler. Swipe anywhere on it: the ruler follows the
// finger 1:1, coasts and settles on a tick. Tap left or right of the number to
// nudge one step, or the number itself to type. Swipes land on multiples of
// `step`; typing accepts anything on the finer `grain`.
export const ValueWheel = {
  props: {
    modelValue: { type: Number, default: 0 },
    label: { type: String, default: '' },
    step: { type: Number, default: 1 },
    grain: { type: Number, default: 1 },
    min: { type: Number, default: 0 },
    max: { type: Number, default: 999 },
    major: { type: Number, default: 5 },     // a taller tick on multiples of this
    px: { type: Number, default: 16 },       // tick spacing = finger travel per step
    coast: { type: Number, default: 3 },     // most slots a flick can add
    tune: { type: String, default: '' },     // TEMP: shows sensitivity buttons, saved under this key
    typeable: { type: Boolean, default: true },   // tapping the number opens the keyboard
    peek: { type: Boolean, default: false },      // neighbouring numbers stay faintly visible at rest
    unset: { type: Boolean, default: false },     // no answer yet: a dash until the wheel is touched
  },
  emits: ['update:modelValue', 'touch'],
  setup(props, { emit }) {
    const input = ref(null);
    const text = ref(null);                  // raw text while typing, else null
    const origin = ref(props.modelValue);    // value sitting at slot 0
    const pos = ref(0);                      // strip position in slots, fractional
    // TEMP tuning: px and coast are adjustable and remembered per wheel
    const saved = (() => { try { return JSON.parse(localStorage.getItem('vw-tune-' + props.tune)) || {}; } catch { return {}; } })();
    const pxv = ref(props.tune && saved.px ? saved.px : props.px);
    const coastv = ref(props.tune && saved.coast != null ? saved.coast : props.coast);
    function setTune(k, d) {
      // Bigger steps further up so high values are a few taps away
      if (k === 'px') {
        const v = pxv.value, step = (d > 0 ? v >= 100 : v > 100) ? 10 : (d > 0 ? v >= 40 : v > 40) ? 5 : 2;
        pxv.value = Math.max(4, Math.min(400, v + Math.sign(d) * step));
      }
      else coastv.value = Math.max(0, Math.min(40, coastv.value + d));
      try { localStorage.setItem('vw-tune-' + props.tune, JSON.stringify({ px: pxv.value, coast: coastv.value })); } catch {}
    }
    // px between numbers as they slide past; when peeking, one tick apart so
    // each number sits over its own tick and moves with the finger
    const slide = () => props.peek ? pxv.value : 150;

    const tidy = v => parseFloat(Math.min(props.max, Math.max(props.min, v)).toFixed(4));
    // Slot n counted from origin; an off-grid origin (7) sits between its grid neighbours
    function at(n) {
      if (!n) return origin.value;
      const q = origin.value / props.step, e = 1e-6;
      return tidy(((n > 0 ? Math.floor(q + e) : Math.ceil(q - e)) + n) * props.step);
    }
    const lo = () => -Math.ceil((origin.value - props.min) / props.step - 1e-6);
    const hi = () => Math.ceil((props.max - origin.value) / props.step - 1e-6);
    const clampSlot = n => Math.min(hi(), Math.max(lo(), n));
    const current = () => at(clampSlot(Math.round(pos.value)));

    function rebase(v) { origin.value = v; pos.value = 0; }
    watch(() => props.modelValue, v => { if (v !== current()) { stop(); rebase(v); } });
    function publish() { const v = current(); if (v !== props.modelValue) emit('update:modelValue', v); }

    const value = computed(() => current());
    // The number itself slides with the ruler; at rest only the middle one shows
    const nums = computed(() => {
      const mid = Math.round(pos.value), out = [], reach = props.peek ? 2 : 1;
      for (let n = mid - reach; n <= mid + reach; n++) {
        if (n < lo() || n > hi()) continue;
        const d = n - pos.value, away = Math.min(1, Math.abs(d));
        // Peek: one step away is faint (0.28), two steps away gone
        const opacity = props.peek ? Math.max(0, 1 - 0.72 * away - 0.28 * Math.max(0, Math.abs(d) - 1)) : 1 - away;
        const scale = 1 - (props.peek ? 0.4 : 0.25) * away;
        out.push({ n, v: at(n), style: { transform: `translate(-50%, -50%) translateX(${d * slide()}px) scale(${scale})`, opacity } });
      }
      return out;
    });
    const ticks = computed(() => {
      const mid = Math.round(pos.value), out = [];
      for (let n = mid - 12; n <= mid + 12; n++) {
        if (n < lo() || n > hi()) continue;
        const v = at(n), q = v / props.major;
        out.push({ n, major: Math.abs(q - Math.round(q)) < 1e-6, x: (n - pos.value) * pxv.value });
      }
      return out;
    });

    // ── Motion ──
    let raf = null;
    function stop() { if (raf) cancelAnimationFrame(raf); raf = null; }
    function glide(target) {
      stop();
      const from = pos.value, dist = target - from;
      const done = () => { raf = null; pos.value = target; publish(); rebase(current()); };
      if (!dist || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
      const ms = Math.min(1100, 240 + Math.abs(dist) * 45), t0 = performance.now();
      const tick = now => {
        const t = Math.min(1, Math.max(0, (now - t0) / ms));
        pos.value = from + dist * (1 - Math.pow(1 - t, 3));
        publish();
        if (t < 1) raf = requestAnimationFrame(tick); else done();
      };
      raf = requestAnimationFrame(tick);
    }

    let drag = null;
    function down(e) {
      if (e.button > 0 || text.value !== null) return;
      stop();
      drag = { x: e.clientX, pos: pos.value, moved: false, trail: [[e.timeStamp, e.clientX]] };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    function move(e) {
      if (!drag) return;
      const dx = drag.x - e.clientX;
      if (Math.abs(dx) > 6) drag.moved = true;
      if (!drag.moved) return;
      if (props.unset) emit('touch');
      drag.trail.push([e.timeStamp, e.clientX]);
      if (drag.trail.length > 6) drag.trail.shift();
      let p = drag.pos + dx / pxv.value;
      if (p < lo()) p = lo() + (p - lo()) * 0.25;
      if (p > hi()) p = hi() + (p - hi()) * 0.25;
      pos.value = p;
      publish();
    }
    function up(e) {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.moved) {
        // The first tap only shows the middle of the scale
        if (props.unset) { emit('touch'); return; }
        const r = e.currentTarget.getBoundingClientRect();
        const off = e.clientX - (r.left + r.width / 2);
        if (Math.abs(pos.value - Math.round(pos.value)) > 0.01) { glide(clampSlot(Math.round(pos.value))); return; }
        const side = Math.abs(off) < 70 ? 0 : Math.sign(off);
        if (side) glide(clampSlot(Math.round(pos.value) + side));
        return;
      }
      const [t, x] = d.trail[0];
      const still = e.timeStamp - d.trail[d.trail.length - 1][0] > 80;
      const v = still || e.timeStamp <= t ? 0 : (x - e.clientX) / pxv.value / (e.timeStamp - t);   // slots per ms
      const extra = Math.max(-coastv.value, Math.min(coastv.value, v * 320));
      glide(clampSlot(Math.round(pos.value + extra)));
    }
    function cancel() { if (drag) { drag = null; glide(clampSlot(Math.round(pos.value))); } }

    // The middle number opens the keyboard; done on click, which iOS requires
    let downX = 0;
    function press(e) { downX = e.clientX; down(e); }
    function tap(e) {
      if (!props.typeable || text.value !== null || Math.abs(e.clientX - downX) > 6) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (Math.abs(e.clientX - (r.left + r.width / 2)) >= 70) return;
      input.value.focus();
      input.value.select();
    }
    const shown = computed(() => text.value ?? String(props.modelValue));
    function onFocus() { stop(); rebase(props.modelValue); text.value = String(props.modelValue); }
    function onInput(e) {
      text.value = e.target.value;
      const v = parseFloat(text.value.replace(',', '.'));
      if (Number.isFinite(v)) { const g = tidy(Math.round(v / props.grain) * props.grain); if (g !== props.modelValue) emit('update:modelValue', g); }
    }
    function onBlur() { text.value = null; }

    onUnmounted(stop);
    return { input, text, shown, value, nums, ticks, pxv, coastv, setTune, press, move, up, cancel, tap, onFocus, onInput, onBlur };
  },
  template: `
    <div class="vw">
      <span class="label">{{ label }}</span>
      <div class="vw-strip" :class="{ typing: text !== null }" @pointerdown="press" @pointermove="move" @pointerup="up" @pointercancel="cancel" @click="tap">
        <div class="vw-value" :class="{ peek }">
          <span v-if="unset" class="vw-num vw-num--unset" style="transform: translate(-50%, -50%);" aria-hidden="true">–</span>
          <template v-else><span v-for="it in nums" :key="it.n" class="vw-num" :style="it.style" aria-hidden="true">{{ it.v }}</span></template>
          <input v-if="typeable" ref="input" class="vw-input" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" :aria-label="label"
            :value="shown" @focus="onFocus" @input="onInput" @blur="onBlur" @keydown.enter="$event.target.blur()" />
        </div>
        <div class="vw-ruler" :class="{ peek }" aria-hidden="true">
          <i v-for="t in ticks" :key="t.n" :class="{ major: t.major }" :style="{ transform: 'translateX(' + t.x + 'px)' }"></i>
          <b class="vw-mark"></b>
        </div>
      </div>
      <div v-if="tune" class="vw-tune">
        <span>Hassasiyet</span>
        <button type="button" @click="setTune('px', -2)">−</button><b>{{ pxv }}px</b><button type="button" @click="setTune('px', 2)">+</button>
        <span>Savurma</span>
        <button type="button" @click="setTune('coast', -1)">−</button><b>{{ coastv }}</b><button type="button" @click="setTune('coast', 1)">+</button>
      </div>
    </div>
  `
};

// ── SetEditor ────────────────────────────────────────────────────────────────
// Corrects a set that is already logged, on the same three wheels it was entered
// with. Sits over the whole page, wherever it was opened from.
export const SetEditor = {
  props: { title: String, set: { type: Object, required: true } },
  emits: ['save', 'cancel'],
  components: { ValueWheel },
  directives: { footerSpace: vFooterSpace },
  setup(props, { emit }) {
    const weight = ref(props.set.weight);
    const reps = ref(props.set.reps || 8);   // a set logged with 0 reps before the limit
    // A set logged without a rating stays without one unless the wheel is touched
    const rated = ref(props.set.rpe > 0);
    const rpe = ref(rated.value ? props.set.rpe : 7);
    const save = () => emit('save', { weight: weight.value, reps: reps.value,
      rpe: !rated.value ? null : rpe.value });
    return { weight, reps, rpe, rated, rpeOn, save };
  },
  template: `
    <Teleport to="body">
      <div class="entry entry--edit" role="dialog" aria-modal="true" :aria-label="title">
        <p class="label entry-title">{{ title }}</p>
        <div class="entry-body">
          <ValueWheel v-model="reps" label="Reps" :step="1" :min="1" :max="100" :major="5" :px="40" tune="reps" />
          <ValueWheel v-model="weight" :label="weight ? 'Weight · kg' : 'Bodyweight'" :step="1.25" :grain="0.05" :max="500" :major="5" :coast="16" tune="weight" />
          <ValueWheel v-if="rpeOn" :unset="!rated" @touch="rated = true" v-model="rpe" label="RPE" :step="0.5" :grain="0.5" :min="1" :max="10" :major="1" :px="34" tune="rpe" />
        </div>
        <div class="footer-bar-spacer" v-footer-space></div>
        <div class="footer-bar">
          <div class="flex gap-2">
            <button class="btn btn-outline" style="flex:1;" @click="$emit('cancel')">Cancel</button>
            <button class="btn btn-accent" style="flex:2;" @click="save">Save changes</button>
          </div>
        </div>
      </div>
    </Teleport>
  `
};
