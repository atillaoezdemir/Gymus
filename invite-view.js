// invite-view.js — Settings → Profile → Invite a friend. A member asks; the
// person who runs this Gymus adds the address to the sign-in list by hand.

import { social, api, signIn, refreshMe } from './social.js';
import { LIMITS } from './social-rules.js';

const { ref, computed, onMounted } = Vue;

const STATUS = { waiting: 'Waiting', added: 'Added', declined: 'Declined' };

export const InviteView = {
  setup() {
    const list = ref(null);
    const email = ref('');
    const busy = ref(false);
    const error = ref('');
    const copied = ref('');
    const link = location.origin;

    async function run(task) {
      busy.value = true;
      error.value = '';
      try { await task(); list.value = (await api('/invites')).invites; }
      catch (err) { error.value = err?.message || 'That did not work.'; }
      busy.value = false;
    }
    onMounted(() => run(async () => {}));

    const send = () => run(async () => {
      await api('/invites', { method: 'POST', body: { email: email.value } });
      email.value = '';
    });
    const answer = (invite, status) => run(async () => {
      await api('/invites/' + invite.id, { method: 'PUT', body: { status } });
      await refreshMe();
    });
    const remove = invite => run(() => api('/invites/' + invite.id, { method: 'DELETE' }));
    async function copy(text) {
      try { await navigator.clipboard.writeText(text); copied.value = text; }
      catch { error.value = 'Could not copy. Press and hold the address instead.'; }
    }

    // An admin answers everyone's requests; their own list is in there too
    const waiting = computed(() => (social.admin && list.value?.filter(i => i.status === 'waiting')) || []);
    const mine = computed(() => list.value?.filter(i => i.mine && !(social.admin && i.status === 'waiting')) || []);
    const signedOut = computed(() => social.status === 'signed-out');

    return { signedOut, signIn, list, email, busy, error, copied, link, send, answer, remove, copy, waiting, mine, social, STATUS, LIMITS };
  },
  template: `
    <div>
      <template v-if="signedOut">
        <p class="pref-foot mb-4">Sign in to invite a friend.</p>
        <button class="btn btn-primary btn-sm" @click="signIn()">Sign in</button>
      </template>
      <template v-else>
        <template v-if="waiting.length">
          <p class="label pref-head">Waiting for you</p>
          <div v-for="i in waiting" :key="i.id" class="card sync-terms">
            <p class="invite-mail">{{ i.email }}</p>
            <p class="pref-foot">Asked for by {{ i.by }}</p>
            <div class="flex gap-2 mt-3">
              <button class="btn btn-outline btn-sm" @click="copy(i.email)">{{ copied === i.email ? 'Copied' : 'Copy' }}</button>
              <button class="btn btn-primary btn-sm" :disabled="busy" @click="answer(i, 'added')">Added</button>
              <button class="btn btn-ghost btn-sm" :disabled="busy" @click="answer(i, 'declined')">Decline</button>
            </div>
          </div>
          <p class="pref-foot mb-4">Add the address in Cloudflare first, then tap Added.</p>
        </template>

        <p class="pref-foot mb-4">Ask your friend first, then send their e-mail address. It is added by the person who runs this Gymus.</p>
        <form @submit.prevent="send">
          <input class="input mb-2" type="email" required autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="friend@example.com" aria-label="Friend's e-mail address" :maxlength="LIMITS.email" v-model="email">
          <button class="btn btn-primary" :disabled="busy || !email.trim()">Send request</button>
        </form>
        <p v-if="error" class="pref-foot text-danger mt-3">{{ error }}</p>

        <template v-if="mine.length">
          <p class="label pref-head body-history">Your requests</p>
          <div class="pref-list">
            <div v-for="i in mine" :key="i.id" class="pref-row pref-row--static">
              <span class="pref-name invite-mail">{{ i.email }}</span>
              <span class="pref-value">{{ STATUS[i.status] }}</span>
              <button class="invite-remove" :disabled="busy" :aria-label="'Remove ' + i.email" @click="remove(i)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg></button>
            </div>
          </div>
          <template v-if="mine.some(i => i.status === 'added')">
            <p class="pref-foot">Send your friend the link to Gymus.</p>
            <button class="btn btn-outline btn-sm mt-3" @click="copy(link)">{{ copied === link ? 'Copied' : 'Copy the link' }}</button>
          </template>
        </template>
      </template>
    </div>
  `,
};
