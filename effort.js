// effort.js — whether set effort (RPE) is asked for and shown. Per device.
// Off: new sets are saved without it and every RPE figure is hidden; ratings
// already logged stay in the data and come back when it is turned on.

const { ref } = Vue;
const KEY = 'gymus-rpe';

const read = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };

export const rpeOn = ref(read());

export function setRpeOn(on) {
  rpeOn.value = on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

// Is there a rating to show for this set?
export const hasRpe = set => rpeOn.value && set?.rpe > 0;
