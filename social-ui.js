// social-ui.js — pieces shared by the Music, Events and Leaderboard views.

import { social, canUse, ready, signIn } from './social.js';

// What every shared view needs. Starts the backend check; `onError` turns an
// error into the line to show (none when the status note already says it).
export function useSocial() {
  ready();
  const onError = err => (err?.signedOut || err?.offline) ? '' : (err?.message || 'Something went wrong.');
  // You may delete what you posted; the admin may delete anything
  const canDelete = ownerId => ownerId === social.userId || social.admin;
  return { social, canUse, signIn, onError, canDelete };
}

// Shown at the top of every shared view
export const STATUS_NOTE = `
  <p v-if="social.status === 'local'" class="local-note">
    Not connected to a server: what you add here stays on this device.
  </p>
  <p v-else-if="social.status === 'offline'" class="local-note">
    You're offline. This is what the phone saw last.
  </p>
  <div v-else-if="social.status === 'signed-out'" class="card mb-4">
    <p class="card-title">Sign in</p>
    <p class="text-sm text-secondary mb-4" style="line-height:1.45;">
      Sign in with your e-mail to see what friends shared. Only invited people can get in.
    </p>
    <button class="btn btn-accent" @click="signIn()">Sign in</button>
  </div>
  <div v-if="canUse(social.status) && !social.displayName" class="card mb-4">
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
