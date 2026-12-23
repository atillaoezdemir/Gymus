-- A member asks for a friend to be let in; an admin adds the address to the
-- Access list by hand and marks the request. Nothing here grants access.
CREATE TABLE invites (
  id           TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id),
  email        TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'waiting',   -- waiting | added | declined
  created_at   TEXT NOT NULL,
  UNIQUE (requester_id, email)
);
