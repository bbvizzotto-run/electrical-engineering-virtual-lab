/**
 * Segment-level simulation of HTTP adaptive streaming (DASH/HLS style) and
 * classic adaptive bitrate (ABR) rules: throughput-based (harmonic mean),
 * buffer-based BBA-0 and BOLA-BASIC; plus the linear QoE metric.
 *
 * Pure ESM without DOM. Units: bitrates and throughput in kbit/s, sizes in
 * kbit, times and buffer levels in seconds. Invalid input throws
 * TypeError/RangeError. See docs/API.md (Streaming adaptativo) and
 * docs/ADAPTIVE-STREAMING.md.
 */

const finitePositive = v => typeof v === 'number' && Number.isFinite(v) && v > 0;

function checkLadder(ladder) {
  if (!Array.isArray(ladder) || ladder.length < 1) throw new TypeError('ladder deve ser um vetor não vazio.');
  for (let i = 0; i < ladder.length; i++) {
    if (!finitePositive(ladder[i])) throw new RangeError('ladder deve conter bitrates positivos.');
    if (i && ladder[i] <= ladder[i - 1]) throw new RangeError('ladder deve ser estritamente crescente.');
  }
}

/**
 * Piecewise-constant throughput trace: values[k] (kbit/s) holds on
 * [k·dt, (k+1)·dt); after the last sample the last value holds forever.
 */
export function checkTrace(trace) {
  if (!trace || !finitePositive(trace.dt) || !Array.isArray(trace.values) && !ArrayBuffer.isView(trace.values) || !trace.values.length) {
    throw new TypeError('trace deve ser {dt > 0, values[]} não vazio.');
  }
  for (const v of trace.values) if (!finitePositive(v)) throw new RangeError('A vazão deve ser positiva.');
  return trace;
}

/** Throughput (kbit/s) at time t. */
export function throughputAt(trace, t) {
  const k = Math.min(trace.values.length - 1, Math.max(0, Math.floor(t / trace.dt + 1e-12)));
  return trace.values[k];
}

/** Time (s) to download `kbits` starting at `start` on a piecewise-constant trace. */
export function downloadTime(trace, start, kbits) {
  checkTrace(trace);
  if (!(start >= 0) || !Number.isFinite(start)) throw new RangeError('start deve ser finito e não negativo.');
  if (!(kbits >= 0) || !Number.isFinite(kbits)) throw new RangeError('kbits deve ser finito e não negativo.');
  let t = start, remaining = kbits;
  const last = trace.values.length - 1;
  while (remaining > 0) {
    const k = Math.floor(t / trace.dt + 1e-12);
    const rate = trace.values[Math.min(k, last)];
    if (k >= last) return t + remaining / rate - start;
    const end = (k + 1) * trace.dt, capacity = rate * (end - t);
    if (capacity >= remaining) return t + remaining / rate - start;
    remaining -= capacity;
    t = end;
  }
  return 0;
}

/** Harmonic mean of the last `window` samples (robust to throughput spikes). */
export function harmonicMean(samples, window = 5) {
  const recent = samples.slice(-window);
  if (!recent.length) return NaN;
  return recent.length / recent.reduce((s, x) => s + 1 / x, 0);
}

/** Highest ladder index whose bitrate is ≤ rate (0 if none). */
export function highestBelow(ladder, rate) {
  let index = 0;
  for (let i = 0; i < ladder.length; i++) if (ladder[i] <= rate) index = i;
  return index;
}

/** Throughput rule: highest bitrate ≤ safety × harmonic mean of the last `window` measured throughputs. */
export function throughputRule({window = 5, safety = 0.9} = {}) {
  return {
    id: 'throughput',
    choose({ladder, throughputs}) {
      if (!throughputs.length) return 0;
      return highestBelow(ladder, safety * harmonicMean(throughputs, window));
    }
  };
}

/**
 * BBA-0 rate map (Huang et al., 2014): R_min for B ≤ reservoir, R_max for
 * B ≥ reservoir + cushion, linear in between.
 */
