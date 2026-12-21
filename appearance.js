// appearance.js — theme (system / light / dark), accent colour, avatars, haptics.
//
// The choice is per device (localStorage). index.html applies the saved
// choice inline before first paint; this module keeps it in sync when the
// user changes it in Settings or the phone theme flips.

const KEY = 'gymus-appearance';

export const ACCENTS = [
  { id: 'sage', label: 'Sage', swatch: '#7D9B76' },
  { id: 'ocean', label: 'Ocean', swatch: '#5B84AE' },
  { id: 'terracotta', label: 'Terracotta', swatch: '#C07856' },
  { id: 'violet', label: 'Violet', swatch: '#8B7BB8' },
];

export function readAppearance() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      theme: ['system', 'light', 'dark'].includes(saved.theme) ? saved.theme : 'system',
      accent: ACCENTS.some(a => a.id === saved.accent) ? saved.accent : 'sage',
    };
  } catch {
    return { theme: 'system', accent: 'sage' };
  }
}

function resolvedTheme(theme) {
  if (theme !== 'system') return theme;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyAppearance(appearance = readAppearance()) {
  const theme = resolvedTheme(appearance.theme);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.accent = appearance.accent;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#171512' : '#FAF9F6');
  return appearance;
}

// A change of theme or accent fades the whole screen from the old colours to
// the new ones (View Transitions; the .theme-fade rules in index.html set the
// pace). Where that is not supported, or motion is reduced, it switches at once.
function fadeTo(change) {
  const root = document.documentElement;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduce) { change(); return; }
  root.classList.add('theme-fade');
  try {
    document.startViewTransition(change).finished.finally(() => root.classList.remove('theme-fade'));
  } catch {
    root.classList.remove('theme-fade');
    change();
  }
}

export function setAppearance(partial) {
  const next = { ...readAppearance(), ...partial };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  fadeTo(() => applyAppearance(next));
  return next;
}

// Follow the phone when the theme is "System"
window.matchMedia?.('(prefers-color-scheme: dark)')
  .addEventListener?.('change', () => fadeTo(() => applyAppearance()));

// ── Avatars ──────────────────────────────────────────────────────────────────
// Initials on a soft colour derived from the name, so the same person always
// gets the same colour on every board.

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function avatarStyle(name) {
  let hash = 0;
  for (const ch of String(name || '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return { '--avatar-hue': hash % 360 };
}

// Small haptic tick where the platform supports it (Android; iOS ignores it).
export function buzz(pattern = 10) {
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}
