# Server: Cloudflare Workers + D1 + Access

Music, Events and the Leaderboard are shared through a small Worker
(`worker/index.js`) with a D1 database. Workouts never reach the server.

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

## Local development

```bash
npx wrangler d1 migrations apply gymus --local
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
