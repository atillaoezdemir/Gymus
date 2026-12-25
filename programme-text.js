// programme-text.js — reads a training programme out of pasted text (pure, no DB access).
// Works on what AI assistants and notes apps usually produce: headed lists,
// markdown, tables, and "name / sets below it". Only session names, exercise
// names and set counts are kept, because that is all a programme stores.

import { isKnownExercise } from './exercise-names.js';

export const AI_PROMPT = `Write my training programme as plain text in exactly this format, with no other text, tables or notes:

Day 1: Push
Bench Press 4x8
Lateral Raise 3x12

Day 2: Pull
Lat Pulldown 4x10

One line per exercise: name, then sets x reps. Leave out warm-ups and rest days, and write each training day once.

My goal, days per week and equipment: `;

const MAX_SESSIONS = 30, MAX_SETS = 20, DEFAULT_SETS = 3;
const MAX_EXERCISES = 20, MAX_SESSION_NAME = 40, MAX_EXERCISE_NAME = 50;

const DAY_WORD = 'day|session|workout|training|tag|einheit|gün|antrenman';
const WEEKDAY = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar';
// "Day 1", "Workout A", "Monday" at the start of a line
const DAY_PREFIX = new RegExp(`^(?:(?:${DAY_WORD})\\s*(?:\\d{1,2}|[a-h])|\\d{1,2}\\.\\s*(?:tag|gün)|(?:${WEEKDAY}))(?![\\p{L}\\p{N}])`, 'iu');
// "Push Day", "Upper A", "Full Body"
const DAY_NAME = /^(?:[\p{L}&/+, -]+\s(?:day|workout|session)(?:\s(?:\d|[a-h]))?|(?:push|pull|legs?|upper|lower|full)(?:[\s-]body)?(?:\s(?:\d|[a-h]))?)(?:\s*[(:–—-].*)?$/iu;

const SETS_WORD = '(?:working\\s+|work\\s+)?(?:sets?|sätze|satz)';
const REPS = '(?:\\d{1,3}(?:\\s*(?:-|–|—|to|\\/|,)\\s*\\d{1,3})*\\+?|amrap|max|failure|f)';
const UNIT = '(?:\\s*(?:reps?|wdh|tekrar|sec(?:ond)?s?|s|min(?:ute)?s?|m)(?![\\p{L}]))?(?:\\s*(?:each|per)\\s+(?:side|leg|arm))?';
const SETS_PATTERNS = [
  // "Sets: 4"
  new RegExp(`(?<![\\p{L}\\p{N}])${SETS_WORD}\\s*[:=]\\s*(\\d{1,2})(?:\\s*[-–]\\s*\\d{1,2})?(?:\\s*[x×*]\\s*${REPS}${UNIT})?`, 'iu'),
  // "4 sets", "3-4 sets of 8-12 reps"
  new RegExp(`(?<![\\p{L}\\p{N}])(\\d{1,2})(?:\\s*[-–]\\s*\\d{1,2})?\\s*${SETS_WORD}(?![\\p{L}])(?:\\s*(?:of|x|×|à|,|-|–)?\\s*${REPS}${UNIT})?`, 'iu'),
  // "4x8", "3 × 8–12", "3 x AMRAP"
  new RegExp(`(?<![\\p{L}\\p{N}.])(\\d{1,2})(?:\\s*[-–]\\s*\\d{1,2})?\\s*[x×*]\\s*${REPS}${UNIT}`, 'iu'),
];

// Lines that describe an exercise or the plan, never name one
const DETAIL = /^(?:reps?|rest|tempo|rpe|rir|weight|load|intensity|notes?|focus|duration|time|target|muscles?|wdh|pause|dinlenme|tekrar)\b.{0,3}[:=\d]/iu;
const IGNORED = /^(?:warm|cool|rest\b|stretch|mobility|cardio|main (?:lifts?|work)|accessor|superset|optional)/iu;
// Everything under one of these is advice, up to the next session
const ADVICE = /^(?:(?:general |training |important |key |some )?(?:notes?|tips?|guidelines?|rules)|progress|how to|nutrition|recovery|deload|why |schedule|weekly (?:schedule|split|overview))/iu;

const clampSets = n => Math.min(MAX_SETS, Math.max(1, n));

function findSets(text) {
  for (const re of SETS_PATTERNS) {
    const m = re.exec(text);
    if (m) return { sets: clampSets(+m[1]), before: text.slice(0, m.index), after: text.slice(m.index + m[0].length) };
  }
  return null;
}

// Drops loads and leftover punctuation around a name
function cleanName(s) {
  let out = s.replace(/\s+/g, ' ').trim(), prev;
  do {
    prev = out;
    out = out
      .replace(/(?:@\s*)?\d+(?:[.,]\d+)?\s*(?:kg|lbs?|%)\s*$/iu, '')
      .replace(/\s\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*reps?(?:\s*[x×*])?\s*$/iu, '')
      .replace(/^[\s:;,.|@=)\]–—-]+|[\s:;,.|@=([–—-]+$/gu, '')
      .trim();
  } while (out !== prev);
  return out;
}

// "Day 1 – Monday: Push" → "Push"; a bare "Day 1" stays as it is
function sessionName(text) {
  let name = cleanName(text);
  for (let m; (m = DAY_PREFIX.exec(name));) {
    const rest = cleanName(name.slice(m[0].length).replace(/^\s*\(([^)]*)\)$/, '$1'));
    if (!rest) break;
    name = rest;
  }
  return name;
}

