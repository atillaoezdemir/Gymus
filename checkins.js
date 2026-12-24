// checkins.js — which check-in questions are asked: the ones before a session,
// the ones after it. Per device. Turned off, they are not asked and their
// figures are hidden in Progress; answers already given stay in the data.

const { reactive } = Vue;
const KEY = 'gymus-checkins';

const read = () => {
  try { return { before: true, after: true, ...JSON.parse(localStorage.getItem(KEY)) }; }
  catch { return { before: true, after: true }; }
};

export const checkins = reactive(read());

export function setCheckins(part, on) {
  checkins[part] = on;
  try { localStorage.setItem(KEY, JSON.stringify(checkins)); } catch { /* private mode */ }
}

const BEFORE = ['sleepTime', 'sleepQuality', 'recovery', 'jointPain', 'preWorkoutStress', 'motivation'];
const AFTER = ['overallSessionRpe', 'performance', 'sessionEnjoyment'];

// Are this answer's figures shown?
export const checkinShown = key => BEFORE.includes(key) ? checkins.before : !AFTER.includes(key) || checkins.after;
