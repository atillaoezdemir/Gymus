// sync-view.js — Settings → Sync: the consent and the status.

import { social, refreshMe, signIn, openPasskeySetup } from './social.js';
import { sync, turnOnSync, turnOffSync, syncNow, programmeConflict, deleteServerData } from './sync.js';

const { ref, computed, watch } = Vue;

export const SyncView = {
  setup() {
    // Ask afresh: whether the account already syncs decides what is shown
    const checked = ref(false);
    refreshMe().finally(() => { checked.value = true; });
    const busy = ref(false);
    const error = ref('');

    async function run(task) {
      busy.value = true;
      error.value = '';
      try { await task(); } catch (err) { error.value = err?.message || 'That did not work.'; }
      busy.value = false;
    }
    // Joining an account that syncs, with a programme already here: compare first
    const conflict = ref(undefined);   // undefined: not looked yet
    const keep = ref('');
    async function compare() {
      error.value = '';
      try { conflict.value = await programmeConflict(); }
      catch (err) { error.value = err?.message || 'Could not reach your account.'; }
    }
    watch(() => checked.value && social.status === 'server' && social.syncOn && !sync.on,
      joining => { if (joining) { conflict.value = undefined; keep.value = ''; compare(); } }, { immediate: true });
    const turnOn = () => run(async () => { await turnOnSync(keep.value || undefined); });

    const status = computed(() => {
      if (sync.state === 'syncing') return 'Syncing…';
      if (sync.state === 'offline') return "You're offline. Changes are sent when you're back.";
      if (sync.state === 'signed-out') return 'Sign in again to keep syncing.';
      if (sync.state === 'other-account') return "This phone's workouts belong to another account, so nothing is synced.";
      if (sync.state === 'error') return sync.error;
      return sync.lastAt ? 'Last synced ' + new Date(sync.lastAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'Not synced yet.';
    });
    const signedOut = computed(() => social.status === 'signed-out' || sync.state === 'signed-out');

    return { social, sync, signIn, checked, conflict, keep, compare, busy, error, turnOn, turnOffSync, syncNow, status, signedOut };
  },
  template: `
    <div>
      <p v-if="social.status === 'local'" class="pref-foot">Sync isn't available on this copy of Gymus.</p>

      <template v-else-if="signedOut">
        <p class="pref-foot mb-4">Sign in with your invited e-mail address to use sync.</p>
        <button class="btn btn-primary btn-sm" @click="signIn()">Sign in</button>
      </template>

      <!-- Still asking the server who this is -->
      <template v-else-if="!checked"></template>

      <!-- Agreed before, on another device: nothing to read again -->
      <template v-else-if="!sync.on && social.syncOn">
        <template v-if="conflict">
          <p class="pref-foot mb-4">Your account and this phone have different programmes. Which one do you want to keep? Workouts from both are kept either way.</p>
          <div class="pref-list mb-2" role="radiogroup" aria-label="Programme to keep">
            <button v-for="id in ['account', 'phone']" :key="id" class="pref-row sync-choice" role="radio" :aria-checked="keep === id" @click="keep = id">
              <span class="pref-name">
                {{ id === 'account' ? 'On your account' : 'On this phone' }}
                <span class="sync-choice-sessions">{{ conflict[id].sessions.join(' · ') }}</span>
              </span>
              <span :class="['sync-radio', keep === id && 'on']" aria-hidden="true"></span>
            </button>
          </div>
          <p v-if="keep" class="pref-foot mb-4">{{ keep === 'account' ? 'The programme on this phone is removed.' : 'The programme on your account, and on your other devices, is replaced.' }}</p>
        </template>
        <p v-else class="pref-foot mb-4">Your account already syncs. Turn it on for this phone too.</p>
        <p class="pref-foot mb-4">We recommend saving a backup first, in Backup &amp; restore.</p>
        <button v-if="conflict === undefined && error" class="btn btn-primary" @click="compare">Try again</button>
        <button v-else class="btn btn-primary" :disabled="busy || conflict === undefined || (!!conflict && !keep)" @click="turnOn">Turn on sync</button>
      </template>

      <template v-else-if="!sync.on">
        <div class="card sync-terms">
          <p><strong>What is saved:</strong> your programme, body measurements (with height and sex) and logged workouts, including check-in answers (sleep, recovery, pain, stress, motivation) and notes.</p>
          <p><strong>Where:</strong> on a Cloudflare server, tied to your e-mail address.</p>
          <p><strong>Who sees it:</strong> other members can't, apart from what you choose to share on the leaderboard. The person who runs this Gymus can technically read the database.</p>
          <p><strong>Your choice:</strong> Gymus works without sync. You can turn it off here, and delete the server copy under Settings → Data.</p>
        </div>
        <p class="pref-foot mb-4">We recommend saving a backup first, in Backup &amp; restore.</p>
        <button class="btn btn-primary" :disabled="busy" @click="turnOn">I agree, turn on sync</button>
      </template>

      <template v-else>
        <p class="pref-foot mb-4">{{ status }}</p>
        <div class="pref-list">
          <button class="pref-row" :disabled="sync.state === 'syncing'" @click="syncNow"><span class="pref-name">Sync now</span></button>
          <button class="pref-row" @click="turnOffSync"><span class="pref-name">Turn off on this phone</span></button>
        </div>
      </template>

      <p v-if="error" class="pref-foot text-danger">{{ error }}</p>
    </div>
  `,
};

// Settings → Data → Delete server data. Its own page is the confirmation.
export const DeleteDataView = {
  setup() {
    const busy = ref(false);
    const error = ref('');
    const done = ref(false);
    async function remove() {
      busy.value = true;
      error.value = '';
      try { await deleteServerData(); done.value = true; }
      catch (err) { error.value = err?.message || 'That did not work.'; }
      busy.value = false;
    }
    const signedOut = computed(() => social.status === 'signed-out');
    return { signedOut, signIn, busy, error, done, remove };
  },
  template: `
    <div>
      <p v-if="done" class="pref-foot">The server copy is deleted. Everything on this phone is still here.</p>
      <template v-else-if="signedOut">
        <p class="pref-foot mb-4">Sign in to delete your data from the server.</p>
        <button class="btn btn-primary btn-sm" @click="signIn()">Sign in</button>
      </template>
      <template v-else>
        <p class="pref-foot mb-4">Removes your synced workouts and measurements, name, songs, events and leaderboard entry from the server, for every device. What is on this phone stays. We recommend saving a backup first, in Backup &amp; restore.</p>
        <button class="btn btn-danger" :disabled="busy" @click="remove">{{ busy ? 'Deleting…' : 'Delete server data' }}</button>
      </template>
      <p v-if="error" class="pref-foot text-danger">{{ error }}</p>
    </div>
  `,
};

// Settings → Profile → Passkey: the way to the sign-in page, and what to tap there
export const PasskeyView = {
  setup() {
    const opening = ref(false);
    function setUp() {
      opening.value = true;
      openPasskeySetup();
    }
    return { opening, setUp };
  },
  template: `
    <div>
      <p class="pref-foot mb-4">Sign in with Face ID or a fingerprint instead of waiting for an e-mailed code.</p>
      <div class="card sync-terms">
        <p>The sign-in page opens. There:</p>
        <ol class="passkey-steps">
          <li>Tap <strong>Sign in with a passkey</strong>.</li>
          <li>Tap <strong>Don't have a passkey? Set one up</strong>.</li>
          <li>Confirm with an e-mailed code, one last time.</li>
        </ol>
      </div>
      <button class="btn btn-primary" :disabled="opening" @click="setUp">{{ opening ? 'Opening the sign-in page…' : 'Set up a passkey' }}</button>
    </div>
  `,
};
