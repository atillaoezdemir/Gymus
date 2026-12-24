// events.js — Events view (menu: "Events"): plan a training together and see
// who is coming. Past events drop off the list the day after.

import { initials, avatarStyle } from './appearance.js';
import {
  LIMITS, peekEvents, listEvents, createEvent, deleteEvent, setRsvp, validateEvent,
} from './social.js';
import { useSocial, useNameGate, NameGate, StatusNote, shortDate } from './social-ui.js';

const { ref, computed, onMounted } = Vue;

export const EventsView = {
  components: { NameGate, StatusNote },
  setup() {
    const { pending, withName, nameSaved, nameCancelled } = useNameGate();
    const { social, canUse, signIn, onError, canDelete } = useSocial();
    // The last list this phone saw, shown at once; the fresh one replaces it
    const cached = peekEvents();
    const events = ref(cached?.events || []);
    const rsvps = ref(cached?.rsvps || []);
    const loading = ref(!cached);
    const busy = ref(false);
    const error = ref('');
    const confirmingId = ref(null);
    const showForm = ref(false);

    const title = ref(''), place = ref(''), date = ref(''), time = ref('');
    const canCreate = computed(() => !busy.value && title.value.trim() && date.value && time.value);

    const votes = (eventId, status) => rsvps.value.filter(r => r.eventId === eventId && r.status === status);
    const myVote = eventId => rsvps.value.find(r => r.eventId === eventId && r.userId === social.userId)?.status || null;

    async function load() {
      error.value = '';
      try {
        const result = await listEvents();
        events.value = result.events;
        rsvps.value = result.rsvps;
      } catch (err) {
        error.value = onError(err);
      } finally {
        loading.value = false;
      }
    }

    async function run(fn) {
      busy.value = true;
      error.value = '';
      try { await fn(); await load(); }
      catch (err) { error.value = onError(err); }
      finally { busy.value = false; }
    }

    function create() {
      const { value, error: invalid } = validateEvent({
        displayName: social.displayName, title: title.value, place: place.value,
        startsAt: date.value && time.value ? new Date(`${date.value}T${time.value}`).toISOString() : '',
      });
      if (invalid) { error.value = invalid; return; }
      return run(async () => {
        await createEvent(value);
        title.value = place.value = date.value = time.value = '';
        showForm.value = false;
      });
    }

    // Tapping your current answer again takes it back. The button changes at
    // once; the list from the server confirms it.
    function vote(eventId, status) {
      const next = myVote(eventId) === status ? null : status;
      rsvps.value = rsvps.value.filter(r => !(r.eventId === eventId && r.userId === social.userId));
      if (next) rsvps.value.push({ eventId, userId: social.userId, displayName: social.displayName, status: next });
      return run(() => setRsvp({ eventId, displayName: social.displayName, status: next }));
    }

    function remove(id) {
      if (confirmingId.value !== id) { confirmingId.value = id; return; }
      return run(async () => { await deleteEvent(id); confirmingId.value = null; });
    }

    onMounted(load);

    return {
      pending, withName, nameSaved, nameCancelled, load, social, canUse, signIn, canDelete, loading, busy, error, events, confirmingId, showForm,
      title, place, date, time, canCreate, LIMITS,
      votes, myVote, create, vote, remove, shortDate, initials, avatarStyle,
    };
  },
  template: `
    <div class="main-content">
      <p class="section-title">Events</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">Plan a session together and see who's in.</p>
      <StatusNote what="see and plan sessions" @retry="load" />

      <template v-if="social.status === 'server'">
        <button v-if="!showForm" class="btn btn-outline mb-4" @click="withName(() => showForm = true)">New event</button>
        <div v-else class="card mb-4">
          <p class="card-title">New event</p>
          <input class="input mb-2" :maxlength="LIMITS.title" placeholder="What (e.g. Leg day together)" v-model="title" :disabled="busy">
          <input class="input mb-2" :maxlength="LIMITS.place" placeholder="Where (optional)" v-model="place" :disabled="busy">
          <div class="flex gap-2 mb-3">
            <input class="input" type="date" v-model="date" :disabled="busy" style="flex:1; min-width:0;">
            <input class="input" type="time" v-model="time" :disabled="busy" style="flex:1; min-width:0;">
          </div>
          <div class="flex gap-2">
            <button class="btn btn-ghost" :disabled="busy" @click="showForm = false">Cancel</button>
            <button class="btn btn-accent" :disabled="!canCreate" @click="create">Create</button>
          </div>
        </div>
      </template>

      <p v-if="error" class="text-sm text-danger mb-4">{{ error }}</p>
      <p v-if="loading" class="text-sm text-secondary">Loading…</p>
      <p v-else-if="!error && !events.length && social.status === 'server'" class="text-sm text-secondary">No upcoming events.</p>

      <article v-for="ev in (social.status === 'local' ? [] : events)" :key="ev.id" class="card social-card">
        <div class="social-head">
          <span class="avatar" :style="avatarStyle(ev.displayName)">{{ initials(ev.displayName) }}</span>
          <div style="flex:1; min-width:0;">
            <p class="social-title">{{ ev.title }}</p>
            <p class="text-sm text-secondary">{{ shortDate(ev.startsAt, true) }}<template v-if="ev.place"> · {{ ev.place }}</template></p>
          </div>
        </div>
        <div v-if="social.status === 'server'" class="seg seg--sm mt-3" v-seg style="margin-bottom:0;">
          <button :class="['seg-btn', myVote(ev.id) === 'going' && 'active']" :disabled="busy" @click="withName(() => vote(ev.id, 'going'))">
            Going · {{ votes(ev.id, 'going').length }}
          </button>
          <button :class="['seg-btn', myVote(ev.id) === 'not_going' && 'active']" :disabled="busy" @click="withName(() => vote(ev.id, 'not_going'))">
            Can't make it · {{ votes(ev.id, 'not_going').length }}
          </button>
        </div>
        <p v-if="votes(ev.id, 'going').length" class="text-sm text-secondary mt-2">
          Going: {{ votes(ev.id, 'going').map(r => r.displayName).join(', ') }}
        </p>
        <div class="social-foot">
          <span class="text-xs text-muted">by {{ ev.displayName }}</span>
          <span class="social-actions">
            <button v-if="canDelete(ev.creatorId) && social.status === 'server'" class="text-link text-link--quiet text-sm" :class="{ 'text-danger': confirmingId === ev.id }"
              :disabled="busy" @click="remove(ev.id)">{{ confirmingId === ev.id ? 'Delete?' : 'Delete' }}</button>
          </span>
        </div>
      </article>
      <NameGate v-if="pending" @saved="nameSaved" @cancel="nameCancelled" />
    </div>
  `,
};