export function bbaRateMap(buffer, ladder, reservoir, cushion) {
  const min = ladder[0], max = ladder.at(-1);
  if (buffer <= reservoir) return min;
  if (buffer >= reservoir + cushion) return max;
  return min + ((buffer - reservoir) / cushion) * (max - min);
}

/** BBA-0 with the paper's hysteresis: move only when f(B) crosses the neighbouring rates. */
export function bbaRule({reservoirFraction = 0.2, cushionFraction = 0.6} = {}) {
  return {
    id: 'bba',
    choose({ladder, buffer, bufferMax, previous}) {
      const reservoir = reservoirFraction * bufferMax, cushion = cushionFraction * bufferMax;
      const f = bbaRateMap(buffer, ladder, reservoir, cushion);
      if (previous == null) return highestBelow(ladder, f);
      if (buffer <= reservoir) return 0;
      if (buffer >= reservoir + cushion) return ladder.length - 1;
      // R+ / R− are the neighbouring rates of the previous choice (clamped at the ends).
      const plus = ladder[Math.min(previous + 1, ladder.length - 1)], minus = ladder[Math.max(previous - 1, 0)];
      if (f >= plus) {
        let i = 0;
        for (let k = 0; k < ladder.length; k++) if (ladder[k] < f) i = k; // max{R_i : R_i < f}
        return Math.max(i, previous);
      }
      if (f <= minus) {
        for (let k = 0; k < ladder.length; k++) if (ladder[k] > f) return Math.min(k, previous); // min{R_i : R_i > f}
        return previous;
      }
      return previous;
    }
  };
}

/**
 * BOLA-BASIC parameters (Spiteri et al., 2016, as configured in dash.js):
 * utilities u_m = ln(R_m/R_0) + 1, γp = (u_max − 1)/(B_target/B_min − 1),
 * V = B_min/γp; choose argmax_m (V·(u_m + γp) − B)/R_m.
 */
export function bolaParameters(ladder, bufferTarget, bufferMin = Math.min(10, bufferTarget / 2)) {
  checkLadder(ladder);
  if (!(bufferTarget > bufferMin && bufferMin > 0)) throw new RangeError('É preciso 0 < B_min < B_alvo.');
  const utilities = ladder.map(r => Math.log(r / ladder[0]) + 1);
  const gp = ladder.length > 1 ? (utilities.at(-1) - 1) / (bufferTarget / bufferMin - 1) : 1;
  return {utilities, gp, V: bufferMin / gp, bufferMin};
}

