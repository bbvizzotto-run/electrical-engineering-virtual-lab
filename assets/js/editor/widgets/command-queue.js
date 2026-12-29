// Commands of the command widgets, between the user and a simulation step (docs/WIDGETS-CANVAS-PLANO.md, 3.3). Pure, without DOM or engine.
//
// The Worker of a simulation receives messages BETWEEN slices, so several commands can arrive before the next step reads them. Two rules:
//   - LEVEL commands (slider, numeric input, switch): only the latest value per id matters; it is applied at the start of the next step.
//   - EVENT commands (momentary button: press, release): every transition is kept, in order, per id. At most ONE edge per id is applied in
//     each step, so a press and a release that arrive together become two consecutive steps: the pulse lasts one step, never zero.
// Nothing here changes the step of the simulation: commands change only what a step reads. Every applied command is logged with the step
// (and instant) that the engine really applied, which is what a replay (createReplay) feeds back: live and replayed runs see the same.

export const COMMAND_KINDS = Object.freeze(['level', 'event']);

/** Queue of pending commands. `maxEdges`: pending edges kept per id; past it an edge is REFUSED (counted in `refused`), never merged or dropped silently. */
export function createCommandQueue({maxEdges = 1024} = {}) {
  let seq = 0, refused = 0;
  const levels = new Map(), edges = new Map(), skipRelease = new Map(), log = [];
  const check = (id, value) => {
    if (typeof id !== 'string' || !id) throw new TypeError('Comando sem id.');
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`Valor inválido para ${id}.`);
  };
  return {
    /** A new value of a level widget (replaces a pending one). Returns its sequence number. */
    level(id, value) { check(id, value); levels.set(id, {seq: ++seq, value}); return seq; },
    /** A transition of an event widget, kept in order. Returns its sequence number, or 0: a press that does not fit (counted in `refused`; room is kept for its release) or the release of a refused press (dropped, not counted again). */
    edge(id, value) {
      check(id, value);
      const q = edges.get(id) ?? [];
      // A press is accepted only if the queue also has room for ITS release, so a release is never refused for lack of room and a momentary button cannot stay held.
      // The release of a refused press is dropped (it would end a pulse that never began): the queue stays bounded by maxEdges and keeps its alternation.
      if (value !== 0) { if (q.length + 2 > maxEdges) { refused++; skipRelease.set(id, (skipRelease.get(id) ?? 0) + 1); return 0; } }
      else if (skipRelease.get(id) > 0) { skipRelease.set(id, skipRelease.get(id) - 1); return 0; }
      q.push({seq: ++seq, value}); edges.set(id, q);
      return seq;
    },
    /**
     * Commands the engine applies at `step` (instant `t`): the latest pending level of each id, and the oldest pending edge of each id.
     * Ordered by sequence number. Applied commands are appended to the log as {seq, step, t, id, kind, value}.
     */
    take(step, t = null) {
      const out = [];
      for (const [id, c] of levels) out.push({seq: c.seq, step, t, id, kind: 'level', value: c.value});
      levels.clear();
      for (const [id, q] of edges) { if (q.length) { const c = q.shift(); out.push({seq: c.seq, step, t, id, kind: 'event', value: c.value}); } if (!q.length) edges.delete(id); }
      out.sort((a, b) => a.seq - b.seq);
      log.push(...out);
      return out;
    },
    /** Commands still waiting (levels and edges). */
    pending() { let n = levels.size; for (const q of edges.values()) n += q.length; return n; },
    /** Applied commands, in order (a copy). */
    log() { return log.map((c) => ({...c})); },
    /** The applied commands not taken yet, which leave the queue: a run that goes on for hours does not keep them. */
    drainLog() { return log.splice(0); },
    get refused() { return refused; },
    /** Forget pending commands and the log (a restart). */
    reset() { levels.clear(); edges.clear(); skipRelease.clear(); log.length = 0; seq = 0; refused = 0; },
  };
}

/** Replay of a log: `take(step)` gives the commands that were applied at that step, so a replay equals the live run. Steps must not decrease. */
export function createReplay(log) {
  const items = [...log].sort((a, b) => a.step - b.step || a.seq - b.seq);
  let i = 0, last = -Infinity;
  return {
    take(step) {
      if (step < last) throw new RangeError('A reprodução só avança no tempo.');
      last = step;
      while (i < items.length && items[i].step < step) i++;   // commands of steps already passed are not applied late (the caller asks for every step in order)
      const out = [];
      while (i < items.length && items[i].step === step) out.push({...items[i++]});
      return out;
    },
    /** True while commands remain: the engine asks every step, so a replay applies each at the step it had. */
    pending() { return i < items.length ? 1 : 0; },
    get done() { return i >= items.length; },
  };
}

/**
 * Replay of recorded commands [{t, id, kind, value}] by INSTANT (what a saved scenario holds): each one is applied at the first step whose instant is not before
 * `t`. With the time step of the recording that is the very step it had; with another step, the first one after it, and the queue rules still hold (the latest
 * level of an id wins; at most one edge per id in each step, in order). Same interface as the queue for the engine.
 */
export function createTimedReplay(commands) {
  const items = commands.map((c, i) => ({...c, i})).sort((a, b) => a.t - b.t || a.i - b.i), queue = createCommandQueue({maxEdges: Infinity});
  let next = 0;
  return {
    take(step, t) {
      const until = t + 4 * Number.EPSILON * Math.abs(t);
      while (next < items.length && items[next].t <= until) { const c = items[next++]; if (c.kind === 'event') queue.edge(c.id, c.value); else queue.level(c.id, c.value); }
      return queue.take(step, t);
    },
    pending() { return items.length - next + queue.pending(); },
    log: queue.log, drainLog: queue.drainLog,
  };
}
