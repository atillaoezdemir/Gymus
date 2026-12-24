// settings.js — Settings view (menu: "Settings").
//
// Built to hold many settings: one line per setting, in groups. A choice that
// explains itself is made right in its row (theme, accent colour, name); a
// setting that needs a word of explanation or more controls opens a page of
// its own from a row that shows its current value (rest reminder).
//
// Appearance (theme, accent) and the rest reminder are per device; your name
// is kept on the server when there is one, so every device of yours shows it.

import { ACCENTS, readAppearance, setAppearance } from './appearance.js';
import { social, refreshMe, saveDisplayName, leaveLeaderboard, LIMITS } from './social.js';
import { publishProfile, stopSharing } from './share.js';
import { PAGES, shownPages, setPageShown } from './pages.js';
import { ImportExportView } from './setup.js';
import { SyncView, DeleteDataView, PasskeyView } from './sync-view.js';
import { sync } from './sync.js';
import { InviteView } from './invite-view.js';
import { REST_CHOICES, readRestReminder, saveRestReminder, primeSound, playRestSound } from './sound.js';

import { rpeOn, setRpeOn } from './effort.js';
import { checkins, setCheckins } from './checkins.js';

const { ref, computed, watch, onUnmounted } = Vue;

const THEMES = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

// Settings that open a page of their own
const TITLES = { rest: 'Rest reminder', sync: 'Sync', backup: 'Backup & restore', wipe: 'Delete server data', passkey: 'Passkey', invite: 'Invite a friend' };

