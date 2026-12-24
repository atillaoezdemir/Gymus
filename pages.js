// pages.js — which of the community pages are in the menu. Someone who wants a
// plain training log can switch them off in Settings. Per device; hiding a page
// shares nothing and takes nothing back (leaving the leaderboard does that).

const { reactive } = Vue;

export const PAGES = [
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'events', label: 'Events' },
  { id: 'music', label: 'Music' },
];

const KEY = 'gymus-hidden-pages';

function readHidden() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export const shownPages = reactive(Object.fromEntries(PAGES.map(p => [p.id, !readHidden().includes(p.id)])));

export function setPageShown(id, on) {
  shownPages[id] = on;
  try { localStorage.setItem(KEY, JSON.stringify(PAGES.filter(p => !shownPages[p.id]).map(p => p.id))); }
  catch { /* private mode */ }
}
