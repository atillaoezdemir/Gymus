// music.js — Music view (menu: "Music"): songs for training, with a note.
//
// Shared with everyone once a server is connected (see social.js); until then
// the board lives on this device only.

import { initials, avatarStyle } from './appearance.js';
import {
  isConnected, myUserId, readDisplayName, LIMITS,
  listMusicPosts, createMusicPost, deleteMusicPost, validateMusicPost,
} from './social.js';

const { ref, computed, onMounted } = Vue;

// Shown on every shared view while no server is connected
export const LOCAL_NOTE = `
  <p v-if="!connected" class="local-note">
    Not connected to a server yet: what you add here stays on this device.
  </p>`;

export const NAME_NEEDED = `
  <div v-if="!displayName" class="card mb-4">
    <p class="text-sm text-secondary mb-3" style="line-height:1.45;">Set the name others will see first.</p>
    <button class="btn btn-outline" @click="$emit('go-settings')">Go to Settings</button>
  </div>`;

export function shortDate(iso, withWeekday = false) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export const MusicView = {
  emits: ['go-settings'],
  setup() {
    const connected = isConnected();
    const displayName = readDisplayName();
    const me = myUserId();
    const loading = ref(true);
    const posts = ref([]);
    const busy = ref(false);
    const error = ref('');
    const confirmingId = ref(null);
    const showForm = ref(false);

    const title = ref(''), artist = ref(''), link = ref(''), note = ref('');
    const canPost = computed(() => !busy.value && title.value.trim().length > 0);

    async function load() {
      loading.value = true;
      error.value = '';
      try { posts.value = await listMusicPosts(); }
      catch (err) { error.value = err.message || 'Could not load the songs.'; }
      finally { loading.value = false; }
    }

    async function share() {
      const { value, error: invalid } = validateMusicPost({
        displayName, title: title.value, artist: artist.value, link: link.value, note: note.value,
      });
      if (invalid) { error.value = invalid; return; }
      busy.value = true;
      error.value = '';
      try {
        const post = await createMusicPost(value);
        posts.value = [post, ...posts.value];
        title.value = artist.value = link.value = note.value = '';
        showForm.value = false;
      } catch (err) {
        error.value = err.message || 'Could not share the song.';
      } finally {
        busy.value = false;
      }
    }

    async function remove(post) {
      if (confirmingId.value !== post.id) { confirmingId.value = post.id; return; }
      busy.value = true;
      try {
        await deleteMusicPost(post.id);
        posts.value = posts.value.filter(p => p.id !== post.id);
        confirmingId.value = null;
      } catch (err) {
        error.value = err.message || 'Could not delete the song.';
      } finally {
        busy.value = false;
      }
    }

    onMounted(load);

    return {
      connected, displayName, me, loading, posts, busy, error, confirmingId, showForm,
      title, artist, link, note, canPost, LIMITS,
      share, remove, shortDate, initials, avatarStyle,
    };
  },
  template: `
    <div class="main-content">
      <p class="section-title">Music</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">Songs to train to, with a word on why.</p>
      ${LOCAL_NOTE}
      ${NAME_NEEDED}

      <template v-if="displayName">
        <button v-if="!showForm" class="btn btn-outline mb-4" @click="showForm = true">Recommend a song</button>
        <div v-else class="card mb-4">
          <p class="card-title">Recommend a song</p>
          <input class="input mb-2" type="text" :maxlength="LIMITS.title" placeholder="Song title" v-model="title" :disabled="busy">
          <input class="input mb-2" type="text" :maxlength="LIMITS.artist" placeholder="Artist (optional)" v-model="artist" :disabled="busy">
          <input class="input mb-2" type="url" inputmode="url" :maxlength="LIMITS.link" placeholder="Link: Spotify, YouTube… (optional)" v-model="link" :disabled="busy">
          <textarea class="input mb-3" rows="3" :maxlength="LIMITS.note" placeholder="Why this song, when to play it… (optional)"
            v-model="note" :disabled="busy" style="resize:vertical; line-height:1.45;"></textarea>
          <div class="flex gap-2">
            <button class="btn btn-ghost" :disabled="busy" @click="showForm = false">Cancel</button>
            <button class="btn btn-accent" :disabled="!canPost" @click="share">Share</button>
          </div>
        </div>
      </template>

      <p v-if="error" class="text-sm text-danger mb-4">{{ error }}</p>
      <p v-if="loading" class="text-sm text-secondary">Loading…</p>
      <p v-else-if="!posts.length" class="text-sm text-secondary">No songs yet.</p>

      <article v-for="post in posts" :key="post.id" class="card social-card">
        <div class="social-head">
          <span class="avatar" :style="avatarStyle(post.displayName)">{{ initials(post.displayName) }}</span>
          <div style="flex:1; min-width:0;">
            <p class="social-title">{{ post.title }}</p>
            <p v-if="post.artist" class="text-sm text-secondary">{{ post.artist }}</p>
          </div>
        </div>
        <p v-if="post.note" class="social-note">{{ post.note }}</p>
        <div class="social-foot">
          <span class="text-xs text-muted">{{ post.displayName }} · {{ shortDate(post.createdAt) }}</span>
          <span class="social-actions">
            <a v-if="post.link" class="text-link text-sm" :href="post.link" target="_blank" rel="noopener noreferrer">Open ↗</a>
            <button v-if="post.userId === me" class="text-link text-link--quiet text-sm" :class="{ 'text-danger': confirmingId === post.id }"
              :disabled="busy" @click="remove(post)">{{ confirmingId === post.id ? 'Delete?' : 'Delete' }}</button>
          </span>
        </div>
      </article>
    </div>
  `,
};
