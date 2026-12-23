// sync-view.js — Settings → Sync: the consent, the status and the way out.

import { social, refreshMe, signIn } from './social.js';
import { sync, turnOnSync, turnOffSync, syncNow, deleteServerData, programmeConflict } from './sync.js';
import { saveBackup } from './setup.js';

const { ref, computed, watch } = Vue;

export const SyncView = {
  setup() {
    // Ask afresh: whether the account already syncs decides what is shown
    const checked = ref(false);
    refreshMe().finally(() => { checked.value = true; });
    const busy = ref(false);
    const error = ref('');
    const saved = ref(false);
    const confirmDelete = ref(false);
    const deleted = ref(false);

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
    const turnOn = () => run(async () => { deleted.value = false; await turnOnSync(keep.value || undefined); });
    const backup = () => run(async () => { await saveBackup(); saved.value = true; });
    const remove = () => run(async () => { await deleteServerData(); confirmDelete.value = false; deleted.value = true; });

    const status = computed(() => {
      if (sync.state === 'syncing') return 'Syncing…';
      if (sync.state === 'offline') return "You're offline. Changes are sent when you're back.";
      if (sync.state === 'signed-out') return 'Sign in again to keep syncing.';
      if (sync.state === 'other-account') return "This phone's workouts belong to another account, so nothing is synced.";
      if (sync.state === 'error') return sync.error;
      return sync.lastAt ? 'Last synced ' + new Date(sync.lastAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'Not synced yet.';
    });
    const signedOut = computed(() => social.status === 'signed-out' || sync.state === 'signed-out');

    return { social, sync, signIn, checked, conflict, keep, compare, busy, error, saved, confirmDelete, deleted, turnOn, turnOffSync, syncNow, backup, remove, status, signedOut };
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
        <button class="btn btn-outline btn-sm mb-2" :disabled="busy" @click="backup">{{ saved ? 'Backup saved' : 'Save a backup first' }}</button>
        <button v-if="conflict === undefined && error" class="btn btn-primary" @click="compare">Try again</button>
        <button v-else class="btn btn-primary" :disabled="busy || conflict === undefined || (!!conflict && !keep)" @click="turnOn">Turn on for this phone</button>
      </template>

      <template v-else-if="!sync.on">
        <div class="card sync-terms">
          <p><strong>What is saved:</strong> your programme and logged workouts, including check-in answers (sleep, recovery, pain, stress, motivation) and notes.</p>
          <p><strong>Where:</strong> on a Cloudflare server, tied to your e-mail address.</p>
          <p><strong>Who sees it:</strong> other members can't. The person who runs this Gymus can technically read the database.</p>
          <p><strong>Your choice:</strong> Gymus works without sync. You can turn it off or delete the server copy here at any time.</p>
        </div>
        <button class="btn btn-outline btn-sm mb-2" :disabled="busy" @click="backup">{{ saved ? 'Backup saved' : 'Save a backup first' }}</button>
        <button class="btn btn-primary" :disabled="busy" @click="turnOn">I agree, turn on sync</button>
        <p v-if="deleted" class="pref-foot">The server copy is deleted. Everything on this phone is still here.</p>
      </template>

      <template v-else>
        <p class="pref-foot mb-4">{{ status }}</p>
        <div class="pref-list">
          <button class="pref-row" :disabled="sync.state === 'syncing'" @click="syncNow"><span class="pref-name">Sync now</span></button>
          <button class="pref-row" @click="turnOffSync"><span class="pref-name">Turn off on this phone</span></button>
        </div>
      </template>

      <!-- Offered whether or not this phone syncs: the account may still hold data -->
      <template v-if="social.status !== 'local' && !signedOut">
        <div v-if="confirmDelete" class="card confirm-card mt-3">
          <p style="font-weight:700; margin-bottom:4px;">Delete your server data?</p>
          <p class="text-sm text-secondary" style="line-height:1.45; margin-bottom:14px;">Removes your synced workouts, name, songs, events and leaderboard entry from the server, for every device. What is on this phone stays.</p>
          <div class="flex gap-2">
            <button class="btn btn-sm btn-ghost" :disabled="busy" @click="confirmDelete=false">Cancel</button>
            <button class="btn btn-sm btn-danger" :disabled="busy" @click="remove">Delete</button>
          </div>
        </div>
        <p v-else class="link-row mt-3"><button class="text-link" @click="confirmDelete=true">Delete my data from the server</button></p>
      </template>

      <p v-if="error" class="pref-foot text-danger">{{ error }}</p>
    </div>
  `,
};
