import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  downloadTime, throughputAt, harmonicMean, highestBelow, throughputRule, bbaRule, bbaRateMap,
  bolaParameters, bolaChoose, simulateSession, qoeLinear
} from '../assets/js/core/adaptive-streaming.js';
import {simulate, presets, makeTrace, TRACES, LADDERS, RULES, validate} from '../simulators/digital-communications/adaptive-streaming/model.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (tol ${tol})`);
const LADDER = [300, 750, 1200, 1850, 2850, 4300];
const constant = kbps => ({dt: 1, values: [kbps]});
const fixedRule = q => ({id: 'fixed', choose: () => q});

test('download time on piecewise-constant traces', () => {
  close(downloadTime(constant(1000), 0, 4000), 4);
  const trace = {dt: 1, values: [1000, 2000, 500]};
  close(downloadTime(trace, 0, 1000), 1);
  close(downloadTime(trace, 0, 2000), 1.5); // 1000 in [0,1) + 1000 at 2000 kbit/s
  close(downloadTime(trace, 0.5, 2500), 1.5); // 500 in [0.5, 1) + 2000 in [1, 2)
  close(downloadTime(trace, 0, 4000), 4); // 1000 + 2000 + 1000 at 500 kbit/s = 2 s → t = 4
  close(downloadTime(trace, 10, 500), 1); // beyond the trace, the last value holds
  assert.equal(throughputAt(trace, 1.2), 2000);
  assert.throws(() => downloadTime({dt: 1, values: [0]}, 0, 1), RangeError);
});

test('estimators and selection helpers', () => {
  close(harmonicMean([1000, 4000]), 1600);
  close(harmonicMean([1, 2, 3, 4, 5, 6, 7], 2), 2 / (1 / 6 + 1 / 7));
  assert.ok(Number.isNaN(harmonicMean([])));
  assert.equal(highestBelow(LADDER, 1900), 3);
  assert.equal(highestBelow(LADDER, 100), 0);
  const rule = throughputRule();
  assert.equal(rule.choose({ladder: LADDER, throughputs: []}), 0);
  assert.equal(rule.choose({ladder: LADDER, throughputs: [2100]}), 3); // 0.9·2100 = 1890 ≥ 1850
  assert.equal(rule.choose({ladder: LADDER, throughputs: [2000]}), 2); // 1800 < 1850
});

test('BBA-0 rate map and hysteresis', () => {
  close(bbaRateMap(3, LADDER, 6, 18), 300);
  close(bbaRateMap(24, LADDER, 6, 18), 4300);
  close(bbaRateMap(15, LADDER, 6, 18), 300 + 0.5 * 4000);
  const rule = bbaRule();
  const pick = (buffer, previous) => rule.choose({ladder: LADDER, buffer, bufferMax: 30, previous});
  assert.equal(pick(5, 3), 0); // inside the reservoir (6 s)
  assert.equal(pick(25, 0), 5); // above r + c (24 s)
  // f(15) = 2300: from 1200 (index 2) it rises to max{R < 2300} = 1850 (index 3)
  assert.equal(pick(15, 2), 3);
  // from 2850 (index 4): f = 2300 > R− = 1850, so it keeps 2850
  assert.equal(pick(15, 4), 4);
  // f(9) = 966.7 ≤ R− of 1850 → min{R > 966.7} = 1200
  assert.equal(pick(9, 3), 2);
});

test('BOLA: parameters follow dash.js and decisions rise with the buffer', () => {
  const p = bolaParameters(LADDER, 30, 10);
  close(p.utilities[0], 1);
  close(p.utilities.at(-1), Math.log(4300 / 300) + 1);
  close(p.gp, (p.utilities.at(-1) - 1) / (30 / 10 - 1));
  close(p.V, 10 / p.gp);
  let last = -1;
  for (let b = 0; b <= 30; b += 0.5) {
    const m = bolaChoose(LADDER, b, p);
    assert.ok(m >= last, `non-monotonic at B = ${b}`);
    last = m;
  }
  assert.equal(bolaChoose(LADDER, 0, p), 0); // empty buffer → lowest quality
  assert.equal(bolaChoose(LADDER, 29, p), LADDER.length - 1); // near the target → highest
  assert.throws(() => bolaParameters(LADDER, 10, 10), RangeError);
});

test('session: fast constant network gives no stalls and reaches the top bitrate', () => {
  const s = simulateSession({ladder: LADDER, segmentDuration: 4, segments: 30, bufferMax: 30, trace: constant(20000), rule: throughputRule()});
  assert.equal(s.rebufferTime, 0);
  assert.equal(s.chosen[0], 0);
  assert.ok(s.chosen.slice(1).every(q => q === 5));
  close(s.startupDelay, (300 * 4) / 20000);
  for (const [, b] of s.bufferCurve) assert.ok(b >= -1e-9 && b <= 30 + 1e-9);
});

test('session: slow constant network gives the analytical stall time', () => {
  // R = 300 kbit/s, τ = 4 s, c = 200 kbit/s → d = 6 s per segment; each segment after the first stalls 2 s.
  const N = 10;
  const s = simulateSession({ladder: LADDER, segmentDuration: 4, segments: N, bufferMax: 30, trace: constant(200), rule: fixedRule(0)});
  close(s.startupDelay, 6);
  close(s.rebufferTime, (N - 1) * 2);
  assert.equal(s.rebufferEvents, N - 1);
  close(s.downloadEnd, 6 * N);
  close(s.playbackEnd, 6 * N + 4);
});

