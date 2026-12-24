// muscles.js — which muscles an exercise trains, told from its name, and how many
// sets each got lately (pure, no DB access).

import { wordsOf } from './exercise-names.js';

export const MUSCLES = [
  ['chest', 'Chest'], ['shoulders', 'Shoulders'], ['upperBack', 'Upper back'], ['lats', 'Lats'],
  ['biceps', 'Biceps'], ['triceps', 'Triceps'], ['forearms', 'Forearms'], ['abs', 'Abs'],
  ['lowerBack', 'Lower back'], ['glutes', 'Glutes'], ['quads', 'Quads'], ['hamstrings', 'Hamstrings'],
  ['calves', 'Calves'],
].map(([id, label]) => ({ id, label }));

// [name pattern, muscles that do the work, muscles that help]. The first match
// wins, so the more particular name comes before the plainer one it contains.
// Names are matched in lower case, without punctuation or plural s.
const RULES = [
  [/calf|calve/, 'calves'],
  [/nordic|leg curl|hamstring|glute ham/, 'hamstrings'],
  [/leg extension/, 'quads'],
  [/leg raise|knee raise|crunch|sit ?up|plank|ab wheel|dead bug|russian twist|pallof|wood ?chop|mountain climber|\babs?\b/, 'abs'],
  [/bird dog/, 'abs lowerBack'],
  [/wrist|reverse curl|forearm/, 'forearms'],
  [/farmer/, 'forearms upperBack', 'abs'],
  [/curl/, 'biceps', 'forearms'],
  [/rear delt|reverse (fly|flye|pec)/, 'shoulders', 'upperBack'],
  [/face pull/, 'shoulders upperBack'],
  [/lateral raise|front raise|side raise/, 'shoulders'],
  [/upright row/, 'shoulders upperBack', 'biceps'],
  [/shrug/, 'upperBack', 'forearms'],
  [/(lateral|side) lunge|adduct/, 'quads', 'glutes'],
  [/abduct|kickback glute|glute kickback|cable kickback/, 'glutes'],
  [/(tricep|bench) ?dip|tricep|push ?down|skull|kickback|french press/, 'triceps'],
  [/close grip .*(bench|press)/, 'triceps', 'chest shoulders'],
  [/straight arm|pullover/, 'lats', 'chest'],
  [/chin ?up/, 'lats biceps', 'upperBack'],
  [/pull ?up|pull ?down/, 'lats', 'biceps upperBack'],
  [/leg press/, 'quads', 'glutes'],
  [/romanian|\brdl\b|stiff|good morning/, 'hamstrings glutes', 'lowerBack'],
  [/back extension|hyper ?extension/, 'lowerBack', 'glutes hamstrings'],
  [/hip thrust|glute|pull through/, 'glutes', 'hamstrings'],
  [/sumo|trap bar|hex bar/, 'glutes quads hamstrings', 'lowerBack upperBack'],
  [/deadlift|rack pull/, 'hamstrings glutes lowerBack', 'upperBack quads forearms'],
  [/swing/, 'glutes hamstrings', 'lowerBack shoulders'],
  [/clean|snatch/, 'glutes quads upperBack', 'hamstrings shoulders'],
  [/thruster/, 'quads shoulders', 'glutes triceps'],
  [/squat|lunge|step ?up/, 'quads glutes', 'hamstrings lowerBack'],
  [/box jump|sled|burpee/, 'quads', 'glutes calves'],
  [/\brow\b/, 'upperBack lats', 'biceps shoulders'],
  [/fly|flye|pec ?deck|cross ?over/, 'chest'],
  [/(shoulder|overhead|military|arnold|push) press|\bohp\b|landmine|handstand/, 'shoulders', 'triceps'],
  [/incline/, 'chest', 'shoulders triceps'],
  [/bench|chest press|push ?up|\bdip\b|press ?up/, 'chest', 'triceps shoulders'],
];

const key = name => wordsOf(name).map(w => (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ')
  .replace(/\babs?\b/, 'abs').replace(/tricep\b/, 'tricep').replace(/flie\b/, 'fly');

// { muscle: share of a set } — 1 for the muscles doing the work, ½ for helpers.
// Null for a name we do not know.
export function musclesOf(name) {
  const k = key(name);
  const rule = RULES.find(r => r[0].test(k));
  if (!rule) return null;
  const [, main, help = ''] = rule;
  return Object.fromEntries([
    ...help.split(' ').filter(Boolean).map(m => [m, 0.5]),
    ...main.split(' ').map(m => [m, 1]),
  ]);
}

const DAY = 86_400_000;

// Weekly sets per muscle over the last `weeks` weeks (fewer if the history is
// shorter), the exercises behind each, and the names that could not be placed.
export function weeklySets(logs, weeks = 4, now = Date.now()) {
  const sets = Object.fromEntries(MUSCLES.map(m => [m.id, 0]));
  const from = Object.fromEntries(MUSCLES.map(m => [m.id, new Map()]));
  const unknown = new Set();
  const times = logs.map(l => +new Date(l.startedAt)).filter(t => t <= now);
  const span = Math.min(weeks, Math.max(1, (now - Math.min(...times)) / (7 * DAY)));
  for (const log of logs) {
    const t = +new Date(log.startedAt);
    if (!(t <= now && t > now - weeks * 7 * DAY)) continue;
    for (const el of log.exerciseLogs || []) {
      const done = (el.sets || []).filter(s => !s.skipped).length;
      if (!done) continue;
      const shares = musclesOf(el.exerciseName || '');
      if (!shares) { unknown.add(el.exerciseName); continue; }
      for (const [m, share] of Object.entries(shares)) {
        sets[m] += done * share / span;
        from[m].set(el.exerciseName, (from[m].get(el.exerciseName) || 0) + done * share / span);
      }
    }
  }
  return {
    list: MUSCLES.map(m => ({
      ...m,
      sets: Math.round(sets[m.id] * 2) / 2,
      exercises: [...from[m.id]].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, sets: Math.round(n * 2) / 2 })),
    })),
    unknown: [...unknown],
  };
}
