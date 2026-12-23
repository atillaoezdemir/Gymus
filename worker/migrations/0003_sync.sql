-- Workout sync, only for users who turned it on (sync_epoch IS NOT NULL).
--
-- One row per document: the programme (id 'programme') and one per logged
-- workout (id 'log:<startedAt>'). The app's JSON is stored as it is; the
-- server never reads inside it. seq counts a user's changes, so a device asks
-- only for what is newer than the last thing it saw.

ALTER TABLE users ADD COLUMN sync_consent_at TEXT;
ALTER TABLE users ADD COLUMN sync_epoch TEXT;            -- new on every opt-in
ALTER TABLE users ADD COLUMN sync_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE records (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id      TEXT NOT NULL,
  data    TEXT NOT NULL,                  -- JSON; '' once deleted
  deleted INTEGER NOT NULL DEFAULT 0,
  seq     INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) WITHOUT ROWID;
CREATE INDEX records_seq ON records (user_id, seq);
