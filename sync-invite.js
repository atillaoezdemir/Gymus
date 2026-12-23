// sync-invite.js — the way into sync from the first screens, so nobody has to
// find it in Settings. Shown only on the server copy while sync is off:
// - 'link': under the set-up screens, for someone who already has an account
//   with workouts on it;
// - 'card': once there is a programme, until it is answered.

import { social, ready } from './social.js';
import { sync } from './sync.js';

const { ref, computed, inject } = Vue;

const DISMISSED_KEY = 'gymus-sync-invite-dismissed';

export const SyncInvite = {
  props: { variant: { type: String, default: 'link' } },
  setup(props) {
    ready();
    const openSync = inject('openSync');
    const dismissed = ref(localStorage.getItem(DISMISSED_KEY) === '1');
    function dismiss() {
      dismissed.value = true;
      localStorage.setItem(DISMISSED_KEY, '1');
    }
    const show = computed(() => !sync.on && (social.status === 'server' || social.status === 'signed-out')
      && !(props.variant === 'card' && dismissed.value));
    const signedOut = computed(() => social.status === 'signed-out');
    return { show, signedOut, openSync, dismiss };
  },
  template: `
    <template v-if="show">
      <div v-if="variant === 'card'" class="card sync-invite">
        <p class="sync-invite-title">Keep your workouts on your account</p>
        <p class="text-sm text-secondary">So they survive a lost or new phone.</p>
        <div class="sync-invite-actions">
          <button class="text-link text-link--quiet" @click="dismiss">Not now</button>
          <button class="text-link" @click="openSync">{{ signedOut ? 'Sign in and sync' : 'Set up sync' }}</button>
        </div>
      </div>
      <div v-else class="link-row">
        <button class="text-link" @click="openSync">{{ signedOut ? 'Already use Gymus? Sign in' : 'Get your workouts from your account' }}</button>
      </div>
    </template>
  `,
};