test('session: buffer cap makes the player wait and never overflows', () => {
  const s = simulateSession({ladder: [1000], segmentDuration: 2, segments: 50, bufferMax: 10, trace: constant(100000), rule: fixedRule(0)});
  assert.ok(s.idle.length > 0);
  for (const [, b] of s.bufferCurve) assert.ok(b <= 10 + 1e-9);
  assert.equal(s.rebufferTime, 0);
  // Time is conserved: every second of video is either played during downloads/waits or after the last download.
  close(s.playbackEnd - s.startupDelay, 50 * 2, 1e-6);
});

test('QoE linear: components and per-segment mean', () => {
  const session = {bitrates: [1000, 3000, 3000, 1000], rebufferTime: 1.5, startupDelay: 0.5};
  const q = qoeLinear(session, {lambda: 1, mu: 4, muStartup: 2});
  close(q.quality, 8);
  close(q.smoothness, 4);
  close(q.rebuffer, 6);
  close(q.startup, 1);
  close(q.total, 8 - 4 - 6 - 1);
  close(q.perSegment, -3 / 4);
  close(qoeLinear(session).mu, 3); // default μ = highest chosen bitrate in Mbit/s
});

test('model traces: deterministic, positive and with the documented shapes', () => {
  for (const kind of TRACES) {
    const a = makeTrace(kind, 3, 5, 300), b = makeTrace(kind, 3, 5, 300);
    assert.deepEqual(a.values, b.values);
    assert.ok(a.values.every(v => v > 0));
  }
  const drop = makeTrace('drop', 3, 1, 200).values;
  assert.equal(drop[10], 6000);
  assert.equal(drop[100], 1200);
  assert.equal(drop[150], 6000);
  const osc = makeTrace('oscillating', 2, 1, 50).values;
  assert.deepEqual([osc[0], osc[12], osc[24]], [3200, 800, 3200]);
  const mobile = makeTrace('mobile', 3, 9, 600).values;
  close(mobile.reduce((x, y) => x + y, 0) / mobile.length, 3000, 60);
  assert.notDeepEqual(makeTrace('mobile', 3, 9).values, makeTrace('mobile', 3, 10).values);
});

test('presets run for every rule with consistent bookkeeping', () => {
  for (const preset of Object.values(presets)) {
    const r = simulate(preset);
    for (const id of RULES) {
      const s = r.sessions[id];
      assert.equal(s.records.length, r.segments);
      assert.ok(s.rebufferTime >= 0 && s.startupDelay > 0);
      assert.ok(s.bitrates.every(b => LADDERS[preset.ladder].includes(b)));
      for (const [, b] of s.bufferCurve) assert.ok(b >= -1e-9 && b <= preset.bufferMax + 1e-9);
      const stalls = s.stalls.reduce((a, [x, y]) => a + (y - x), 0);
      close(stalls, s.rebufferTime, 1e-6);
      close(s.qoe.mu, LADDERS[preset.ladder].at(-1) / 1000); // μ = highest ladder bitrate (Mao et al., 2017)
    }
  }
});

test('didactic outcomes of the guided experiments', () => {
  const osc = simulate(presets.oscillating).sessions;
  assert.ok(osc.throughput.switches > osc.bba.switches, 'throughput rule switches more on an oscillating network');
  const gapped = simulate(presets.gapped).sessions;
  assert.ok(gapped.throughput.bitrates.every(b => b === 400), 'throughput rule never climbs the 4.5 Mbit/s gap');
  const small = simulate(presets.smallBuffer).sessions, large = simulate({...presets.smallBuffer, bufferMax: 60}).sessions;
  for (const id of RULES) assert.ok(large[id].rebufferTime <= small[id].rebufferTime + 1e-9, id);
});

test('invalid inputs report explicit codes', () => {
  const code = input => { try { validate(input); return null; } catch (e) { return e.code; } };
  const base = presets.drop;
  assert.equal(code({...base, trace: 'x'}), 'TRACE');
  assert.equal(code({...base, meanMbps: 0.1}), 'MEAN');
  assert.equal(code({...base, ladder: 'x'}), 'LADDER');
  assert.equal(code({...base, segmentDuration: 3}), 'SEGMENT');
  assert.equal(code({...base, bufferMax: 10, segmentDuration: 6}), 'BUFFER');
  assert.equal(code({...base, duration: 30}), 'DURATION');
  assert.equal(code({...base, seed: 0}), 'SEED');
  assert.throws(() => simulateSession({ladder: [2, 1], segmentDuration: 2, segments: 1, bufferMax: 10, trace: constant(1), rule: fixedRule(0)}), RangeError);
  assert.throws(() => simulateSession({ladder: [1], segmentDuration: 2, segments: 1, bufferMax: 10, trace: constant(1), rule: fixedRule(3)}), RangeError);
});

test('locales: same keys and placeholders in pt-BR, en and es', async () => {
  const locales = JSON.parse(await readFile(new URL('../simulators/digital-communications/adaptive-streaming/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(locales.en).sort();
  const ph = s => (s.replace(/\$[^$]*\$/g, '').match(/\{\w+\}/g) || []).sort();
  for (const lang of ['pt-BR', 'es']) {
    assert.deepEqual(Object.keys(locales[lang]).sort(), keys, lang);
    for (const key of keys) {
      assert.deepEqual(ph(locales[lang][key]), ph(locales.en[key]), `${lang}/${key}`);
      assert.equal((locales[lang][key].match(/\$/g) || []).length % 2, 0, `unbalanced math ${lang}/${key}`);
    }
  }
});
