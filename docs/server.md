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
  uses the server; anywhere else (e.g. `python3 -m http.server`) it
  keeps the shared views on the device.
- Input rules live in `social-rules.js`, used by both the app and the Worker.
- Each user's display name and leaderboard choice are stored on the server
  (`users`), so a new device or an iPhone home-screen app (which has storage
  of its own) picks them up. Lists are cached on the device and shown at once
  while the fresh copy loads; offline they stay readable.
- Admins (`ADMIN_EMAILS` secret) may delete anyone's songs and events.

## Invites

Settings → Profile → Invite a friend. A member sends a friend's e-mail
address; admins (`ADMIN_EMAILS`) see the request there, add the address to the
Access policy by hand and tap "Added". The table never grants access by
itself. At most five requests of one member wait at a time.

Before the first deploy with this: `npx wrangler d1 migrations apply gymus-eu
--remote`.

## Shared profiles

Joining the leaderboard shares name, training time and workout count. A second,
separate switch ("Share my profile") adds sets this week, estimated one-rep
maxes (Epley, last 12 weeks, four basic lifts matched by exercise name), the
programme's session and exercise names, and, during a workout, how many
exercises are left. One request per change of that number; a workout is shown
as running for at most three hours after its last news. Stopping, leaving the
board and deleting server data all remove the row (`profiles`).

Before the first deploy with this: apply migration 0005 with `--remote`.

## Workout sync

Opt-in per user and per device (Settings → Sync). `sync.js` copies; IndexedDB
stays what the app reads.

- Consent is per account, asked once. Another device of theirs starts by
  itself when it has no programme, and asks in one line when it has one. If
  the two programmes differ, the user picks which to keep; workouts merge.
- One document for the programme, one per logged workout, one per day of
  body measurements, stored as the app's
  JSON in `records`. A device asks for what changed since its cursor, then
  uploads what differs from the fingerprints in its `syncMeta` table.
- Runs on app start, on coming back after 5 minutes, after a workout and after
  an edit. Never during a workout; nothing is sent per set.
- Logged workouts are never deleted by sync. The programme and body
  measurements can be.
- Body measurements travel as one document per day (`measure:YYYY-MM-DD`).
  They are only sent to a phone that asks with `v=2`: an older version would
  take them for workouts.
- Conflicts: a device that had synced the document before wins with its edit;
  on a first sync the account wins (after restoring a backup, the backup wins).
- Settings → Data → Delete server data removes everything but the e-mail row.
  To erase that too, remove the person from the Access policy, then
  `DELETE FROM users WHERE email = '…'`.
- D1 on the free plan can restore only the last 7 days, so the in-app JSON
  backup stays worthwhile.

## Passkeys

Turned on in the dashboard (Zero Trust → Integrations → Identity providers →
Passkeys, and allowed on the "gymus" application; keep One-time PIN). People
enrol on the Access sign-in page; Settings → Passkey signs them out and back to
it through `/api/passkey`.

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

Pushing `main` deploys it: `.githooks/pre-push` runs `wrangler deploy` on
exactly the pushed commit, and stops the push if that fails. Once per clone:

```bash
git config core.hooksPath .githooks
npx wrangler login
```

`git push --no-verify` pushes without deploying. Migrations are not applied
automatically; run them with `--remote` before pushing.
