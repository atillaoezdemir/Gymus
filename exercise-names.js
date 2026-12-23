// exercise-names.js — common exercise names for suggestions while typing (pure, no DB access).

// Written as they are saved. After "|": other words people type for the same thing.
const LIST = `
Bench Press|barbell bb flat chest
Incline Bench Press|barbell
Decline Bench Press|barbell
Close-Grip Bench Press|triceps
Dumbbell Bench Press|db flat
Incline Dumbbell Press|db bench
Machine Chest Press
Incline Machine Press|chest
Smith Machine Bench Press
Chest Fly|dumbbell flyes
Cable Fly|chest crossover flyes
Pec Deck|chest fly machine butterfly
Push-Up|pushup press
Dip|dips chest triceps
Overhead Press|ohp military shoulder barbell
Seated Dumbbell Shoulder Press|db overhead
Machine Shoulder Press|overhead
Arnold Press|shoulder dumbbell
Push Press|overhead
Landmine Press|shoulder
Lateral Raise|side shoulder dumbbell db
Cable Lateral Raise|side shoulder
Machine Lateral Raise|side shoulder
Front Raise|shoulder
Rear Delt Fly|reverse flyes shoulder
Reverse Pec Deck|rear delt fly
Face Pull|rear delt cable
Upright Row|shoulder
Shrug|traps dumbbell barbell
Pull-Up|pullup back lats
Chin-Up|chinup back biceps
Assisted Pull-Up|pullup machine
Lat Pulldown|back cable pull down
Close-Grip Lat Pulldown|back cable
Straight-Arm Pulldown|lat cable pullover
Barbell Row|bent over bb back
Pendlay Row|barbell back
Dumbbell Row|db one single arm back
Seated Cable Row|back
Chest-Supported Row|back machine dumbbell
T-Bar Row|back
Machine Row|back
Inverted Row|bodyweight back
Dumbbell Pullover|db lat
Back Extension|hyperextension lower
Good Morning|barbell hamstrings
Deadlift|conventional barbell
Sumo Deadlift
Trap Bar Deadlift|hex
Romanian Deadlift|rdl hamstrings
Dumbbell Romanian Deadlift|rdl db
Single-Leg Romanian Deadlift|rdl one
Stiff-Leg Deadlift|hamstrings
Rack Pull|deadlift
Squat|back barbell bb legs
Front Squat|barbell
Goblet Squat|dumbbell
Hack Squat|machine
Smith Machine Squat
Pendulum Squat|machine
Box Squat
Bulgarian Split Squat|bss legs
Split Squat|legs
Lunge|legs
Walking Lunge|legs dumbbell
Reverse Lunge|legs
Step-Up|legs
Leg Press|quads machine
Single-Leg Press|one
Leg Extension|quads machine
Lying Leg Curl|hamstring machine
Seated Leg Curl|hamstring machine
Nordic Curl|hamstring
Glute-Ham Raise|ghr hamstring
Hip Thrust|glute barbell
Glute Bridge|hip
Cable Pull-Through|glute hip
Cable Kickback|glute
Hip Abduction|glute machine abductor
Hip Adduction|machine adductor
Standing Calf Raise|calves
Seated Calf Raise|calves
Leg Press Calf Raise|calves
Biceps Curl|bicep dumbbell arm
Barbell Curl|bb biceps
EZ-Bar Curl|biceps
Dumbbell Curl|db biceps
Incline Dumbbell Curl|db biceps
Hammer Curl|biceps dumbbell
Preacher Curl|biceps
Cable Curl|biceps
Concentration Curl|biceps
Spider Curl|biceps
Reverse Curl|forearm
Wrist Curl|forearm
Triceps Pushdown|tricep cable press down
Rope Pushdown|triceps cable
Overhead Triceps Extension|tricep cable dumbbell
Skull Crusher|triceps lying extension
Triceps Kickback|tricep
Bench Dip|triceps
Plank|core abs
Side Plank|core abs
Crunch|abs core
Cable Crunch|abs core
Machine Crunch|abs core
Decline Sit-Up|situp abs core
Sit-Up|situp abs core
Leg Raise|lying abs core
Hanging Leg Raise|abs core
Hanging Knee Raise|abs core
Russian Twist|abs core obliques
Ab Wheel Rollout|core
Dead Bug|core abs
Bird Dog|core
Pallof Press|core cable
Woodchopper|cable core obliques
Mountain Climber|core
Farmer's Carry|walk grip farmers
Kettlebell Swing|kb hip
Power Clean|olympic
Hang Clean|olympic
Clean and Jerk|olympic
Snatch|olympic
Thruster|squat press
Burpee
Box Jump
Sled Push
`;

export const EXERCISES = LIST.trim().split('\n').map(line => {
  const [name, also = ''] = line.split('|');
  return { name, also };
});

// "Pull-Ups", "pull ups" and "Pull Up" are the same words
export const wordsOf = s => s.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const singular = w => (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const keyOf = s => wordsOf(s).map(singular).join(' ');

const KNOWN = EXERCISES.map(e => keyOf(e.name));
// Does this text name an exercise we know, possibly with a variation around it ("Paused Bench Press")?
export function isKnownExercise(text) {
  const key = ` ${keyOf(text)} `;
  return KNOWN.some(k => key.includes(` ${k} `));
}

// The user's own names come first, so an exercise keeps one spelling.
export function suggestExercises(query, own = [], max = 4) {
  const q = wordsOf(query);
  if (q.join('').length < 2) return [];
  const typed = query.trim().toLowerCase();
  const seen = new Set();
  const hits = [];
  const consider = (name, also, mine) => {
    const id = keyOf(name);
    if (seen.has(id)) return;
    const inName = wordsOf(name), all = [...inName, inName.join(''), ...wordsOf(also)];
    if (!q.every(w => all.some(x => x.startsWith(w) || x.startsWith(singular(w))))) return;
    seen.add(id);
    if (name.toLowerCase() === typed) return;
    const rank = (mine ? 0 : 4)
      + (name.toLowerCase().startsWith(typed) ? 0 : q.every(w => inName.some(x => x.startsWith(w))) ? 1 : 2);
    hits.push({ name, rank, at: hits.length });
  };
  for (const name of own) consider(name, '', true);
  for (const e of EXERCISES) consider(e.name, e.also, false);
  return hits.sort((a, b) => a.rank - b.rank || a.at - b.at).slice(0, max).map(h => h.name);
}
