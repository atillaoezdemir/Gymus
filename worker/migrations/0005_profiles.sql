-- What a member chose to show the others, besides the leaderboard numbers.
-- A row exists only while they share it; leaving the leaderboard removes it.
CREATE TABLE profiles (
  user_id    TEXT PRIMARY KEY REFERENCES users(id),
  week_start TEXT NOT NULL,
  sets       INTEGER NOT NULL,
  bench      REAL,                 -- estimated one-rep maxes, kg
  squat      REAL,
  deadlift   REAL,
  ohp        REAL,
  programme  TEXT,                 -- JSON: session and exercise names, set counts
  live       TEXT,                 -- JSON while a workout runs
  live_at    TEXT,
  updated_at TEXT NOT NULL
);
