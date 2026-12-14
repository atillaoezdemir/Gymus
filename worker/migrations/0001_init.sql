-- Gymus shared data: Music, Events and the weekly Leaderboard.
-- Workout data never reaches the server; it stays in each phone's IndexedDB.
--
-- Users are created on first request from the e-mail Cloudflare Access
-- verified. The e-mail is never sent to other users: they only see the
-- random id and the display name the user picked.

CREATE TABLE users (
  id         TEXT PRIMARY KEY,                  -- random UUID
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE music_posts (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  title        TEXT NOT NULL,
  artist       TEXT NOT NULL DEFAULT '',
  link         TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL
);
CREATE INDEX music_posts_created ON music_posts (created_at DESC);

CREATE TABLE events (
  id           TEXT PRIMARY KEY,
  creator_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  title        TEXT NOT NULL,
  place        TEXT NOT NULL DEFAULT '',
  starts_at    TEXT NOT NULL,                   -- ISO 8601, UTC
  created_at   TEXT NOT NULL
);
CREATE INDEX events_starts ON events (starts_at);

CREATE TABLE event_rsvps (
  event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('going', 'not_going')),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE leaderboard (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start   TEXT NOT NULL,                   -- Monday, YYYY-MM-DD
  display_name TEXT NOT NULL,
  minutes      INTEGER NOT NULL CHECK (minutes BETWEEN 0 AND 10080),
  workouts     INTEGER NOT NULL CHECK (workouts BETWEEN 0 AND 50),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, week_start)
);
CREATE INDEX leaderboard_week ON leaderboard (week_start, minutes DESC);