const isDivider = s => /^[\s|:+=_*–—-]*$/.test(s);

// ── Lines → { text, sets, bullet, level, strong } ───────────────────────────
function readLines(input) {
  const items = [];
  let table = null;      // column positions while inside a table
  let tableDay = '';

  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    let line = raw.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b-\u200d\ufe0f\u20e3]/g, '');
    const isRow = /^\s*\|.*\|/.test(line) || line.trim().includes('\t');
    if (!isRow) table = null;
    if (isDivider(line)) continue;

    if (isRow) {
      const cells = line.trim().replace(/^\||\|$/g, '').split(line.includes('\t') && !/^\s*\|/.test(line) ? '\t' : '|')
        .map(c => c.replace(/[*_`]/g, '').trim());
      const col = re => cells.findIndex(c => re.test(c));
      const nameCol = col(/^(?:exercises?|movements?|lifts?|übung(?:en)?|egzersiz|hareket)$/iu);
      if (nameCol !== -1) {
        table = { name: nameCol, sets: col(/^(?:sets?|sätze)\b/iu), day: col(/^(?:day|session|workout|tag|gün)$/iu) };
        tableDay = '';
        continue;
      }
      if (table) {
        const day = table.day !== -1 ? cells[table.day] : '';
        if (day && day !== tableDay) { tableDay = day; items.push({ text: day, sets: null, day: true }); }
        const cell = table.sets !== -1 ? cells[table.sets] || '' : cells.filter((_, i) => i !== table.name).join(' ');
        const n = findSets(cell)?.sets ?? (/^\d{1,2}(?!\d)/.test(cell) && table.sets !== -1 ? clampSets(parseInt(cell, 10)) : null);
        const name = cleanName(cells[table.name] || '');
        if (name) items.push({ text: name, sets: n, bullet: true });
        continue;
      }
      line = cells.filter(Boolean).join(' ');
    }

    let text = line.trim().replace(/^>\s*/, '');
    const level = /^(#{1,6})\s/.exec(text)?.[1].length || 0;
    text = text.slice(level).trim();
    const marker = /^(?:[-*•‣◦▪●○–—+]\s+|\(?\d{1,2}[.)]\s+(?!(?:tag|gün)\b)|[a-h]\d?[.)]\s+)/iu.exec(text)?.[0] || '';
    text = text.slice(marker.length).replace(/^\[[ x]\]\s*/i, '');
    const strong = /^(\*\*|__).+\1:?$/.test(text) && !text.slice(2, -3).includes('**');
    text = text.replace(/\*\*|__|`/g, '').replace(/^[\p{Extended_Pictographic}\s]+/u, '').trim();
    if (!text || DETAIL.test(text)) continue;

    // "Set 1: 80 kg x 8" lines count up the exercise above them
    const nth = /^set\s*(\d{1,2})\b/iu.exec(text);
    const last = items[items.length - 1];
    if (nth) {
      if (last && !last.day && (last.sets == null || last.counted)) { last.sets = clampSets(+nth[1]); last.counted = true; }
      continue;
    }

    if (DAY_PREFIX.test(text)) { items.push({ text, sets: null, level, day: true }); continue; }

    const found = findSets(text);
    if (found) {
      const name = cleanName(found.before) || cleanName(found.after.replace(/^\s*(?:of|x|×)\s+/i, ''));
      if (name && /\p{L}{2}/u.test(name) && !(/^\(/.test(found.after.trim()) && !cleanName(found.before))) {
        items.push({ text: name, sets: found.sets, bullet: !!marker });
      } else if (last && last.sets == null && !last.day) {
        last.sets = found.sets;       // the sets stand on their own line, below the name
      }
      continue;
    }
    items.push({ text, sets: null, bullet: !!marker, level, strong, day: DAY_NAME.test(text) && !isKnownExercise(text) });
  }
  return items;
}

// ── Items → sessions ─────────────────────────────────────────────────────────
function build(items, startsSession) {
  const sessions = [];
  const skipped = [];
  let firstWeekOnly = false, advice = false, current = null;
  const anySets = items.some(i => i.sets != null);
  const open = name => { current = { name, exercises: [] }; sessions.push(current); };

  for (const item of items) {
    const { text } = item;
    if (item.sets == null) {
      // The cycle repeats by itself, so the first week is the programme
      const week = /^(?:week|woche|hafta)\s*(\d+)/iu.exec(text);
      if (week) {
        if (+week[1] > 1 && sessions.some(s => s.exercises.length)) { firstWeekOnly = true; break; }
        continue;
      }
      if (startsSession(item)) {
        advice = !item.day && ADVICE.test(text);
        if (!advice && !IGNORED.test(text)) open(sessionName(text));
        continue;
      }
      if (ADVICE.test(text)) { advice = true; continue; }
      if (advice || IGNORED.test(text) || item.level || item.strong) continue;
      const short = text.split(/\s+/).length <= 7 && !/[.!?]$/.test(text);
      const isExercise = short && (isKnownExercise(text) || (!anySets && item.bullet));
      if (!isExercise) { if (current && item.bullet) skipped.push(text); continue; }
    } else if (advice) continue;

    if (!current) open('');
    // Without a set count the line may still carry a remark: "Plank – 60 s"
    const name = item.sets == null ? cleanName(text.split(/\s[–—-]\s|:\s/)[0]) : text;
    current.exercises.push({ name, sets: item.sets ?? DEFAULT_SETS, assumed: item.sets == null });
  }
  return { sessions: sessions.filter(s => s.exercises.length), skipped, firstWeekOnly };
}

// → { sessions: [{ name, exercises: [{ name, sets, assumed }] }], skipped: [text], firstWeekOnly }
export function parseProgramme(input) {
  const items = readLines(input);

  // Named days split the text when there are any; headings between them ("Chest",
  // "Accessories") are then only sub-headings, unless they sit at the same level.
  const levels = new Set(items.filter(i => i.day && i.level).map(i => i.level));
  let out = build(items, i => i.day || (i.level > 0 && levels.has(i.level)));
  if (!out.sessions.some(s => s.name)) {
    out = build(items, i => i.sets == null && !i.bullet && !isKnownExercise(i.text)
      && (i.level > 0 || i.strong || /:$/.test(i.text) || i.text.split(/\s+/).length <= 5) && !/[.!?]$/.test(i.text));
  }
  out.sessions = out.sessions.slice(0, MAX_SESSIONS);
  out.sessions.forEach((s, i) => {
    s.name = s.name.slice(0, MAX_SESSION_NAME).trim() || `Session ${i + 1}`;
    for (const e of s.exercises.splice(MAX_EXERCISES)) out.skipped.push(e.name);   // listed for the user to see
    for (const e of s.exercises) e.name = e.name.slice(0, MAX_EXERCISE_NAME).trim();
  });
  return out;
}
