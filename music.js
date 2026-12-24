// music.js — Music view (menu: "Music"): songs for training, with a note.
//
// Shared with everyone through the server; without one (see social.js) the
// board lives on this device only.

import { initials, avatarStyle } from './appearance.js';
import {
  LIMITS, peekMusicPosts, listMusicPosts, createMusicPost, deleteMusicPost, validateMusicPost,
} from './social.js';
import { useSocial, useNameGate, NameGate, StatusNote, shortDate } from './social-ui.js';

const { ref, computed, onMounted } = Vue;

export const MusicView = {
  components: { NameGate, StatusNote },
  setup() {
    const { pending, withName, nameSaved, nameCancelled } = useNameGate();
    const { social, canUse, signIn, onError, canDelete } = useSocial();
    // The last list this phone saw, shown at once; the fresh one replaces it
    const cached = peekMusicPosts();
    const posts = ref(cached || []);
    const loading = ref(!cached);
    const busy = ref(false);
    const error = ref('');
    const confirmingId = ref(null);
    const showForm = ref(false);

    const title = ref(''), artist = ref(''), link = ref(''), note = ref('');
    const canPost = computed(() => !busy.value && title.value.trim().length > 0);

    async function load() {
      error.value = '';
      try { posts.value = await listMusicPosts(); }
      catch (err) { error.value = onError(err); }
      finally { loading.value = false; }
    }

    async function share() {
      const { value, error: invalid } = validateMusicPost({
        displayName: social.displayName, title: title.value, artist: artist.value, link: link.value, note: note.value,
      });
      if (invalid) { error.value = invalid; return; }
      busy.value = true;
      error.value = '';
      try {
        const post = await createMusicPost(value);
        posts.value = [post, ...posts.value];
        title.value = artist.value = link.value = note.value = '';
        showForm.value = false;
        load();
      } catch (err) {
        error.value = onError(err);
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
        load();
      } catch (err) {
        error.value = onError(err);
      } finally {
        busy.value = false;
      }
    }

    onMounted(load);

    return {
      pending, withName, nameSaved, nameCancelled, load, social, canUse, signIn, canDelete, loading, posts, busy, error, confirmingId, showForm,
      title, artist, link, note, canPost, LIMITS,
      share, remove, shortDate, initials, avatarStyle,
    };
  },
  template: `
    <div class="main-content">
      <p class="section-title">Music</p>
      <p class="text-sm text-secondary mb-4" style="line-height:1.45;">Songs to train to, with a word on why.</p>
      <StatusNote what="see and share songs" @retry="load" />

      <template v-if="social.status === 'server'">
        <button v-if="!showForm" class="btn btn-outline mb-4" @click="withName(() => showForm = true)">Recommend a song</button>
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
      <p v-else-if="!error && !posts.length && social.status === 'server'" class="text-sm text-secondary">No songs yet.</p>

      <article v-for="post in (social.status === 'local' ? [] : posts)" :key="post.id" class="card social-card">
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
            <a v-if="post.link" class="text-link text-sm" :href="post.link" target="_blank" rel="noopener noreferrer">Open <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-1px"><path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M17 14v5H5V7h5"/></svg></a>
            <button v-if="canDelete(post.userId) && social.status === 'server'" class="text-link text-link--quiet text-sm" :class="{ 'text-danger': confirmingId === post.id }"
              :disabled="busy" @click="remove(post)">{{ confirmingId === post.id ? 'Delete?' : 'Delete' }}</button>
          </span>
        </div>
      </article>
      <NameGate v-if="pending" @saved="nameSaved" @cancel="nameCancelled" />
    </div>
  `,
};
