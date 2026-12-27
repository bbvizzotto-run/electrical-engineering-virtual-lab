// Supervision of a Worker by heartbeat: any message the Worker posts renews a deadline; when none arrives within `stallMs` the
// Worker is terminated. A loop that never ends inside a Worker cannot be interrupted from inside it (the Worker does not process
// events while it runs), so the watcher lives in the thread that created it. No per-step cost: the FastSim engine already posts
// `progress`, `chunk` and `log` whenever it yields between slices (assets/js/fastsim/sim-worker.js).
// `pause()` / `resume()` suspend the deadline while the Worker is paused by the person (it then posts nothing on purpose).
export function superviseWorker(worker, {stallMs = 5000, onStall, setTimer = setTimeout, clearTimer = clearTimeout, now = () => Date.now()} = {}) {
  if (!(stallMs > 0)) throw new RangeError('stallMs must be positive');
  let timer = null, last = now(), beats = 0, stopped = false, paused = false;
  const arm = () => { clearTimer(timer); timer = null; if (!stopped && !paused) timer = setTimer(fire, stallMs); };
  function fire() {
    timer = null; if (stopped || paused) return;
    stopped = true; worker.removeEventListener('message', beat);
    try { worker.terminate(); } finally { onStall?.({sinceMs: now() - last, beats}); }
  }
  function beat() { last = now(); beats++; arm(); }
  worker.addEventListener('message', beat);
  arm();
  return {
    stop() { stopped = true; clearTimer(timer); timer = null; worker.removeEventListener('message', beat); },
    pause() { paused = true; clearTimer(timer); timer = null; },
    resume() { paused = false; last = now(); arm(); },
    stats: () => ({beats, sinceMs: now() - last}),
  };
}
