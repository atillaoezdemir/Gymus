// settings.js — Settings view (menu: "Settings").
//
// Appearance (theme + accent, per device) and the name shown on Music, Events
// and the Leaderboard (kept on the server when there is one, so every device
// of yours shows it).

import { ACCENTS, readAppearance, setAppearance, initials, avatarStyle } from './appearance.js';
import { social, ready, saveDisplayName, LIMITS } from './social.js';
import { REST_CHOICES, readRestReminder, saveRestReminder, primeSound, playRestSound } from './sound.js';

const { ref, watch, onUnmounted } = Vue;

export const SettingsView = {
  setup() {
    const appearance = ref(readAppearance());
    const setTheme = theme => { appearance.value = setAppearance({ theme }); };
    const setAccent = accent => { appearance.value = setAppearance({ accent }); };

    // Rest reminder: off or a length; "Play sound" tries it without a workout
    const rest = ref(readRestReminder());
    const restLabel = secs => secs ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : 'Off';
    function setRest(secs) { rest.value = saveRestReminder(secs); if (secs) primeSound(); }
    const soundFailed = ref(false);
    function trySound() { primeSound(); soundFailed.value = !playRestSound(); }

    // The name saves itself: shortly after typing stops, on Enter and when
    // leaving the field or the screen. No button to forget.
    ready();
    const name = ref(social.displayName);
    const nameState = ref('');      // '' | 'saving' | 'saved' | error text
    let editing = false, timer = 0;
    // The server may know the name before this screen does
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
    onUnmounted(saveName);

    return {
      appearance, accents: ACCENTS, setTheme, setAccent,
      rest, restChoices: REST_CHOICES, restLabel, setRest, trySound, soundFailed,
      name, nameState, onNameInput, onNameBlur, saveName, initials, avatarStyle, LIMITS,
    };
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
        <p class="card-title">Rest reminder</p>
        <p class="text-sm text-secondary mb-3" style="line-height:1.45;">
          Two soft notes when the break between sets reaches this length. Sound only, while Gymus is open;
          it follows the phone's volume and stays quiet in silent mode.
        </p>
        <div class="seg seg--sm" role="group" aria-label="Rest length">
          <button v-for="secs in restChoices" :key="secs" :class="['seg-btn', rest === secs && 'active']" @click="setRest(secs)">
            {{ restLabel(secs) }}
          </button>
        </div>
        <button class="btn btn-outline btn-sm" @click="trySound">Play sound</button>
        <p v-if="soundFailed" class="text-xs text-danger mt-2">This browser could not play the sound.</p>
      </div>

      <div class="card mb-4">
        <p class="card-title">Your name</p>
        <p class="text-sm text-secondary mb-3" style="line-height:1.45;">Shown next to your songs, events and leaderboard entry.</p>
        <div class="flex items-center gap-3">
          <span v-if="name.trim()" class="avatar" :style="avatarStyle(name)">{{ initials(name) }}</span>
          <input class="input" type="text" autocomplete="nickname" :maxlength="LIMITS.displayName"
            placeholder="Your name" v-model="name" @input="onNameInput" @blur="onNameBlur"
            @keyup.enter="$event.target.blur()">
        </div>
        <p v-if="nameState" class="text-xs mt-2" :class="nameState === 'saved' || nameState === 'saving' ? 'text-muted' : 'text-danger'">
          {{ nameState === 'saving' ? 'Saving…' : nameState === 'saved' ? 'Saved' : nameState }}
        </p>
      </div>
    </div>
  `,
};
