// social-ui.js — pieces shared by the Music, Events and Leaderboard views.

import { social, canUse, ready, refreshMe, signIn, saveDisplayName, LIMITS } from './social.js';

const { ref, shallowRef, nextTick, onUnmounted } = Vue;

// What every shared view needs. Starts the backend check; `onError` turns an
// error into the line to show (none when the status note already says it).
export function useSocial() {
  ready();
  const onError = err => (err?.signedOut || err?.offline) ? '' : (err?.message || 'Something went wrong.');
  // You may delete what you posted; the admin may delete anything
  const canDelete = ownerId => ownerId === social.userId || social.admin;
  return { social, canUse, signIn, onError, canDelete };
}

// Shown at the top of every shared view: what is wrong and what to do about it.
// `what` finishes "Connect to the internet to …".
export const StatusNote = {
  props: { what: String },
  emits: ['retry'],
  setup(_, { emit }) {
    const trying = ref(false);
    async function retry() {
      trying.value = true;
      try { await refreshMe(); emit('retry'); }
      finally { trying.value = false; }
    }
    // The phone can be online while our server is not answering
    const online = () => navigator.onLine;
    return { social, signIn, trying, retry, online };
  },
  template: `
    <div v-if="social.status === 'local'" class="card mb-4">
      <p class="card-title">{{ online() ? "Can't reach Gymus" : 'No internet connection' }}</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">
        {{ online() ? 'Try again in a moment to ' + what + '.' : 'Connect to the internet to ' + what + '.' }}
      </p>
      <button class="btn btn-accent" :disabled="trying" @click="retry">{{ trying ? 'Trying…' : 'Try again' }}</button>
    </div>
    <p v-else-if="social.status === 'offline'" class="local-note">
      {{ online() ? "Can't reach Gymus." : 'No internet connection.' }} This is what you saw last.
      <button class="text-link text-sm" :disabled="trying" @click="retry">{{ trying ? 'Trying…' : 'Try again' }}</button>
    </p>
    <div v-else-if="social.status === 'signed-out'" class="card mb-4">
      <p class="card-title">Sign in</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">
        Sign in with your e-mail to see what friends shared. Only invited people can get in.
      </p>
      <button class="btn btn-accent" @click="signIn()">Sign in</button>
    </div>`,
};

// Others see a name next to what you share. It is asked for at the moment it
// is first needed, and what was tapped carries on once it is saved.
export function useNameGate() {
  const pending = shallowRef(null);
  const withName = fn => { if (social.displayName) fn(); else pending.value = fn; };
  function nameSaved() {
    const fn = pending.value;
    pending.value = null;
    fn?.();
  }
  const nameCancelled = () => { pending.value = null; };
  return { pending, withName, nameSaved, nameCancelled };
}

export const NameGate = {
  emits: ['saved', 'cancel'],
  setup(_, { emit }) {
    const name = ref('');
    const busy = ref(false);
    const error = ref('');
    const input = ref(null);
    nextTick(() => input.value?.focus());

    // Centred in what is actually visible: the keyboard covers part of the page
    // without resizing it
    const area = ref({});
    const view = window.visualViewport;
    function fit() {
      if (view) area.value = { top: view.offsetTop + 'px', height: view.height + 'px' };
    }
    fit();
    view?.addEventListener('resize', fit);
    view?.addEventListener('scroll', fit);
    onUnmounted(() => {
      view?.removeEventListener('resize', fit);
      view?.removeEventListener('scroll', fit);
    });

    async function save() {
      if (busy.value || !name.value.trim()) return;
      busy.value = true;
      error.value = '';
      try {
        await saveDisplayName(name.value.trim());
        emit('saved');
      } catch (err) {
        // Offline or signed out: it is saved on this phone, so carry on
        if (err?.offline || err?.signedOut) emit('saved');
        else error.value = err?.message || 'Could not save your name.';
      } finally {
        busy.value = false;
      }
    }
    return { name, busy, error, input, area, save, LIMITS };
  },
  template: `
    <Teleport to="body">
      <div class="name-gate" :style="area" @click.self="$emit('cancel')" @keydown.esc="$emit('cancel')">
        <form class="card name-gate-card" role="dialog" aria-modal="true" aria-label="Your name" @submit.prevent="save">
          <p class="card-title">What's your name?</p>
          <p class="text-sm text-secondary mb-3" style="line-height:1.45;">Others see it next to what you share.</p>
          <input ref="input" class="input mb-3" type="text" autocomplete="nickname" :maxlength="LIMITS.displayName"
            aria-label="Your name" v-model="name" :disabled="busy">
          <p v-if="error" class="text-sm text-danger mb-3">{{ error }}</p>
          <div class="flex gap-2">
            <button type="button" class="btn btn-ghost" @click="$emit('cancel')">Cancel</button>
            <button type="submit" class="btn btn-accent" :disabled="busy || !name.trim()">Continue</button>
          </div>
        </form>
      </div>
    </Teleport>`,
};

export function shortDate(iso, withWeekday = false) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
