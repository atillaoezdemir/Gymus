// leaderboard.js — Leaderboard view (menu: "Leaderboard").
//
// Opt-in: nothing is published until the user joins. Joined users share only
// their name, this week's training time and number of workouts; the entry is
// refreshed after each workout and whenever this view opens (only when the
// numbers changed). Leaving removes it.

import { getAllLogs } from './db.js';
import { initials, avatarStyle } from './appearance.js';
import { weeklyTrainingStats, weekStartDate, formatMinutes } from './stats.js';
import {
  peekLeaderboard, getLeaderboard, joinLeaderboard, publishLeaderboardRow, leaveLeaderboard,
} from './social.js';
import { useSocial, STATUS_NOTE } from './social-ui.js';

const { ref, computed, onMounted } = Vue;

export const LeaderboardView = {
  emits: ['go-settings'],
  setup() {
    const { social, canUse, signIn, onError } = useSocial();
    const mine = ref({ weekStart: weekStartDate(), minutes: 0, workouts: 0 });
    // The last board this phone saw for this week, shown at once
    const cached = peekLeaderboard(mine.value.weekStart);
    const rows = ref(cached || []);
    const loading = ref(!cached);
    const busy = ref(false);
    const error = ref('');
    const confirmingLeave = ref(false);

    const weekLabel = computed(() => {
      const start = new Date(mine.value.weekStart + 'T00:00:00');
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      const fmt = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      return `${fmt(start)} – ${fmt(end)}`;
    });

    async function load() {
      error.value = '';
      try {
        mine.value = weeklyTrainingStats(await getAllLogs());
        if (social.displayName) await publishLeaderboardRow({ displayName: social.displayName, ...mine.value });
        rows.value = await getLeaderboard(mine.value.weekStart);
      } catch (err) {
        error.value = onError(err);
      } finally {
        loading.value = false;
      }
    }

    async function join() {
      busy.value = true;
      error.value = '';
      try {
        await joinLeaderboard({ displayName: social.displayName, ...mine.value });
        await load();
      } catch (err) {
        error.value = onError(err);
      } finally {
        busy.value = false;
      }
    }

    async function leave() {
      if (!confirmingLeave.value) { confirmingLeave.value = true; return; }
      busy.value = true;
      error.value = '';
      try {
        await leaveLeaderboard();
        confirmingLeave.value = false;
        await load();
      } catch (err) {
        error.value = onError(err);
      } finally {
        busy.value = false;
      }
    }

    onMounted(load);

    return {
      social, canUse, signIn, loading, busy, error, rows, mine, weekLabel, confirmingLeave,
      join, leave, formatMinutes, initials, avatarStyle,
    };
  },
  template: `
    <div class="main-content">
      <p class="section-title">Leaderboard</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">Training time this week, {{ weekLabel }}.</p>
      ${STATUS_NOTE}

      <div v-if="social.displayName && canUse(social.status) && !social.joined && !loading" class="card mb-4">
        <p class="card-title">Join the leaderboard</p>
        <p class="text-sm text-secondary mb-4" style="line-height:1.5;">
          Others will see <b>your name, your training time this week and how many workouts</b> you did.
          Exercises, weights and notes are never shared. You can leave at any time.
        </p>
        <p class="text-sm mb-4">You so far: <b>{{ formatMinutes(mine.minutes) }}</b> in {{ mine.workouts }} workout{{ mine.workouts === 1 ? '' : 's' }}.</p>
        <button class="btn btn-accent" :disabled="busy" @click="join">Join</button>
      </div>

      <p v-if="error" class="text-sm text-danger mb-4">{{ error }}</p>
      <p v-if="loading" class="text-sm text-secondary">Loading…</p>
      <p v-else-if="!rows.length && social.status !== 'signed-out'" class="text-sm text-secondary">Nobody on the board this week yet.</p>

      <div v-if="rows.length" class="card board">
        <div v-for="(row, i) in rows" :key="row.userId" :class="['board-row', row.userId === social.userId && 'own']">
          <span :class="['board-rank', i === 0 && 'first']">{{ i + 1 }}</span>
          <span class="avatar" :style="avatarStyle(row.displayName)">{{ initials(row.displayName) }}</span>
          <span class="board-name">
            {{ row.displayName }}<template v-if="row.userId === social.userId"> (you)</template>
            <small>{{ row.workouts }} workout{{ row.workouts === 1 ? '' : 's' }}</small>
          </span>
          <span class="board-time">{{ formatMinutes(row.minutes) }}</span>
        </div>
      </div>

      <div v-if="social.joined && canUse(social.status)" class="mt-6" style="text-align:center;">
        <button class="text-link text-link--quiet text-sm" :class="{ 'text-danger': confirmingLeave }" :disabled="busy" @click="leave">
          {{ confirmingLeave ? 'Tap again to leave and remove your entry' : 'Leave the leaderboard' }}
        </button>
      </div>
    </div>
  `,
};
