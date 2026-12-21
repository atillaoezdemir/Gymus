// settings.js — Settings view (menu: "Settings").
//
// Built to hold many settings: grouped rows, each showing its current value,
// and each opening its own page with the controls and a short explanation.
// The main list stays one line per setting however much detail a setting
// needs. New settings: add a row to GROUPS and a page in the template.
//
// Appearance (theme, accent) and the rest reminder are per device; your name
// is kept on the server when there is one, so every device of yours shows it.

import { ACCENTS, readAppearance, setAppearance, initials, avatarStyle } from './appearance.js';
import { social, ready, saveDisplayName, LIMITS } from './social.js';
import { REST_CHOICES, readRestReminder, saveRestReminder, primeSound, playRestSound } from './sound.js';

const { ref, computed, watch, onUnmounted } = Vue;

const THEMES = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const GROUPS = [
  { title: 'Appearance', rows: ['theme', 'accent'] },
  { title: 'Workout', rows: ['rest'] },
  { title: 'Profile', rows: ['name'] },
];

const TITLES = { theme: 'Theme', accent: 'Accent colour', rest: 'Rest reminder', name: 'Your name' };

const restLabel = secs => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export const SettingsView = {
  setup() {
    const page = ref('');          // '' = the list, else a row id
    const open = id => { page.value = id; window.scrollTo(0, 0); };
    const back = () => { page.value = ''; };

    // Appearance
    const appearance = ref(readAppearance());
    const setTheme = theme => { appearance.value = setAppearance({ theme }); };
    const setAccent = accent => { appearance.value = setAppearance({ accent }); };
    const accent = computed(() => ACCENTS.find(a => a.id === appearance.value.accent) || ACCENTS[0]);

    // Rest reminder: a switch, and the lengths only while it is on
    const rest = ref(readRestReminder());
    let lastRest = rest.value || 90;
    const restChoices = REST_CHOICES.filter(Boolean);
    function setRest(secs) {
      rest.value = saveRestReminder(secs);
      if (secs) { lastRest = secs; primeSound(); }
    }
    const toggleRest = () => setRest(rest.value ? 0 : lastRest);
    const soundFailed = ref(false);
    function trySound() { primeSound(); soundFailed.value = !playRestSound(); }

    // Name: saves itself shortly after typing stops, on Enter and when leaving
    // the field or the page
    ready();
    const name = ref(social.displayName);
    const nameState = ref('');      // '' | 'saving' | 'saved' | error text
    let editing = false, timer = 0;
    watch(() => social.displayName, v => { if (!editing) name.value = v; });

    async function saveName() {
      clearTimeout(timer);
      const clean = name.value.trim();
      if (!clean || clean === social.displayName) return;
      nameState.value = 'saving';
      try {
        await saveDisplayName(clean);
        nameState.value = 'saved';
      } catch (err) {
        nameState.value = err?.offline
          ? 'Saved on this phone. It reaches the server next time you are online.'
          : err?.signedOut ? 'Saved on this phone. Sign in to keep it on every device.'
          : (err?.message || 'Could not save your name.');
      }
    }
    function onNameInput() {
      editing = true;
      nameState.value = '';
      clearTimeout(timer);
      timer = setTimeout(saveName, 800);
    }
    function onNameBlur() { editing = false; saveName(); }
    watch(page, (now, before) => { if (before === 'name') saveName(); });
    onUnmounted(saveName);

    // What each row shows on the right
    const value = id => ({
      theme: THEMES.find(t => t.id === appearance.value.theme)?.label,
      accent: accent.value.label,
      rest: rest.value ? restLabel(rest.value) : 'Off',
      name: social.displayName || 'Not set',
    }[id]);

    return {
      page, open, back, GROUPS, TITLES, value,
      THEMES, accents: ACCENTS, appearance, accent, setTheme, setAccent,
      rest, restChoices, restLabel, setRest, toggleRest, trySound, soundFailed,
      name, nameState, onNameInput, onNameBlur, initials, avatarStyle, LIMITS,
    };
  },
  template: `
    <div class="main-content">
      <!-- ── The list ── -->
      <template v-if="!page">
        <p class="section-title">Settings</p>
        <section v-for="g in GROUPS" :key="g.title" class="pref-group">
          <p class="label pref-head">{{ g.title }}</p>
          <div class="pref-list">
            <button v-for="id in g.rows" :key="id" class="pref-row" @click="open(id)">
              <span class="pref-name">{{ TITLES[id] }}</span>
              <span class="pref-value">
                <i v-if="id === 'accent'" class="pref-dot" :style="{ background: accent.swatch }"></i>{{ value(id) }}
              </span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
          </div>
        </section>
      </template>

      <!-- ── One setting ── -->
      <template v-else>
        <button class="pref-back" @click="back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          Settings
        </button>
        <p class="section-title">{{ TITLES[page] }}</p>

        <template v-if="page === 'theme'">
          <div class="pref-list">
            <button v-for="t in THEMES" :key="t.id" class="pref-row" :aria-pressed="appearance.theme === t.id" @click="setTheme(t.id)">
              <span class="pref-name">{{ t.label }}</span>
              <svg v-if="appearance.theme === t.id" class="pref-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
            </button>
          </div>
          <p class="pref-foot">System follows your phone's light or dark mode.</p>
        </template>

        <template v-else-if="page === 'accent'">
          <div class="pref-list">
            <button v-for="a in accents" :key="a.id" class="pref-row" :aria-pressed="appearance.accent === a.id" @click="setAccent(a.id)">
              <i class="pref-dot pref-dot--lg" :style="{ background: a.swatch }"></i>
              <span class="pref-name">{{ a.label }}</span>
              <svg v-if="appearance.accent === a.id" class="pref-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
            </button>
          </div>
        </template>

        <template v-else-if="page === 'rest'">
          <div class="pref-list">
            <button class="pref-row" role="switch" :aria-checked="!!rest" @click="toggleRest">
              <span class="pref-name">Play a sound</span>
              <span :class="['switch', rest && 'on']" aria-hidden="true"></span>
            </button>
          </div>
          <template v-if="rest">
            <p class="label pref-head">After</p>
            <div class="seg seg--sm" role="group" aria-label="Rest length">
              <button v-for="secs in restChoices" :key="secs" :class="['seg-btn', rest === secs && 'active']" @click="setRest(secs)">{{ restLabel(secs) }}</button>
            </div>
          </template>
          <p class="pref-foot">Two soft notes once the break between sets reaches this length. Only while Gymus is open; silent mode mutes it.</p>
          <button class="btn btn-outline btn-sm mt-3" @click="trySound">Play sound</button>
          <p v-if="soundFailed" class="pref-foot text-danger">This browser could not play the sound.</p>
        </template>

        <template v-else-if="page === 'name'">
          <div class="pref-list pref-list--pad">
            <span v-if="name.trim()" class="avatar" :style="avatarStyle(name)">{{ initials(name) }}</span>
            <input class="input" type="text" autocomplete="nickname" :maxlength="LIMITS.displayName"
              placeholder="Your name" v-model="name" @input="onNameInput" @blur="onNameBlur"
              @keyup.enter="$event.target.blur()">
          </div>
          <p class="pref-foot" :class="nameState && nameState !== 'saved' && nameState !== 'saving' && 'text-danger'">
            {{ nameState === 'saving' ? 'Saving…' : nameState === 'saved' ? 'Saved.' : nameState || 'Shown on your songs, events and leaderboard entry.' }}
          </p>
        </template>
      </template>
    </div>
  `,
};
