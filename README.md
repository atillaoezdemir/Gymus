# Gymus

**Where gym meets focus.** An offline-first workout tracker for the gym: one thing on screen at a time, so a set can be logged with sweaty hands between reps.

Gymus is a Progressive Web App. Add it to your iPhone home screen from Safari and it behaves like a native app. Your training log lives on the phone and works in airplane mode. Sync and the community pages are optional and only exist on the invite-only hosted copy.

<p align="center">
  <img src="docs/screenshots/01-pre.jpg" width="220" alt="The next session of the cycle">
  <img src="docs/screenshots/03-rest.jpg" width="220" alt="Rest timer during a session">
  <img src="docs/screenshots/10-exercise.jpg" width="220" alt="Progress of one exercise">
</p>

**Live app: <https://gymus.communal-fitness.workers.dev>**

---

## Contents

- [A workout, start to finish](#a-workout-start-to-finish)
- [Programme](#programme)
- [Progress](#progress)
- [Body measurements](#body-measurements)
- [Settings](#settings)
- [Sync and community](#sync-and-community)
- [Your data and privacy](#your-data-and-privacy)
- [Getting started](#getting-started)
- [For developers](#for-developers)

## A workout, start to finish

| Next session | Check-in | Rest | Log the set |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/01-pre.jpg" width="200" alt="Next session"> | <img src="docs/screenshots/02-checkin.jpg" width="200" alt="Check-in question"> | <img src="docs/screenshots/03-rest.jpg" width="200" alt="Rest timer"> | <img src="docs/screenshots/04-entry.jpg" width="200" alt="Set entry"> |

1. **Start.** Gymus shows the next session of your cycle and when you last did it. Start it, or skip it (a skip can be undone for a few seconds).
2. **Check in.** Optional questions about sleep, recovery, joint pain, stress and motivation, each answered on a wheel.
3. **Train.** `Ready` starts a set and `Done` ends it. A table keeps last time beside today, each exercise has its own note, and the rest timer keeps running if the app is closed. The screen stays awake during a workout.
4. **Log.** Reps, weight and effort (RPE, 1–10) on one screen, pre-filled from the matching set last time. Weight 0 means bodyweight.
5. **Adjust.** Skip a set or a whole exercise, add an extra set, switch the order, or tap a logged set to correct it.

| After check-in | Summary |
|:---:|:---:|
| <img src="docs/screenshots/05-after.jpg" width="200" alt="After-session question"> | <img src="docs/screenshots/06-summary.jpg" width="200" alt="Session summary"> |

After the last set, three more optional questions and a free note. The summary then compares each exercise's top set with the last time you did that session.

## Programme

| Menu | Sessions |
|:---:|:---:|
| <img src="docs/screenshots/07-menu.jpg" width="200" alt="Menu"> | <img src="docs/screenshots/08-programme.jpg" width="200" alt="Programme sessions"> |

- **Cycle-based.** A programme is a cycle of sessions (push, pull, legs and so on) that repeats. There are no weekdays to keep up with.
- **Set it up by hand** with name suggestions while you type, or **paste it as text** from a note or an AI assistant. You review the result before it is saved.
- **Edit any time.** When a renamed exercise has history, Gymus asks whether the history follows the new name.
- **Limits:** 30 sessions in a cycle, 20 exercises in a session, 20 sets per exercise; 40 characters for a session name and 50 for an exercise name.

## Progress

| Overview | One exercise | History |
|:---:|:---:|:---:|
| <img src="docs/screenshots/09-overview.jpg" width="220" alt="Progress overview"> | <img src="docs/screenshots/10-exercise.jpg" width="220" alt="Exercise progress"> | <img src="docs/screenshots/11-history.jpg" width="220" alt="Session history"> |

- **Overview:** sets per cycle, a training calendar and monthly averages of your check-ins.
- **Exercises:** top weight, estimated one-rep max, records and recent sets.
- **Compare:** any two measures over time (a lift, sleep, body weight and so on), and whether they tend to move together.
- **History:** every session by cycle, down to each set, where a set can still be corrected.

## Body measurements

<img src="docs/screenshots/12-body.jpg" width="220" alt="Body figure in the Progress view">

Tape measurements and body weight, entered one part at a time or all at once, with a note on where to put the tape.

- **Size** shows the latest numbers on a figure.
- **Progress** colours each part by its change since your own first measurement: blue where it grew, orange where it shrank. Neither counts as better, and no part is compared with a norm or with another part.
- A **body fat estimate** appears once height, neck and waist (and hips, for the female formula) are filled in.

## Settings

<img src="docs/screenshots/13-settings.jpg" width="220" alt="Settings">

- Theme (system, light, dark) and accent colour.
- Effort rating (RPE) on or off.
- Check-in questions before and after a session, each on or off. Turned off, their figures are hidden in Progress; earlier answers are kept.
- Rest reminder: two soft notes after 0:30 to 3:00, while the app is open.
- Which community pages show in the menu.
- Backup and restore.

## Sync and community

These need the hosted copy and an invitation. Without them Gymus is complete on its own.

<img src="docs/screenshots/14-board.jpg" width="220" alt="Leaderboard">

- **Sync** (off until you agree) keeps your programme, workouts and measurements on your account, so they survive a lost or new phone.
- **Leaderboard:** joining shares your name, training time and workout count for the week. A separate switch shares your profile: sets, estimated maxes, programme and live progress. Never your log, check-ins, notes or body data.
- **Events** to plan a session together, and **Music** to recommend songs to train to.
- **Invite a friend** by e-mail request, and sign in with a **passkey** instead of an e-mailed code.

## Your data and privacy

- Everything is stored in your browser (IndexedDB). There are no analytics. With sync off, no workout leaves the phone.
- With sync on, the data is kept in a database in the EU, tied to your e-mail address. Other members cannot see it; whoever runs the server can technically read it. **Settings → Data → Delete server data** removes it.
- The app's libraries and font are loaded from public CDNs on first use and cached for offline use.
- Deleting the home-screen app or clearing Safari's website data deletes what is on the phone. Gymus asks the browser for persistent storage, but **save a backup now and then** (Settings → Backup & restore).

**How session time is measured.** If the app is closed mid-workout and reopened more than an hour later, the gap is not counted towards the session or the rest. Older records with implausible times (sessions over 4 h, sets over 10 min, rests over 15 min) are rebuilt from the set timings in Progress.

## Getting started

1. Open the [live app](https://gymus.communal-fitness.workers.dev) in **Safari** on your iPhone.
2. Tap **Share → Add to Home Screen**.
3. Open Gymus from the home screen, go to **Programme** and set up your cycle.

After the first launch it works offline.

## For developers

No build step: plain HTML and JavaScript modules.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Served this way the app has no server, so sync and the community pages are unavailable. To run it with the API and a local database:

```bash
npx wrangler d1 migrations apply gymus-eu --local
```

```bash
npx wrangler dev
```

[docs/server.md](docs/server.md) covers the server, sign-in, sync and deployment; [docs/design-language.md](docs/design-language.md) the visual rules.

### Stack

| Layer | Choice |
|---|---|
| UI | Vue 3 (CDN global build) |
| Storage | Dexie.js on IndexedDB |
| Charts | Chart.js |
| Offline | `manifest.json` and a hand-written `service-worker.js` |
| Server (optional) | Cloudflare Workers, D1 and Access |

### Project structure

```
index.html          App shell, styles, navigation, error screen
session.js          Session: check-ins, sets, rest, summary
setup.js            Programme set-up and editing, backup restore
programme-text.js   Reads a programme out of pasted text
exercise-names.js   Name suggestions while typing
analytics.js        Progress: overview, exercises, history
compare.js          Progress: compare two measures
chart-kit.js        Shared chart styling
body.js             Body measurements and body fat estimate
body-map.js         The body figure and measuring one part
settings.js         Settings pages
components.js       Wheels, set editor, stopwatch
appearance.js       Theme and accent colour
effort.js           RPE on or off
checkins.js         Check-in questions on or off
pages.js            Community pages in the menu
sound.js            Rest reminder
wake-lock.js        Keeps the screen on in a workout
stats.js            Weekly figures and estimated maxes
db.js               Database schema and access
social.js, social-ui.js, social-rules.js   Server or on-device backend, shared pieces, input rules
leaderboard.js, events.js, music.js        Community pages
invite-view.js      Invite a friend
sync.js, sync-view.js, sync-invite.js, sync-rules.js, share.js   Sync and shared profiles
service-worker.js   Offline cache
worker/             API and database migrations
gymus.md            The original specification (written before there was a server)
```

### Releasing

- Files are served cache-first: bump `CACHE_NAME` in `service-worker.js` with every change, and add new files to its `ASSET_URLS`.
- Pushing `main` deploys, through `.githooks/pre-push` (once per clone: `git config core.hooksPath .githooks` and `npx wrangler login`).
- Database migrations are not applied by the hook: run them with `--remote` before pushing.
