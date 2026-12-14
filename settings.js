// settings.js — Settings view (menu: "Settings").
//
// Appearance (theme + accent) and the name shown on Music, Events and the
// Leaderboard. Both are per device.

import { ACCENTS, readAppearance, setAppearance, initials, avatarStyle } from './appearance.js';
import { readDisplayName, saveDisplayName, LIMITS } from './social.js';

const { ref, computed } = Vue;

export const SettingsView = {
  setup() {
    const appearance = ref(readAppearance());
    const setTheme = theme => { appearance.value = setAppearance({ theme }); };
    const setAccent = accent => { appearance.value = setAppearance({ accent }); };

    const saved = ref(readDisplayName());
    const name = ref(saved.value);
    const nameChanged = computed(() => name.value.trim() !== saved.value);
    function saveName() { saved.value = name.value = saveDisplayName(name.value); }

    return { appearance, accents: ACCENTS, setTheme, setAccent, name, saved, nameChanged, saveName, initials, avatarStyle, LIMITS };
  },
  template: `
    <div class="main-content">
      <p class="section-title">Settings</p>

      <div class="card mb-4">
        <p class="card-title">Appearance</p>
        <div class="seg" role="group" aria-label="Theme">
          <button v-for="t in ['system', 'light', 'dark']" :key="t" :class="['seg-btn', appearance.theme === t && 'active']" @click="setTheme(t)">
            {{ t[0].toUpperCase() + t.slice(1) }}
          </button>
        </div>
        <div class="accent-row" role="group" aria-label="Accent colour">
          <button v-for="a in accents" :key="a.id" :class="['accent-dot', appearance.accent === a.id && 'active']"
            :style="{ background: a.swatch }" :aria-label="a.label" :title="a.label" @click="setAccent(a.id)"></button>
        </div>
      </div>

      <div class="card mb-4">
        <p class="card-title">Your name</p>
        <p class="text-sm text-secondary mb-3" style="line-height:1.45;">Shown next to your songs, events and leaderboard entry.</p>
        <div class="flex items-center gap-3">
          <span v-if="name.trim()" class="avatar" :style="avatarStyle(name)">{{ initials(name) }}</span>
          <input class="input" type="text" autocomplete="nickname" :maxlength="LIMITS.displayName"
            placeholder="Your name" v-model="name" @keyup.enter="saveName">
        </div>
        <button v-if="nameChanged && name.trim()" class="btn btn-accent mt-3" @click="saveName">Save name</button>
      </div>
    </div>
  `,
};
