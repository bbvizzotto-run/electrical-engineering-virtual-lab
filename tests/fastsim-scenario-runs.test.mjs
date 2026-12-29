// Scenarios at the same time (experiments/fast-sim/scenario-runs.js): how many Workers, what is answered for each, stop and pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScenarios, workerLimit, maxThreads, threadsToUse } from '../experiments/fast-sim/scenario-runs.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Workers that answer when told to. */
function lab() {
  const all = []; let most = 0;
  const makeWorker = () => { const w = { sent: [], dead: false, postMessage(m) { this.sent.push(m); }, terminate() { this.dead = true; }, say(data) { this.onmessage?.({ data }); } }; all.push(w); most = Math.max(most, all.filter((x) => !x.dead).length); return w; };
  return { all, makeWorker, get most() { return most; } };
}
const jobs = (n) => Array.from({ length: n }, (_, i) => ({ scenario: { name: `s${i}` }, message: { type: 'run', i } }));

test('as many Workers as threads minus one (it stays with the system), no fixed ceiling, fewer with little memory', () => {
  assert.deepEqual([workerLimit({ hardwareConcurrency: 4 }), workerLimit({ hardwareConcurrency: 22 }), workerLimit({ hardwareConcurrency: 8, deviceMemory: 2 }), workerLimit({ hardwareConcurrency: 8, deviceMemory: 4 }), workerLimit({}), workerLimit({ hardwareConcurrency: 1 })], [3, 21, 2, 4, 1, 1]);
});

test('never more than the limit; a failure and a handler that throws leave the others going; each is answered once', async () => {
  const l = lab(), got = [], bad = [], progress = [], logs = [];
  const r = runScenarios(jobs(4), { makeWorker: l.makeWorker, limit: 2, onResult: (s, m) => { got.push([s.name, m.v]); if (m.v === 'throws') throw new Error('page'); }, onError: (s, m) => bad.push([s.name, m.message]), onLog: (s, t) => logs.push([s.name, t]), onProgress: (p) => progress.push(p) });
  await tick(); assert.equal(l.all.length, 2);
  l.all[0].say({ type: 'progress', fraction: 0.5 }); assert.deepEqual(progress.at(-1), { done: 0, fraction: 0.125 });
  l.all[1].say({ type: 'log', text: 'oi' });
  l.all[1].say({ type: 'error', message: 'singular' }); l.all[1].say({ type: 'result', v: 'late' }); assert.equal(l.all[1].dead, true);
  assert.equal(l.all.length, 3); l.all[0].say({ type: 'result', v: 1 }); l.all[2].say({ type: 'result', v: 'throws' });
  l.all[3].onerror({ message: 'load' }); await r.finished;
  assert.equal(l.most, 2); assert.deepEqual(got, [['s0', 1], ['s2', 'throws']]); assert.deepEqual(bad, [['s1', 'singular'], ['s2', 'page'], ['s3', 'load']]); assert.deepEqual(logs, [['s1', 'oi']]);
  assert.deepEqual(progress.at(-1), { done: 4, fraction: 1 }); assert.deepEqual(l.all.map((w) => w.sent[0].i), [0, 1, 2, 3]);
});

test('stop ends them all and answers no more; pause reaches the ones that start later', async () => {
  const l = lab(), got = [], r = runScenarios(jobs(3), { makeWorker: l.makeWorker, limit: 1, onResult: (s) => got.push(s.name), onError: () => assert.fail('none') });
  await tick(); r.postMessage({ type: 'pause' }); assert.deepEqual(l.all[0].sent.at(-1), { type: 'pause' });
  l.all[0].say({ type: 'result' }); assert.deepEqual(l.all[1].sent.map((m) => m.type), ['run', 'pause']); r.postMessage({ type: 'resume' });
  r.terminate(); await r.finished; assert.equal(l.all[1].dead, true); l.all[1].say({ type: 'result' }); assert.deepEqual(got, ['s0']); assert.equal(l.all.length, 2);
});

test('no Worker at all: each job says why, and it ends', async () => {
  const bad = [], r = runScenarios(jobs(2), { makeWorker: () => { throw new Error('blocked'); }, limit: 2, onResult: () => {}, onError: (s, m) => bad.push(m.message) });
  await r.finished; assert.deepEqual(bad, ['blocked', 'blocked']);
});

test('power flow workers finish on flowResult, preserving per-scenario outputs', async () => {
  const l = lab(), got = [], bad = [];
  const r = runScenarios(jobs(3).map(j=>({...j,message:{...j.message,type:'flow'}})), {makeWorker:l.makeWorker,limit:2,onResult:(s,m)=>got.push([s.name,m.results]),onError:(s,m)=>bad.push(s.name)});
  await tick();
  l.all[1].say({type:'flowResult',results:[{ok:true}]});
  l.all[0].say({type:'error',message:'failure'});
  l.all[2].say({type:'flowResult',results:[{ok:true,buses:[]}]});
  await r.finished;
  assert.deepEqual(got,[['s1',[{ok:true}]],['s2',[{ok:true,buses:[]}]]]);
  assert.deepEqual(bad,['s0']); assert.equal(l.most,2);
});

