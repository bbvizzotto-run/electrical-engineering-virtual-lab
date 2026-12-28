/**
 * Adaptive video streaming experiment: network throughput traces, bitrate
 * ladders and a side-by-side comparison of three ABR rules (throughput-based,
 * BBA-0 and BOLA-BASIC) with the linear QoE. Pure ESM without DOM.
 * Equations, assumptions and limits: docs/ADAPTIVE-STREAMING.md.
 */
import {simulateSession, throughputRule, bbaRule, bolaRule, qoeLinear} from '../../../assets/js/core/adaptive-streaming.js';
import {mulberry32} from '../../../assets/js/core/random.js';

export const TRACES = Object.freeze(['constant', 'drop', 'oscillating', 'mobile']);
export const LADDERS = Object.freeze({
  // kbit/s; the "typical" ladder follows the bitrates commonly used in ABR studies (Pensieve/DASH datasets).
  typical: Object.freeze([300, 750, 1200, 1850, 2850, 4300]),
  gapped: Object.freeze([400, 4500, 8000]),
  fine: Object.freeze([250, 500, 800, 1100, 1500, 2000, 2600, 3400, 4300, 5800])
});
export const RULES = Object.freeze(['throughput', 'bba', 'bola']);
export const SEGMENT_DURATIONS = Object.freeze([2, 4, 6]);

export const bounds = Object.freeze({
  meanMbps: [0.3, 20],
  bufferMax: [8, 120],
  duration: [60, 600],
  seed: [1, 2147483647],
  traceStep: 1
});

export const presets = Object.freeze({
  drop: Object.freeze({trace: 'drop', meanMbps: 3, ladder: 'typical', segmentDuration: 4, bufferMax: 30, duration: 240, seed: 2026}),
  oscillating: Object.freeze({trace: 'oscillating', meanMbps: 3, ladder: 'typical', segmentDuration: 4, bufferMax: 30, duration: 240, seed: 2026}),
  smallBuffer: Object.freeze({trace: 'mobile', meanMbps: 2.5, ladder: 'typical', segmentDuration: 4, bufferMax: 10, duration: 240, seed: 2026}),
  gapped: Object.freeze({trace: 'mobile', meanMbps: 3, ladder: 'gapped', segmentDuration: 4, bufferMax: 30, duration: 240, seed: 2026}),
  mobile: Object.freeze({trace: 'mobile', meanMbps: 3, ladder: 'typical', segmentDuration: 4, bufferMax: 30, duration: 240, seed: 7})
});
export const defaults = presets.drop;

function fail(code) {
  const error = new RangeError(code);
  error.code = code;
  throw error;
}

const inRange = (v, [a, b]) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;

export function validate(input = defaults) {
  if (!input || !TRACES.includes(input.trace)) fail('TRACE');
  if (!inRange(input.meanMbps, bounds.meanMbps)) fail('MEAN');
  if (!Object.hasOwn(LADDERS, input.ladder)) fail('LADDER');
  if (!SEGMENT_DURATIONS.includes(input.segmentDuration)) fail('SEGMENT');
  if (!inRange(input.bufferMax, bounds.bufferMax) || input.bufferMax < 2 * input.segmentDuration) fail('BUFFER');
  if (!Number.isInteger(input.duration) || !inRange(input.duration, bounds.duration)) fail('DURATION');
  if (!Number.isInteger(input.seed) || !inRange(input.seed, bounds.seed)) fail('SEED');
  return {...input};
}

/**
 * State of the page in an address (assets/js/app-state.js): the input, the rules shown in the timeline and the chosen
 * experiment, '' for none. Throws as `validate`.
 */
export function checkState(state) {
  const {trace, meanMbps, ladder, segmentDuration, bufferMax, duration, seed} = validate(state);
  if (!Array.isArray(state.show)) fail('RULES');
  return {
    trace, meanMbps, ladder, segmentDuration, bufferMax, duration, seed,
    show: RULES.filter(id => state.show.includes(id)), preset: typeof state.preset === 'string' && Object.hasOwn(presets, state.preset) ? state.preset : ''
  };
}

/**
 * Throughput trace (kbit/s, 1 s steps) long enough for any session (3× the
 * video duration plus margin, since stalls stretch wall-clock time).
 * - constant: mean.
 * - drop: 2× mean until 60 s, 0.4× mean until 140 s, then 2× mean.
 * - oscillating: square wave 1.6× / 0.4× mean with a 24 s period.
 * - mobile: log-normal AR(1) around the mean (ρ = 0.9, σ = 0.35 per step) with
 *   occasional 5 s outages at 15 % of the mean; normalized to the requested mean.
 */
export function makeTrace(kind, meanMbps, seed = 1, seconds = 600) {
  if (!TRACES.includes(kind)) fail('TRACE');
  const mean = meanMbps * 1000, n = Math.ceil(seconds), values = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    if (kind === 'constant') values[k] = mean;
    else if (kind === 'drop') values[k] = k < 60 || k >= 140 ? 2 * mean : 0.4 * mean;
    else if (kind === 'oscillating') values[k] = Math.floor(k / 12) % 2 === 0 ? 1.6 * mean : 0.4 * mean;
  }
  if (kind === 'mobile') {
    const random = mulberry32(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const rho = 0.9, sigma = 0.35;
    let x = 0, outage = 0;
    for (let k = 0; k < n; k++) {
      x = rho * x + sigma * Math.sqrt(1 - rho * rho) * gauss() * 2.2;
      if (outage === 0 && random() < 0.008) outage = 5;
      values[k] = Math.exp(x) * (outage > 0 ? 0.15 : 1);
      if (outage > 0) outage--;
    }
    const m = values.reduce((a, b) => a + b, 0) / n;
    for (let k = 0; k < n; k++) values[k] = Math.max(50, (values[k] / m) * mean);
  }
  return {dt: bounds.traceStep, values: Array.from(values)};
}

const ruleFactories = {throughput: throughputRule, bba: bbaRule, bola: bolaRule};

/** Simulate the three ABR rules on the same trace and ladder. */
export function simulate(input = defaults) {
  const p = validate(input);
  const ladder = [...LADDERS[p.ladder]];
  const segments = Math.round(p.duration / p.segmentDuration);
  const trace = makeTrace(p.trace, p.meanMbps, p.seed, 3 * p.duration + 120);
  const sessions = Object.fromEntries(RULES.map(id => {
    const session = simulateSession({ladder, segmentDuration: p.segmentDuration, segments, bufferMax: p.bufferMax, trace, rule: ruleFactories[id]()});
    return [id, {...session, qoe: qoeLinear(session, {mu: ladder.at(-1) / 1000})}];
  }));
  const horizon = Math.max(...RULES.map(id => sessions[id].playbackEnd));
  const traceMean = trace.values.slice(0, Math.ceil(horizon)).reduce((a, b) => a + b, 0) / Math.ceil(horizon);
  return {parameters: p, ladder, segments, trace, sessions, horizon, traceMean};
}
