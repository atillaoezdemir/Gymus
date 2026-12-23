# Server: Cloudflare Workers + D1 + Access

Music, Events and the Leaderboard are shared through a small Worker
(`worker/index.js`) with a D1 database. Workouts reach the server only for
users who turn on sync (below).

- The Worker serves the app's static files too (`wrangler.jsonc` → `assets`),
  so app and API share one origin. `.assetsignore` keeps everything that is not
  the app out of the upload.
- `/api/*` sits behind Cloudflare Access (e-mail one-time PIN). The Worker
  verifies the Access JWT itself (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) and
  refuses everything without one.
- The app picks its backend at runtime (`social.js`): if `/api/me` answers it
  uses the server; anywhere else (GitHub Pages, `python3 -m http.server`) it
  keeps the shared views on the device.
- Input rules live in `social-rules.js`, used by both the app and the Worker.
- Each user's display name and leaderboard choice are stored on the server
  (`users`), so a new device or an iPhone home-screen app (which has storage
  of its own) picks them up. Lists are cached on the device and shown at once
  while the fresh copy loads; offline they stay readable.
- Admins (`ADMIN_EMAILS` secret) may delete anyone's songs and events.

## Workout sync

Opt-in per user and per device (Settings → Sync). `sync.js` copies; IndexedDB
stays what the app reads.

- Consent is per account, asked once. Another device of theirs starts by
  itself when it has no programme, and asks in one line when it has one. If
  the two programmes differ, the user picks which to keep; workouts merge.
- One document for the programme, one per logged workout, stored as the app's
  JSON in `records`. A device asks for what changed since its cursor, then
  uploads what differs from the fingerprints in its `syncMeta` table.
- Runs on app start, on coming back after 5 minutes, after a workout and after
  an edit. Never during a workout; nothing is sent per set.
- Logged workouts are never deleted by sync. Only the programme can be.
- Conflicts: a device that had synced the document before wins with its edit;
  on a first sync the account wins (after restoring a backup, the backup wins).
- Deleting someone's data is the organiser's job (the app tells people to
  ask). The statements are under "Deleting a member's data".
- D1 on the free plan can restore only the last 7 days, so the in-app JSON
  backup stays worthwhile.

## Deleting a member's data

Run with `npx wrangler d1 execute gymus-eu --remote --command "…"`, with their
address in place of `a@b.c`. Their phones keep their own copy and stop
syncing.

```sql
DELETE FROM records     WHERE user_id = (SELECT id FROM users WHERE email = 'a@b.c');
DELETE FROM music_posts WHERE user_id = (SELECT id FROM users WHERE email = 'a@b.c');
DELETE FROM event_rsvps WHERE user_id = (SELECT id FROM users WHERE email = 'a@b.c');
DELETE FROM events      WHERE creator_id = (SELECT id FROM users WHERE email = 'a@b.c');
DELETE FROM leaderboard WHERE user_id = (SELECT id FROM users WHERE email = 'a@b.c');
UPDATE users SET display_name = '', board_joined = 0, sync_consent_at = NULL,
  sync_epoch = NULL, sync_seq = 0 WHERE email = 'a@b.c';
```

To erase the address too, remove it from the Access policy, then
`DELETE FROM users WHERE email = 'a@b.c'`.

## Local development

```bash
npx wrangler d1 migrations apply gymus-eu --local
npx wrangler dev --port 8788
```

`.dev.vars` (not committed, not deployed) sets `DEV_USER_EMAIL`, which skips
Access locally. Send `X-Dev-User: someone@test.local` to act as another user.

## Schema changes

Add a numbered file to `worker/migrations/`, then apply it with `--local`
and, when deploying, with `--remote`.

## Going live

Pushing `cloudflare` deploys it: `.githooks/pre-push` runs `wrangler deploy` on
exactly the pushed commit, and stops the push if that fails. Once per clone:

```bash
git config core.hooksPath .githooks
npx wrangler login
```

`git push --no-verify` pushes without deploying. Migrations are not applied
automatically; run them with `--remote` before pushing.
