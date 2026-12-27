// Counter-based PWM channel of the Simulated DSP (docs/C-CONTROLLER-ABI.md). A timer counts 0 -> N (sawtooth) or 0 -> N -> 0 (triangular, up/down); the output is
// high while count < CMP, CMP being the *active* compare register. The program writes the *shadow* register; it reaches the active one at a reload instant (valley,
// peak, both, or at once with `immediate`). Everything is closed form: the instants of the edges are exact, whatever the simulation step.
//   saw:      period Tc = 1/fpwm, one segment per period (the timer resets at its start), reload at the start of every period (valley = peak).
//   triangle: period Tc = 1/fpwm, two segments per period of Tc/2 each: up (starts at the valley, count 0) and down (starts at the peak, count N).
// CMP >= N gives 100 % (always high) and CMP <= 0 gives 0 % (always low). N is `counts` (the resolution in counts of the half period for the triangle).

export const PWM_TYPES = Object.freeze(['saw', 'triangle']);
export const PWM_RELOADS = Object.freeze(['valley', 'peak', 'both', 'immediate']);

export const PWM_QUANTS = ['signal', 'carrier', 'none'];
export function createPwmChannel({fpwm, counts, type = 'saw', reload = 'valley', quant = 'signal'}, id = 'dsp') {
  if (!(fpwm > 0) || !Number.isFinite(fpwm)) throw new Error(`fastsim: ${id}: pwmFreq must be finite and > 0 (got ${fpwm})`);
  if (!Number.isInteger(counts) || counts < 1 || counts > 2 ** 24) throw new Error(`fastsim: ${id}: pwmCounts must be an integer from 1 to ${2 ** 24} (got ${counts})`);
  if (!PWM_TYPES.includes(type)) throw new Error(`fastsim: ${id}: pwmType must be ${PWM_TYPES.join(' or ')} (got ${type})`);
  if (!PWM_QUANTS.includes(quant)) throw new Error(`fastsim: ${id}: pwmQuant must be ${PWM_QUANTS.join(', ')} (got ${quant})`);
  if (!PWM_RELOADS.includes(reload)) throw new Error(`fastsim: ${id}: pwmReload must be ${PWM_RELOADS.join(', ')} (got ${reload})`);
  const N = counts, tri = type === 'triangle', S = tri ? 0.5 / fpwm : 1 / fpwm, imm = reload === 'immediate';
  const eps = 1e-9 * S;
  const ch = {
    N, S, Tc: 1 / fpwm, type, reload, active: 0, shadow: 0, level: 0, time: 0, seg: 0, events: [], ei: 0, built: false,
    /** Writes the shadow register (counts, limited to 0..N; rounded, taken up to the next count of the carrier, or left real: `quant`); `immediate` loads it into the active one at the current time. */
    write(v) {
      const q = quant === 'signal' ? Math.round(v) : quant === 'carrier' ? Math.ceil(v - 1e-9) : v;   // signal: the value is rounded to a count; carrier: the value stays real and the staircase carrier meets it at the next count; none: ideal compare
      const x = Number.isFinite(v) ? Math.min(N, Math.max(0, q)) : 0;
      ch.shadow = x;
      if (imm && x !== ch.active) { ch.active = x; if (ch.built) { rebuild(ch.time); const e = ch.events[0]; if (e && e.t <= ch.time + eps) ch.level = e.level; } }   // the new compare acts at this very instant: the level shows it at once (the edge itself is still reported by the next advance)
    },
    /** Moves the timer to `tEnd`, calling onEdge(t, level) for every change of the raw level in (time, tEnd], in order. */
    advance(tEnd, onEdge) {
      if (!(tEnd > ch.time) && ch.built) return;
      for (;;) {
        if (!ch.built) { if (!imm && reloads(ch.seg)) ch.active = ch.shadow; rebuild(ch.seg * S); ch.built = true; }
        while (ch.ei < ch.events.length && ch.events[ch.ei].t <= tEnd + eps) { const e = ch.events[ch.ei++]; ch.level = e.level; onEdge?.(e.t, e.level); }
        const end = (ch.seg + 1) * S;
        if (end <= tEnd + eps) { ch.seg++; ch.built = false; ch.time = end; continue; }
        ch.time = Math.max(ch.time, tEnd);
        return;
      }
    },
  };
  const up = (n) => !tri || n % 2 === 0;
  const reloads = (n) => reload === 'both' || reload === 'valley' ? (reload === 'both' || up(n)) : reload === 'peak' ? !up(n) || !tri : false;
  /** The changes of the raw level in segment `ch.seg` from `from` on, for the active register. */
  function rebuild(from) {
    const n = ch.seg, ss = n * S, cmp = ch.active, u = up(n), ev = [];
    const x = u ? (from - ss) / S * N : N - (from - ss) / S * N;
    // the level just AFTER `from` (a write that lands exactly on the crossing counts the count already moving away): rising count < CMP, falling count <= CMP
    const now = cmp >= N ? 1 : cmp <= 0 ? 0 : ((u ? x < cmp : x <= cmp) ? 1 : 0);
    if (now !== ch.level) ev.push({t: from, level: now});
    if (cmp > 0 && cmp < N) {
      const tc = ss + (u ? cmp / N : (N - cmp) / N) * S;
      if (tc > from + eps) ev.push({t: tc, level: u ? 0 : 1});
    }
    ch.events = ev; ch.ei = 0;
  }
  return ch;
}
