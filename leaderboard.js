// leaderboard.js — Leaderboard view (menu: "Leaderboard").
//
// Opt-in: nothing is published until the user joins. Joined users share their
// name, this week's training time and number of workouts; the entry is
// refreshed after each workout and whenever this view opens (only when the
// numbers changed). Leaving removes it.
//
// A second switch shares a profile (share.js): sets, estimated maxes, the
// programme and a running workout. Only those rows open.

import { getAllLogs } from './db.js';
import { initials, avatarStyle } from './appearance.js';
import { weeklyTrainingStats, weekStartDate, formatMinutes } from './stats.js';
import {
  api, peekLeaderboard, getLeaderboard, joinLeaderboard, publishLeaderboardRow,
} from './social.js';
import { publishProfile } from './share.js';
import { LIFTS } from './social-rules.js';
import { useSocial, useNameGate, NameGate, StatusNote } from './social-ui.js';

const { ref, computed, onMounted } = Vue;

// Stands in for a name that stays hidden until you join: a letter picked from
// the row, so it holds still when the board is drawn again
const LETTERS = 'ABCDEFGHJKLMNPRSTVYZ';
const maskLetter = id => LETTERS[[...String(id)].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7) * 7 % LETTERS.length];

// What the board can be ordered by. value() is null when there is nothing to show.
const SORTS = [
  { id: 'minutes', label: 'Time', value: r => r.minutes, show: v => formatMinutes(v) },
  { id: 'workouts', label: 'Workouts', value: r => r.workouts, show: v => String(v) },
  { id: 'sets', label: 'Sets', value: r => r.shared ? r.sets : null, show: v => String(v) },
  ...LIFTS.map(l => ({ id: l.id, label: l.label, value: r => r.lifts?.[l.id] ?? null, show: v => v + ' kg' })),
];