export function bolaChoose(ladder, buffer, params) {
  let best = 0, bestScore = -Infinity;
  for (let m = 0; m < ladder.length; m++) {
    const score = (params.V * (params.utilities[m] + params.gp) - buffer) / ladder[m];
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

export function bolaRule() {
  let cache = null;
  return {
    id: 'bola',
    choose({ladder, buffer, bufferMax}) {
      if (!cache || cache.ladder !== ladder || cache.bufferMax !== bufferMax) cache = {ladder, bufferMax, params: bolaParameters(ladder, bufferMax)};
      return bolaChoose(ladder, buffer, cache.params);
    }
  };
}

/**
 * Simulate one session. Segment i is requested when the previous one finishes
 * (after an idle wait if B + τ would exceed bufferMax), downloads at the trace
 * throughput, drains the buffer while playback runs and adds τ seconds when it
 * arrives. Playback starts once the buffer holds `startupBuffer` seconds; a
 * stall lasts until the next segment arrives.
 *
 * options: {ladder, segmentDuration τ, segments N, bufferMax, trace, rule,
 * startupBuffer = τ, latency = 0}
 */
export function simulateSession({ladder, segmentDuration, segments, bufferMax, trace, rule, startupBuffer = segmentDuration, latency = 0}) {
  checkLadder(ladder);
  checkTrace(trace);
  if (!finitePositive(segmentDuration)) throw new RangeError('segmentDuration deve ser positivo.');
  if (!Number.isInteger(segments) || segments < 1) throw new RangeError('segments deve ser inteiro positivo.');
  if (!(bufferMax >= 2 * segmentDuration)) throw new RangeError('bufferMax deve ser ao menos 2τ.');
  if (!(startupBuffer > 0 && startupBuffer <= bufferMax)) throw new RangeError('startupBuffer deve estar em (0, bufferMax].');
  if (!(latency >= 0)) throw new RangeError('latency deve ser não negativa.');
  if (!rule || typeof rule.choose !== 'function') throw new TypeError('rule deve ter choose().');
  const tau = segmentDuration;
  let t = 0, buffer = 0, playing = false, startupDelay = null, rebufferTime = 0, previous = null;
  const throughputs = [], chosen = [], records = [], stalls = [], bufferCurve = [[0, 0]], idle = [];
  for (let i = 0; i < segments; i++) {
    const quality = rule.choose({ladder, buffer, bufferMax, previous, throughputs, segmentDuration: tau, time: t, index: i});
    if (!Number.isInteger(quality) || quality < 0 || quality >= ladder.length) throw new RangeError('rule.choose devolveu índice inválido.');
    const size = ladder[quality] * tau;
    const d = latency + downloadTime(trace, t + latency, size);
    if (playing) {
      if (buffer >= d) {
        bufferCurve.push([t + d, buffer - d]);
        buffer -= d;
      } else {
        bufferCurve.push([t + buffer, 0], [t + d, 0]);
        stalls.push([t + buffer, t + d]);
        rebufferTime += d - buffer;
        buffer = 0;
      }
    } else bufferCurve.push([t + d, buffer]);
    const start = t;
    t += d;
    buffer += tau;
    bufferCurve.push([t, buffer]);
    throughputs.push(size / d);
    chosen.push(quality);
    records.push({index: i, quality, bitrate: ladder[quality], start, end: t, download: d, throughput: size / d, buffer});
    if (!playing && buffer >= startupBuffer - 1e-12) { playing = true; startupDelay = t; }
    if (playing && buffer > bufferMax - tau) {
      const wait = buffer - (bufferMax - tau);
      idle.push([t, t + wait]);
      t += wait;
      buffer -= wait;
      bufferCurve.push([t, buffer]);
    }
    previous = quality;
  }
  if (!playing) { playing = true; startupDelay = t; }
  bufferCurve.push([t + buffer, 0]);
  const bitrates = chosen.map(q => ladder[q]);
  let switches = 0, switchMagnitude = 0;
  for (let i = 1; i < bitrates.length; i++) if (bitrates[i] !== bitrates[i - 1]) { switches++; switchMagnitude += Math.abs(bitrates[i] - bitrates[i - 1]); }
  return {
    rule: rule.id ?? 'custom',
    records, chosen, bitrates, throughputs, bufferCurve, stalls, idle,
    startupDelay, rebufferTime, rebufferEvents: stalls.length,
    averageBitrate: bitrates.reduce((a, b) => a + b, 0) / bitrates.length,
    switches, switchMagnitude,
    downloadEnd: t, playbackEnd: t + buffer
  };
}

/**
 * Linear QoE (Yin et al., 2015): Σ q(R_k) − λ Σ |q(R_{k+1}) − q(R_k)| − μ T_rebuf − μ_s T_startup,
 * with q(R) = R in Mbit/s. Returns the components and the per-segment mean.
 */
export function qoeLinear(session, {lambda = 1, mu, muStartup} = {}) {
  const q = session.bitrates.map(r => r / 1000);
  const maxQ = Math.max(...q);
  const m = mu ?? maxQ, ms = muStartup ?? m;
  const quality = q.reduce((a, b) => a + b, 0);
  let smoothness = 0;
  for (let i = 1; i < q.length; i++) smoothness += Math.abs(q[i] - q[i - 1]);
  const total = quality - lambda * smoothness - m * session.rebufferTime - ms * session.startupDelay;
  return {quality, smoothness: lambda * smoothness, rebuffer: m * session.rebufferTime, startup: ms * session.startupDelay, total, perSegment: total / q.length, mu: m, muStartup: ms, lambda};
}
