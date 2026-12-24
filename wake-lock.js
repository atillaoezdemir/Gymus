// wake-lock.js — keeps the screen from locking itself during a workout.
// Pressing the lock button still locks the phone. Where the browser has no
// Screen Wake Lock this does nothing.

// A session forgotten on the screen must not drain the battery: without a touch
// for this long the phone may lock again. The next touch takes the lock back.
const IDLE_MS = 15 * 60_000;

// Returns a function that lets the screen sleep again
export function keepAwake() {
  if (!navigator.wakeLock) return () => {};
  let lock = null, timer = 0, wanted = true, asking = false;

  const release = () => { lock?.release().catch(() => {}); lock = null; };

  async function acquire() {
    if (!wanted || asking || (lock && !lock.released) || document.visibilityState !== 'visible') return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (!wanted) release();
    } catch {
      // Low power mode or a battery saver can refuse; the next touch asks again
    } finally {
      asking = false;
    }
  }
  function touched() {
    clearTimeout(timer);
    timer = setTimeout(release, IDLE_MS);
    acquire();
  }

  // The system drops the lock whenever the app is hidden
  document.addEventListener('visibilitychange', touched);
  document.addEventListener('pointerdown', touched);
  touched();

  return () => {
    wanted = false;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', touched);
    document.removeEventListener('pointerdown', touched);
    release();
  };
}