const restLabel = secs => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export const SettingsView = {
  props: { activeTemplateId: { type: Number, default: null }, startPage: { type: String, default: '' } },
  components: { ImportExportView, SyncView, DeleteDataView, PasskeyView, InviteView },
  setup(props) {
    const page = ref(props.startPage);   // '' = the list, else a row id
    // Remembered across the sign-in page (social.js)
    watch(page, p => { document.documentElement.dataset.page = p; }, { immediate: true });
    onUnmounted(() => { delete document.documentElement.dataset.page; });
    const open = id => { page.value = id; window.scrollTo(0, 0); };
    const back = () => { page.value = ''; };

    // Appearance
    const appearance = ref(readAppearance());
    const setTheme = theme => { appearance.value = setAppearance({ theme }); };
    const setAccent = accent => { appearance.value = setAppearance({ accent }); };
    const accent = computed(() => ACCENTS.find(a => a.id === appearance.value.accent) || ACCENTS[0]);

    const rpeInfo = ref(false);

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
    refreshMe();   // the name, and for an admin the requests waiting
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
    onUnmounted(saveName);

    const nameNote = computed(() => nameState.value === 'saving' ? 'Saving…'
      : nameState.value === 'saved' ? 'Saved.'
      : nameState.value || 'Shown on your songs, events and leaderboard entry.');
    const nameFailed = computed(() => !!nameState.value && !['saving', 'saved'].includes(nameState.value));

    // What you take part in: sharing a profile, and the leaderboard itself
    const busy = ref(false);
    const boardError = ref('');
    const confirmingLeave = ref(false);
    async function change(fn) {
      busy.value = true;
      boardError.value = '';
      try { await fn(); }
      catch (err) { boardError.value = err?.offline ? 'No internet connection. Try again later.' : (err?.message || 'Something went wrong.'); }
      finally { busy.value = false; }
    }
    const toggleSharing = () => change(() => social.sharing ? stopSharing() : publishProfile({ force: true }));
    function leave() {
      if (!confirmingLeave.value) { confirmingLeave.value = true; return; }
      confirmingLeave.value = false;
      change(leaveLeaderboard);
    }

    return {
      PAGES, shownPages, setPageShown, busy, boardError, confirmingLeave, toggleSharing, leave,
      page, open, back, TITLES, sync, social,
      THEMES, accents: ACCENTS, appearance, accent, setTheme, setAccent,
      rpeOn, setRpeOn, rpeInfo, checkins, setCheckins,
      rest, restChoices, restLabel, setRest, toggleRest, trySound, soundFailed,
      name, nameNote, nameFailed, onNameInput, onNameBlur, LIMITS,
    };
  },
  template: `
    <div class="main-content">
      <!-- ── The list ── -->
      <template v-if="!page">
        <p class="section-title">Settings</p>

        <section class="pref-group">
          <p class="label pref-head">Appearance</p>
          <div class="pref-list">
            <div class="pref-row pref-row--static">
              <span class="pref-name">Theme</span>
              <div class="seg seg--sm pref-seg" v-seg role="group" aria-label="Theme">
                <button v-for="t in THEMES" :key="t.id" :class="['seg-btn', appearance.theme === t.id && 'active']" @click="setTheme(t.id)">{{ t.label }}</button>
              </div>
            </div>
            <div class="pref-row pref-row--static">
              <span class="pref-name">Accent colour</span>
              <div class="pref-swatches" role="group" aria-label="Accent colour">
                <button v-for="a in accents" :key="a.id" :class="['pref-swatch', appearance.accent === a.id && 'active']"
                  :style="{ background: a.swatch }" :aria-label="a.label" :aria-pressed="appearance.accent === a.id" @click="setAccent(a.id)"></button>
              </div>
            </div>
          </div>
        </section>

        <section class="pref-group">
          <p class="label pref-head">Workout</p>
          <div class="pref-list">
            <div class="pref-row pref-row--static">
              <span class="pref-name body-name">Effort rating (RPE)
                <button type="button" class="body-info" :aria-expanded="rpeInfo" aria-label="What is RPE?" @click="rpeInfo = !rpeInfo">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r="0.6" fill="currentColor"/></svg>
                </button>
              </span>
              <button type="button" class="pref-switch" role="switch" :aria-checked="rpeOn" aria-label="Effort rating (RPE)" @click="setRpeOn(!rpeOn)">
                <span :class="['switch', rpeOn && 'on']" aria-hidden="true"></span>
              </button>
            </div>
            <p v-if="rpeInfo" class="body-how">How hard a set felt, from 1 to 10. 10: not one more rep. 8: about 2 more. 6: about 4 more. Turn it off to log only weight and reps; earlier ratings are kept.</p>
            <div class="pref-row pref-row--static">
              <span class="pref-name">Questions before a session</span>
              <button type="button" class="pref-switch" role="switch" :aria-checked="checkins.before" aria-label="Questions before a session" @click="setCheckins('before', !checkins.before)">
                <span :class="['switch', checkins.before && 'on']" aria-hidden="true"></span>
              </button>
            </div>
            <div class="pref-row pref-row--static">
              <span class="pref-name">Questions after a session</span>
              <button type="button" class="pref-switch" role="switch" :aria-checked="checkins.after" aria-label="Questions after a session" @click="setCheckins('after', !checkins.after)">
                <span :class="['switch', checkins.after && 'on']" aria-hidden="true"></span>
              </button>
            </div>
            <button class="pref-row" @click="open('rest')">
              <span class="pref-name">Rest reminder</span>
              <span class="pref-value">{{ rest ? restLabel(rest) : 'Off' }}</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
          </div>
          <p class="pref-foot">Questions turned off are not asked and their figures are hidden in Progress. Earlier answers are kept.</p>
        </section>

        <section class="pref-group">
          <p class="label pref-head">Profile</p>
          <div class="pref-list">
            <label class="pref-row pref-row--static">
              <span class="pref-name">Your name</span>
              <input class="pref-input" type="text" autocomplete="nickname" :maxlength="LIMITS.displayName"
                placeholder="Not set" v-model="name" @input="onNameInput" @blur="onNameBlur"
                @keyup.enter="$event.target.blur()">
            </label>
            <button v-if="social.status && social.status !== 'local'" class="pref-row" @click="open('passkey')">
              <span class="pref-name">Passkey</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
            <button v-if="social.status && social.status !== 'local'" class="pref-row" @click="open('invite')">
              <span class="pref-name">Invite a friend</span>
              <span v-if="social.admin && social.invitesWaiting" class="pref-value">{{ social.invitesWaiting }} waiting</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
          </div>
          <p :class="['pref-foot', nameFailed && 'text-danger']">{{ nameNote }}</p>
        </section>

        <section class="pref-group">
          <p class="label pref-head">Pages in the menu</p>
          <div class="pref-list">
            <button v-for="p in PAGES" :key="p.id" class="pref-row" role="switch" :aria-checked="shownPages[p.id]" @click="setPageShown(p.id, !shownPages[p.id])">
              <span class="pref-name">{{ p.label }}</span>
              <span :class="['switch', shownPages[p.id] && 'on']" aria-hidden="true"></span>
            </button>
          </div>
        </section>

        <section v-if="social.joined && social.status && social.status !== 'local'" class="pref-group">
          <p class="label pref-head">Leaderboard</p>
          <div class="pref-list">
            <button class="pref-row" role="switch" :aria-checked="social.sharing" :disabled="busy" @click="toggleSharing">
              <span class="pref-name">Share my profile</span>
              <span :class="['switch', social.sharing && 'on']" aria-hidden="true"></span>
            </button>
            <button class="pref-row" :disabled="busy" @click="leave">
              <span :class="['pref-name', confirmingLeave && 'text-danger']">{{ confirmingLeave ? 'Tap again to leave' : 'Leave the leaderboard' }}</span>
            </button>
          </div>
          <p :class="['pref-foot', boardError && 'text-danger']">{{ boardError || 'Your profile shows your programme, sets, estimated maxes and live progress to members.' }}</p>
        </section>

        <section class="pref-group">
          <p class="label pref-head">Data</p>
          <div class="pref-list">
            <button class="pref-row" @click="open('sync')">
              <span class="pref-name">Sync</span>
              <span class="pref-value">{{ sync.on ? 'On' : 'Off' }}</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
            <button class="pref-row" @click="open('backup')">
              <span class="pref-name">Backup &amp; restore</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
            <button v-if="social.status && social.status !== 'local'" class="pref-row" @click="open('wipe')">
              <span class="pref-name">Delete server data</span>
              <svg class="pref-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
            </button>
          </div>
        </section>
      </template>

      <!-- ── One setting ── -->
      <template v-else>
        <button class="pref-back" @click="back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          Settings
        </button>
        <p class="section-title">{{ TITLES[page] }}</p>

        <template v-if="page === 'rest'">
          <div class="pref-list">
            <button class="pref-row" role="switch" :aria-checked="!!rest" @click="toggleRest">
              <span class="pref-name">Play a sound</span>
              <span :class="['switch', rest && 'on']" aria-hidden="true"></span>
            </button>
          </div>
          <template v-if="rest">
            <p class="label pref-head">After</p>
            <div class="seg seg--sm" v-seg role="group" aria-label="Rest length">
              <button v-for="secs in restChoices" :key="secs" :class="['seg-btn', rest === secs && 'active']" @click="setRest(secs)">{{ restLabel(secs) }}</button>
            </div>
          </template>
          <p class="pref-foot">Two soft notes once the break between sets reaches this length. Only while Gymus is open; silent mode mutes it.</p>
          <button class="btn btn-outline btn-sm mt-3" @click="trySound">Play sound</button>
          <p v-if="soundFailed" class="pref-foot text-danger">This browser could not play the sound.</p>
        </template>

        <SyncView v-else-if="page === 'sync'" />

        <DeleteDataView v-else-if="page === 'wipe'" />

        <PasskeyView v-else-if="page === 'passkey'" />

        <InviteView v-else-if="page === 'invite'" />

        <ImportExportView v-else-if="page === 'backup'" :active-template-id="activeTemplateId" />

      </template>
    </div>
  `,
};