export const LeaderboardView = {
  components: { NameGate, StatusNote },
  setup() {
    const { pending, withName, nameSaved, nameCancelled } = useNameGate();
    const { social, canUse, signIn, onError } = useSocial();
    const mine = ref({ weekStart: weekStartDate(), minutes: 0, workouts: 0 });
    // The last board this phone saw for this week, shown at once
    const cached = peekLeaderboard(mine.value.weekStart);
    const rows = ref(cached || []);
    const loading = ref(!cached);
    const busy = ref(false);
    const error = ref('');

    const sortId = ref('minutes');
    const sort = computed(() => SORTS.find(x => x.id === sortId.value));
    const online = computed(() => social.status === 'server' || social.status === 'offline');
    const ranked = computed(() => rows.value
      .map(row => ({ ...row, score: sort.value.value(row) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.minutes - a.minutes));
    const liveText = live => live.left ? `Training now · ${live.left} of ${live.total} exercises left` : 'Training now · last exercise done';

    const profile = ref(null);       // the member being looked at
    async function openProfile(row) {
      error.value = '';
      try {
        profile.value = await api(`/profile/${encodeURIComponent(row.userId)}?week=${mine.value.weekStart}`);
        profile.value.row = row;
        window.scrollTo(0, 0);
      } catch (err) {
        error.value = onError(err);
      }
    }
    const closeProfile = () => { profile.value = null; window.scrollTo(0, 0); };

    async function share() {
      busy.value = true;
      error.value = '';
      try {
        await publishProfile({ force: true });
        await load();
      } catch (err) {
        error.value = onError(err);
      } finally {
        busy.value = false;
      }
    }

    // A profile opens for those who show theirs; your own always does
    const opens = row => social.joined && !!row.shared && (social.sharing || row.userId === social.userId);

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
        await publishProfile();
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

    onMounted(load);

    return {
      pending, withName, nameSaved, nameCancelled, load, social, canUse, signIn, loading, busy, error, rows, mine, weekLabel, 
      join, formatMinutes, initials, avatarStyle,
      SORTS, LIFTS, sortId, sort, ranked, online, liveText, profile, openProfile, closeProfile, share, opens, maskLetter,
    };
  },
  template: `
    <div class="main-content">
      <template v-if="profile">
        <button class="pref-back" @click="closeProfile">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          Leaderboard
        </button>
        <p class="section-title">{{ profile.displayName }}</p>

        <div v-if="profile.live" class="card mb-4">
          <p class="board-live">{{ liveText(profile.live) }}</p>
          <p class="text-sm">{{ profile.live.session }}</p>
        </div>

        <div class="card mb-4 profile-stats">
          <div><b>{{ formatMinutes(profile.row.minutes) }}</b><span>this week</span></div>
          <div><b>{{ profile.sets }}</b><span>sets this week</span></div>
          <div v-for="l in LIFTS.filter(l => profile.lifts[l.id])" :key="l.id">
            <b>{{ profile.lifts[l.id] }} kg</b><span>{{ l.label }}, est. max</span>
          </div>
        </div>

        <template v-if="profile.programme">
          <p class="label pref-head">{{ profile.programme.name }}</p>
          <div v-for="(s, i) in profile.programme.sessions" :key="i" class="card mb-3">
            <p class="card-title">{{ s.name }}</p>
            <p v-for="(e, k) in s.exercises" :key="k" class="profile-ex"><span>{{ e.name }}</span><span class="text-muted">{{ e.sets }} sets</span></p>
          </div>
        </template>
        <p v-else class="text-sm text-secondary">No programme shared.</p>
      </template>

      <template v-else>
      <p class="section-title">Leaderboard</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">{{ LIFTS.some(l => l.id === sortId) ? 'Estimated one-rep max from the last 12 weeks.' : 'This week, ' + weekLabel + '.' }}</p>
      <StatusNote what="see the leaderboard" @retry="load" />

      <div v-if="social.status === 'server' && !social.joined && !loading" class="card mb-4">
        <p class="card-title">Join the leaderboard</p>
        <p class="text-sm text-secondary mb-4" style="line-height:1.5;">Others see your name, training time and workouts this week.</p>
        <button class="btn btn-accent" :disabled="busy" @click="withName(join)">Join</button>
      </div>

      <div v-if="social.joined && social.status === 'server' && !social.sharing && !loading" class="card mb-4">
        <p class="card-title">Share your profile</p>
        <p class="text-sm text-secondary mb-4" style="line-height:1.5;">
          Members also see your programme, sets, estimated maxes and live progress. Never your log, check-ins, notes or body data. Share yours to open other members' profiles.
        </p>
        <button class="btn btn-accent" :disabled="busy" @click="share">Share my profile</button>
      </div>

      <p v-if="error" class="text-sm text-danger mb-4">{{ error }}</p>
      <p v-if="loading" class="text-sm text-secondary">Loading…</p>
      <p v-else-if="!error && !rows.length && social.joined && social.status !== 'local'" class="text-sm text-secondary">Nobody on the board this week yet.</p>

      <div v-if="online && rows.length" class="board-sorts" role="group" aria-label="Order by">
        <button v-for="x in SORTS" :key="x.id" :class="{ active: sortId === x.id }" :aria-pressed="sortId === x.id" @click="sortId = x.id">{{ x.label }}</button>
      </div>

      <div v-if="ranked.length && social.status !== 'local'" :class="['card', 'board', !social.joined && 'board--locked']">
        <component :is="opens(row) ? 'button' : 'div'" v-for="(row, i) in ranked" :key="row.userId"
          :class="['board-row', row.userId === social.userId && 'own']" @click="opens(row) && openProfile(row)">
          <span :class="['board-rank', i === 0 && row.score && 'first']">{{ row.score == null ? '' : i + 1 }}</span>
          <span v-if="social.joined" class="avatar" :style="avatarStyle(row.displayName)">{{ initials(row.displayName) }}</span>
          <span v-else class="avatar" :style="avatarStyle(maskLetter(row.userId))" aria-hidden="true">{{ maskLetter(row.userId) }}</span>
          <span class="board-name">
            <template v-if="social.joined">{{ row.displayName }}<template v-if="row.userId === social.userId"> (you)</template></template>
            <span v-else class="board-hidden" role="img" aria-label="Name hidden until you join"></span>
            <small>{{ row.workouts }} workout{{ row.workouts === 1 ? '' : 's' }}</small>
            <span v-if="social.joined && row.live" class="board-live">{{ liveText(row.live) }}</span>
          </span>
          <span class="board-time">{{ row.score == null ? '—' : sort.show(row.score) }}</span>
        </component>
      </div>

      </template>
      <NameGate v-if="pending" @saved="nameSaved" @cancel="nameCancelled" />
    </div>
  `,
};
