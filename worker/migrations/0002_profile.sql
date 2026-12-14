-- The display name and the leaderboard choice belong to the user, not to one
-- device: an iPhone home-screen app has storage of its own, apart from Safari.

ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN board_joined INTEGER NOT NULL DEFAULT 0;

-- Carry over what is already there: the latest name each user posted with,
-- and joined for anyone who has a leaderboard row
UPDATE users SET display_name = COALESCE((
  SELECT display_name FROM (
    SELECT user_id, display_name, created_at AS at FROM music_posts
    UNION ALL SELECT creator_id, display_name, created_at FROM events
    UNION ALL SELECT user_id, display_name, updated_at FROM leaderboard
  ) n WHERE n.user_id = users.id ORDER BY at DESC LIMIT 1
), '');
UPDATE users SET board_joined = 1 WHERE id IN (SELECT user_id FROM leaderboard);
