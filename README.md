# Gymus

**Where gym meets focus.** An offline-capable, distraction-free session tracker for the gym. 100% local storage, zero server communication, and absolute data privacy. 🤸‍♂️

Gymus is a Progressive Web App built for one person and one phone. Add it to your iOS home screen from Safari and it behaves like a native app: it works in airplane mode, keeps your data on the device, and shows you one thing at a time so you can log a set with sweaty hands between reps.

<p align="center">
  <img src="docs/screenshots/01-pre-session.jpg" width="220" alt="Pre-session screen showing the next workout of the cycle">
  <img src="docs/screenshots/03-rest.jpg" width="220" alt="Active session during a rest, with the exercise stepper and set table">
  <img src="docs/screenshots/10-exercise-progress.jpg" width="220" alt="Exercise progress with top weight, estimated one-rep max and records">
</p>

---

## Features

- **Cycle-based programmes.** Define a cycle of sessions (push, pull, legs and so on). Gymus always knows which session is next and when you last did it.
- **Focused set entry.** Reps, weight and RPE sit on one screen with sliding wheels, pre-filled from the matching set last time.
- **Session and rest timers.** The rest timer runs between sets and survives the app being closed or reloaded.
- **Per-exercise notes** carry over to the next time you do that session.
- **Before-and-after check-ins.** Sleep, recovery, pain, stress and motivation before training; session RPE, performance and enjoyment afterwards, followed by a free-text note.
- **Progress.** Cycle totals, a training calendar and monthly check-in averages, plus per-exercise top weight, estimated 1RM, records and a full session history.
- **Offline first.** A service worker caches every asset; the app works without a network.
- **Optional sync.** On the invite-only Cloudflare copy, you can turn on sync in **Settings → Sync** to keep your programme and workouts on your account. It is off until you agree to it.
- **Backup.** Export all data as JSON and import it again on another device.

## UI & UX

The interface is designed for use mid-workout: a warm off-white palette with muted sage accents, large type, touch targets of at least 52 px, and short transitions. At any moment only one thing asks for your attention.

### 1. Start the session

| Next session | Before check-in |
|:---:|:---:|
| <img src="docs/screenshots/01-pre-session.jpg" width="260" alt="Pre-session"> | <img src="docs/screenshots/02-check-in.jpg" width="260" alt="Before-session check-in"> |
| The next session of the cycle, its exercises and when you last did it. Start it or skip it. | Six quick questions about sleep, recovery, pain, stress and motivation, each answered on a wheel. |

### 2. Train and log the set

| Rest | Log the set |
|:---:|:---:|
| <img src="docs/screenshots/03-rest.jpg" width="260" alt="Rest timer during a session"> | <img src="docs/screenshots/04-set-entry.jpg" width="260" alt="Reps, weight and RPE entry"> |
| The stepper shows the whole session, while the table keeps last time beside today. Tap an exercise step to switch order. | Reps, weight and RPE are adjusted together on sliding wheels, with the matching set from last time underneath. |

### 3. Wrap up

| After check-in | Session notes |
|:---:|:---:|
| <img src="docs/screenshots/05-after-check-in.jpg" width="260" alt="After-session check-in"> | <img src="docs/screenshots/06-notes.jpg" width="260" alt="Session notes"> |
| Rate the whole session, your performance and how much you enjoyed it. | Add a free-text note, then save and finish. |

### 4. Programme and navigation

| Programme | Menu |
|:---:|:---:|
| <img src="docs/screenshots/08-programme.jpg" width="260" alt="Programme sessions"> | <img src="docs/screenshots/07-menu.jpg" width="260" alt="Push menu"> |
| Edit the sessions in your cycle or add another one. | Swipe or tap to push the page aside and reveal the other pages and Settings. |

### 5. Track progress

| Overview | Exercise progress | History |
|:---:|:---:|:---:|
| <img src="docs/screenshots/09-progress-overview.jpg" width="220" alt="Progress overview"> | <img src="docs/screenshots/10-exercise-progress.jpg" width="220" alt="Exercise progress"> | <img src="docs/screenshots/11-history.jpg" width="220" alt="Session history"> |
| Sets per cycle, a training calendar and how sessions felt. | Top weight, estimated 1RM, records and recent sets for one exercise. | Every session grouped by cycle, expandable down to each set. |

## Getting started

**Live app: <https://gymus.communal-fitness.workers.dev>**

1. Open the link above in **Safari** on your iPhone.
2. Tap **Share → Add to Home Screen**.
3. Launch Gymus from the home screen, go to **Programme** and create your cycle.

After the first launch the app works fully offline.

## For developers

### Running locally

The app is plain HTML and JavaScript, so you don't need to install or build anything. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Service workers need `localhost` or HTTPS, so opening `index.html` directly from disk will not enable offline mode.

## Tech stack

| Layer | Choice |
|---|---|
| UI | Vue 3 (CDN global build, no bundler) |
| Storage | Dexie.js on IndexedDB |
| Charts | Chart.js |
| Offline | `manifest.json` + hand-written `service-worker.js` |
| Font | Inter |

## Project structure

```
index.html          App shell, styles, root component and navigation
session.js          Pre-session, active session, set entry and check-in
setup.js            Cycle configuration, editing and JSON import/export
programme-text.js   Reads a programme out of pasted text
exercise-names.js   Exercise list and suggestions while typing
analytics.js        Progress overview, exercise progress and history
components.js       Drum picker, set indicator, stopwatch
db.js               Dexie schema and data access
service-worker.js   Offline cache (bump CACHE_NAME on every release)
manifest.json       PWA manifest
gymus.md            Full product specification
docs/screenshots/   Images used in this README
```

## Data and privacy

- Everything is stored in IndexedDB in your browser. There are no analytics. Unless you turn on sync (Cloudflare copy only), no workout leaves your device.
- On startup Gymus asks the browser for persistent storage so iOS is less likely to evict your data.
- Deleting the home-screen app or clearing Safari website data deletes your history. **Export a JSON backup regularly** from **Settings → Backup & restore**.

### How session time is measured

If the app is closed mid-workout and reopened more than an hour later, that gap is not counted toward the session duration or the rest, and the rest timer starts again. Sessions recorded before this rule existed may contain gaps of several days; the Progress screens recognise implausible values (sessions over 4 h, sets over 10 min, rests over 15 min). For those it rebuilds the duration from the set timings, so old records no longer distort the charts.

## Releasing an update

Assets are served cache-first. After changing any file, bump `CACHE_NAME` in `service-worker.js` (for example `gym-v0.8.3` → `gym-v0.8.4`) so installed copies pick up the new version.
