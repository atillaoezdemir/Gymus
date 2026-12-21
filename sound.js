// sound.js — the rest reminder: two soft rising notes when a break between
// sets reaches the chosen length. Sound only, no visual cue, no notification.
//
// The tone is synthesised (no audio file). It plays as "ambient" audio where
// the browser supports it (Safari 17+): the iPhone's silent switch mutes it,
// it follows the phone's volume and it mixes with music instead of pausing it.
// Browsers only allow audio after a tap, so the session's buttons call
// primeSound() and the break can play it later while the app is open.

const KEY = 'gymus-rest-reminder';
export const REST_CHOICES = [0, 30, 60, 90, 120, 150, 180];   // seconds; 0 = off

export function readRestReminder() {
  try {
    const secs = Number(JSON.parse(localStorage.getItem(KEY) || '{}').seconds);
    return REST_CHOICES.includes(secs) ? secs : 0;
  } catch { return 0; }
}

export function saveRestReminder(seconds) {
  const secs = REST_CHOICES.includes(seconds) ? seconds : 0;
  try { localStorage.setItem(KEY, JSON.stringify({ seconds: secs })); } catch { /* private mode */ }
  return secs;
}

let ctx = null;

// Call from a tap: unlocks audio for the rest of the visit
export function primeSound() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
  } catch { /* not supported */ }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}

// One note: a sine with a soft 12 ms attack and an exponential fade
function note(ac, out, freq, start, dur, peak) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(out);
  o.start(start);
  o.stop(start + dur + 0.05);
}

// D5 then A5, each with a faint octave above
export function playRestSound() {
  const ac = ctx || primeSound();
  if (!ac) return false;
  try {
    if (ac.state === 'suspended') ac.resume();
    const out = ac.createGain();
    out.gain.value = 0.9;
    out.connect(ac.destination);
    const t = ac.currentTime + 0.03;
    note(ac, out, 587.33, t, 0.6, 0.24);
    note(ac, out, 1174.66, t, 0.3, 0.03);
    note(ac, out, 880, t + 0.2, 0.9, 0.24);
    note(ac, out, 1760, t + 0.2, 0.4, 0.04);
    return true;
  } catch { return false; }
}