test('with reuse a few Workers do all the jobs, one after the other, and are ended at the end', async () => {
  const l = lab(), got = [], r = runScenarios(jobs(5), { makeWorker: l.makeWorker, limit: 2, reuse: true, onResult: (s) => got.push(s.name), onError: () => assert.fail('none') });
  await tick(); assert.equal(l.all.length, 2);
  for (let k = 0; k < 5; k++) { const w = l.all.find((x) => x.sent.length > (x.answered ?? 0) && !x.dead); w.answered = (w.answered ?? 0) + 1; w.say({ type: 'flowResult' }); }
  await r.finished; assert.equal(l.all.length, 2); assert.equal(l.most, 2); assert.deepEqual(got.sort(), ['s0', 's1', 's2', 's3', 's4']); assert.ok(l.all.every((w) => w.dead));
});

test('a Worker that never answers fails after the time limit and the others go on', async () => {
  const l = lab(), got = [], bad = [], r = runScenarios(jobs(2), { makeWorker: l.makeWorker, limit: 1, timeoutMs: 20, onResult: (s) => got.push(s.name), onError: (s, m) => bad.push([s.name, m.message]) });
  await new Promise((x) => setTimeout(x, 40)); assert.equal(l.all[0].dead, true); assert.equal(l.all.length, 2); l.all[1].say({ type: 'result' }); await r.finished;
  assert.deepEqual(got, ['s1']); assert.equal(bad[0][0], 's0'); assert.match(bad[0][1], /timeout/);
});

test('the number of threads a person may choose: 1 up to the threads of the device minus one; without a choice, what runs by default', () => {
  const nav = { hardwareConcurrency: 8, deviceMemory: 4 };
  assert.deepEqual([maxThreads({ hardwareConcurrency: 8 }), maxThreads({ hardwareConcurrency: 1 }), maxThreads({})], [7, 1, 1]);
  assert.deepEqual([threadsToUse(nav, undefined), threadsToUse(nav, null), threadsToUse(nav, 2), threadsToUse(nav, 7), threadsToUse(nav, 20), threadsToUse(nav, 0), threadsToUse(nav, 2.5)], [4, 4, 2, 7, 7, 1, 4]);
  assert.equal(threadsToUse({ hardwareConcurrency: 22, deviceMemory: 8 }, undefined), 21);   // a computer of 22 threads starts at 21
});

test('Stop clears every time limit and drops what waits; a new batch afterwards starts clean; a message that cannot be sent fails the job at once', async () => {
  const live = new Set(), real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  globalThis.setTimeout = (fn, ms, ...a) => { const t = real.set(fn, ms, ...a); if (ms >= 1000) live.add(t); return t; };
  globalThis.clearTimeout = (t) => { live.delete(t); return real.clear(t); };
  try {
    const l = lab(), got = [];
    const r = runScenarios(jobs(5), { makeWorker: l.makeWorker, limit: 2, reuse: true, timeoutMs: 120000, onResult: (s) => got.push(s.name), onError: () => assert.fail('none') });
    await tick(); assert.equal(live.size, 2);
    r.terminate(); await r.finished; assert.equal(live.size, 0); assert.equal(l.all.length, 2); assert.ok(l.all.every((w) => w.dead && w.onmessage === null));
    const l2 = lab(), r2 = runScenarios(jobs(2), { makeWorker: l2.makeWorker, limit: 1, reuse: true, timeoutMs: 120000, onResult: (s) => got.push(s.name), onError: () => assert.fail('none') });
    await tick(); l2.all[0].say({ type: 'flowResult' }); assert.equal(live.size, 1); l2.all[0].say({ type: 'flowResult' });   // the second answer of the same job is ignored
    assert.equal(l2.all.length, 1); l2.all[0].say({ type: 'flowResult' }); await r2.finished; assert.equal(live.size, 0); assert.deepEqual(got, ['s0', 's1']);
    const bad = [], l3 = lab(), r3 = runScenarios(jobs(1), { makeWorker: () => { const w = l3.makeWorker(); w.postMessage = () => { throw new Error('clone'); }; return w; }, limit: 1, timeoutMs: 120000, onResult: () => assert.fail('none'), onError: (s, m) => bad.push(m.message) });
    await r3.finished; assert.deepEqual(bad, ['clone']); assert.equal(live.size, 0);
  } finally { globalThis.setTimeout = real.set; globalThis.clearTimeout = real.clear; }
});
