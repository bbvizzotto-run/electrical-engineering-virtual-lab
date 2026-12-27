// CI test plan. Pull requests run the tests and browser checks that their diff can affect (scripts/ci/test-map.mjs and the
// import graph); shared or CI files, unmapped or removed paths and an unavailable diff run everything.
// Very wide Node selections run all Node files, without widening the independently selected browser groups.
// Main, the weekly run and manual runs are always complete, split into groups balanced by the recorded run time of each file.
//   node scripts/run-ci-tests.mjs plan   writes the plan (GitHub outputs and step summary)
//   node scripts/run-ci-tests.mjs run    runs EEVL_CI_LANES (one job) or legacy EEVL_CI_FILES
//   node scripts/run-ci-tests.mjs all    runs every test file (same as npm test, with the default concurrency)
import {spawn, spawnSync} from 'node:child_process';
import {availableParallelism} from 'node:os';
import {appendFileSync, mkdirSync, readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {DependencyGraph} from './ci/dependency-graph.mjs';
import {BASELINE, BROWSER, BROWSER_FULL, BROWSER_SCOPED, FULL, FULL_SHARDS, FULL_SHARE, NODE_LANES, MODULES, NO_TESTS, SPLIT_SECONDS} from './ci/test-map.mjs';

export {BASELINE};
export const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const TIMINGS_SEED = 'scripts/ci/test-timings.json';
export const TIMINGS_RECORDED = 'artifacts/ci/test-timings.json';
const TEST_FILE = /^tests\/[\w.-]+\.test\.mjs$/;

const matches = (entry, path) => entry.endsWith('/') ? path.startsWith(entry) : path === entry;
const safePath = path => typeof path === 'string' && path.length > 0 && !path.startsWith('/') &&
  !path.split('/').some(part => part === '..' || part === '.' || part === '') && !path.includes('\0');

// Changed files between `base` and HEAD as [{status, path}], or null when git cannot give a complete diff.
export function changedPaths(base, runGit = spawnSync) {
  if (!/^[0-9a-f]{40}$/i.test(base ?? '') || /^0+$/.test(base)) return null;
  const diff = runGit('git', ['diff', '--no-renames', '--name-status', '-z', base, 'HEAD', '--'], {cwd: root, encoding: 'utf8'});
  if (diff.error || diff.status !== 0) return null;
  const parts = diff.stdout.split('\0').filter(Boolean);
  if (parts.length % 2) return null;
  const changes = [];
  for (let i = 0; i < parts.length; i += 2) changes.push({status: parts[i], path: parts[i + 1]});
  return changes;
}

export function listTests(dir = root) {
  return readdirSync(resolve(dir, 'tests')).filter(f => f.endsWith('.test.mjs')).sort().map(f => `tests/${f}`);
}

// Seconds per test file: a repository seed and a rolling measurement cache from successful main runs.
const validSeconds = value => Number.isFinite(value) && value >= 0;
function readTimings(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return Object.fromEntries(Object.entries(data).filter(([file, seconds]) => TEST_FILE.test(file) && validSeconds(seconds)));
  } catch { return {}; }
}
export function loadTimings(dir = root) {
  return {...readTimings(resolve(dir, TIMINGS_SEED)), ...readTimings(resolve(dir, TIMINGS_RECORDED))};
}

// Smooth noisy runner measurements instead of replacing the forecast with the last run.
// Keep older measurements for files without a valid new observation; drop removed files.
export function blendTimings(tests, previous, observed) {
  return Object.fromEntries(tests.flatMap(file => {
    const old = previous[file], current = observed[file];
    if (validSeconds(current)) return [[file, Math.round((validSeconds(old) ? (old + current) / 2 : current) * 10) / 10]];
    return validSeconds(old) ? [[file, old]] : [];
  }));
}

function weights(timings) {
  const known = Object.values(timings).filter(validSeconds).sort((a, b) => a - b);
  const fallback = Math.max(0.5, known.length ? known[known.length >> 1] : 1);
  return file => Math.max(0.05, validSeconds(timings[file]) ? timings[file] : fallback);
}

export function estimate(files, timings) {
  const weight = weights(timings);
  return files.reduce((sum, file) => sum + weight(file), 0);
}

// Node's CLI sorts files alphabetically, so ordering a single CLI invocation longest-first cannot balance its workers.
// Partition across all serial lanes, then distribute those lanes into at most four runners. Each lane is executed
// with --test-concurrency=1; lanes on the same runner execute concurrently, bounded by available CPU capacity.
export function shard(files, timings, count) {
  if (!files.length) return [];
  const jobs = Math.max(1, Math.min(count, files.length)), weight = weights(timings);
  const lanes = Array.from({length: Math.min(jobs * NODE_LANES, files.length)}, () => ({files: [], seconds: 0}));
  const ordered = [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  for (const file of ordered) {
    const lightest = lanes.reduce((best, lane) => lane.seconds < best.seconds ? lane : best);
    lightest.files.push(file);
    lightest.seconds += weight(file);
  }
  const groups = Array.from({length: jobs}, () => ({files: [], lanes: [], seconds: 0, wallSeconds: 0}));
  // Spread the longest lanes over the runners, with a fixed tie order.
  lanes.sort((a, b) => b.seconds - a.seconds).forEach((lane, i) => {
    const group = groups[i % jobs], sorted = lane.files.sort();
    group.files.push(...sorted);
    group.lanes.push(sorted);
    group.seconds += lane.seconds;
    group.wallSeconds = Math.max(group.wallSeconds, lane.seconds);
  });
  return groups.map(group => ({...group, files: group.files.sort(), seconds: Math.round(group.seconds),
    wallSeconds: Math.ceil(group.wallSeconds)}));
}

// Small diffs stay in one job. Medium/large selective plans may use up to the full runner count.
export function shardCount(files, timings, full = false) {
  return full ? FULL_SHARDS : Math.max(1, Math.min(FULL_SHARDS, Math.ceil(estimate(files, timings) / SPLIT_SECONDS)));
}

/**
 * Plan for a list of changes ([{status, path}] or null). Returns {mode: 'full'|'selective', reasons, files, browser, browserFull}.
 * The mode describes Node coverage; browser groups are selected independently unless the diff itself requires a full run.
 * `graph` is a DependencyGraph, `tests` the test files, `timings` seconds per file.
 */
export function selectTests(changes, {graph, tests, timings = {}, forceFull = false}) {
  const reasons = [];
  const full = reason => ({mode: 'full', reasons: [reason], files: [...tests], browser: Object.keys(BROWSER), browserFull: Object.keys(BROWSER_FULL)});
  if (forceFull) return full('complete run (main, weekly or manual)');
  if (!Array.isArray(changes) || !changes.length) return full('diff unavailable or empty');
  const files = new Set(BASELINE.filter(file => tests.includes(file))), browser = new Set(), browserFull = new Set();
  for (const {status, path} of changes) {
    if (!safePath(path)) return full(`unexpected path ${JSON.stringify(path)}`);
    if (!/^[AMT]$/.test(status)) return full(`${status === 'D' ? 'removed' : `status ${status}`}: ${path}`);
    if (FULL.some(entry => matches(entry, path))) return full(`shared or CI file: ${path}`);
    // Documents and stylesheets reach many pages through links; only tests that read them need to run.
    const document = NO_TESTS.some(pattern => pattern.test(path)), reaches = document ? 'readsFromNode' : 'reaches';
    const scoped = status === 'M' && BROWSER_SCOPED.find(scope => scope.paths.some(entry => matches(entry, path)));
    let claimed = document || Boolean(scoped);
    if (TEST_FILE.test(path) && tests.includes(path)) { files.add(path); claimed = true; }
    for (const test of tests) if (graph[reaches](test, path)) { files.add(test); claimed = true; }
    for (const module of Object.values(MODULES)) {
      if (!module.paths.some(entry => path.startsWith(entry))) continue;
      claimed = true;
      for (const test of tests) if (module.tests?.test(test.slice('tests/'.length))) files.add(test);
      if (!scoped) for (const group of module.browser ?? []) browser.add(group);
    }
    if (scoped) for (const name of scoped.groups) browser.add(name);
    else for (const [name, group] of Object.entries(BROWSER)) {
      const entries = [...group.pages, ...group.scripts];
      if (entries.some(entry => matches(entry, path) || (!document && graph.reaches(entry, path))) || group.paths.some(entry => path.startsWith(entry))) {
        browser.add(name); claimed = true;
      }
    }
    for (const [name, paths] of Object.entries(BROWSER_FULL)) {
      if (!paths.some(entry => matches(entry, path))) continue;
      browser.add(name); browserFull.add(name); claimed = true;
    }
    if (!claimed) return full(`no module or test is mapped to ${path}`);
  }
  const selected = [...files].sort(), share = estimate(selected, timings) / Math.max(1e-9, estimate(tests, timings));
  if (share > FULL_SHARE) return {
    mode: 'full', reasons: [`Node selection needs ${Math.round(share * 100)}% of the full suite time; browser selection unchanged`],
    files: [...tests], browser: [...browser].sort(), browserFull: [...browserFull].sort(),
  };
  reasons.push(`${changes.length} changed file(s)`);
  return {mode: 'selective', reasons, files: selected, browser: [...browser].sort(), browserFull: [...browserFull].sort()};
}

export function ciPlan({event, base, dir = root, runGit = spawnSync} = {}) {
  const tests = listTests(dir), timings = loadTimings(dir);
  const forceFull = event !== 'pull_request';
  const changes = forceFull ? null : changedPaths(base, runGit);
  const plan = selectTests(changes, {graph: new DependencyGraph(dir), tests, timings, forceFull});
  // Exercise the smoke path as well as the full path when its implementation changes.
  // This is a one-off regression check on that PR, not a second run on normal PRs or main.
  const verifySmoke = Object.entries({
    'canvas-fastsim-offline': 'scripts/check-fastsim-offline-browser.mjs',
    'canvas-fastsim-tour': 'scripts/check-fastsim-tour-browser.mjs',
  }).filter(([, path]) => changes?.some(change => change.path === path && /^[AMT]$/.test(change.status)))
    .map(([group]) => group);
  const count = shardCount(plan.files, timings, plan.mode === 'full');
  return {...plan, verifySmoke, audit: forceFull, shards: shard(plan.files, timings, count)};
}

function writePlan(plan) {
  const matrix = plan.shards.map((s, i) => ({shard: `${i + 1} of ${plan.shards.length}`, lanes: JSON.stringify(s.lanes)}));
  const outputs = [`mode=${plan.mode}`, `audit=${plan.audit}`, `shards=${JSON.stringify(matrix)}`, `browser=${JSON.stringify(plan.browser)}`, `browserFull=${JSON.stringify(plan.browserFull)}`, `verifySmoke=${JSON.stringify(plan.verifySmoke)}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`);
  const summary = [`### Test plan: ${plan.mode}`, '', ...plan.reasons.map(r => `- ${r}`),
    `- Node test files: ${plan.files.length}, in ${plan.shards.length} group(s) of about ${plan.shards.map(s => `${s.seconds} s`).join(', ')} (summed file time); predicted concurrent lane times: ${plan.shards.map(s => `${s.wallSeconds} s`).join(', ')}`,
    `- Browser checks: ${plan.browser.length ? plan.browser.join(', ') : 'none'}`,
    `- Extensive browser checks (full mode): ${plan.browserFull.length ? plan.browserFull.join(', ') : 'none'}`, ''];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
  console.log(summary.join('\n'));
  if (plan.mode === 'selective') console.log(plan.files.join('\n'));
}

function tracedEnv() {
  const env = {...process.env};
  if (env.EEVL_CI_TRACE_DIR) {
    env.EEVL_CI_TRACE_DIR = resolve(root, env.EEVL_CI_TRACE_DIR);
    mkdirSync(env.EEVL_CI_TRACE_DIR, {recursive: true});
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(resolve(root, 'scripts/ci/trace-deps.mjs')).href}`.trim();
  }
  return env;
}

function runFiles(list) {
  const tests = new Set(listTests());
  const files = list.split(/\s+/).filter(Boolean);
  const bad = files.filter(file => !TEST_FILE.test(file) || !tests.has(file));
  if (!files.length || bad.length) { console.error(`Invalid test files: ${bad.join(' ') || '(none given)'}`); return 1; }
  console.log(`Running ${files.length} test file(s)`);
  const run = spawnSync(process.execPath, ['--test', ...files], {cwd: root, stdio: 'inherit', env: tracedEnv()});
  if (run.error) { console.error(run.error); return 1; }
  return run.status ?? 1;
}

// Fail closed on malformed matrix data or duplicate/unknown test files.
export function validateLanes(lanes, tests) {
  if (!Array.isArray(lanes) || !lanes.length || lanes.length > NODE_LANES) return false;
  const allowed = new Set(tests), seen = new Set();
  for (const lane of lanes) {
    if (!Array.isArray(lane) || !lane.length) return false;
    for (const file of lane) {
      if (typeof file !== 'string' || !TEST_FILE.test(file) || !allowed.has(file) || seen.has(file)) return false;
      seen.add(file);
    }
  }
  return true;
}

async function runLanes(json) {
  let lanes;
  try { lanes = JSON.parse(json); } catch { console.error('Invalid EEVL_CI_LANES JSON'); return 1; }
  if (!validateLanes(lanes, listTests())) { console.error('Invalid EEVL_CI_LANES: empty, duplicate or unknown test file'); return 1; }
  const env = tracedEnv(), concurrency = Math.min(lanes.length, Math.max(1, availableParallelism() - 1));
  let next = 0;
  const statuses = [];
  const runLane = (lane, index) => new Promise(resolveStatus => {
    console.log(`Lane ${index + 1}/${lanes.length}: ${lane.length} test file(s)`);
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...lane], {cwd: root, stdio: 'inherit', env});
    child.once('error', error => { console.error(error); resolveStatus(1); });
    child.once('close', code => { console.log(`Lane ${index + 1}/${lanes.length}: exit ${code ?? 'signal'}`); resolveStatus(code ?? 1); });
  });
  // Await every lane even if one fails: preserve diagnostics and the trace audit.
  await Promise.all(Array.from({length: concurrency}, async () => {
    while (next < lanes.length) {
      const index = next++;
      statuses[index] = await runLane(lanes[index], index);
    }
  }));
  return statuses.every(status => status === 0) ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'plan') writePlan(ciPlan({event: process.env.GITHUB_EVENT_NAME, base: process.env.EEVL_CI_BASE_SHA}));
  else if (command === 'run') process.exitCode = process.env.EEVL_CI_LANES === undefined
    ? runFiles(process.env.EEVL_CI_FILES ?? '') : await runLanes(process.env.EEVL_CI_LANES);
  else if (command === 'all') process.exitCode = runFiles(listTests().join(' '));
  else { console.error('usage: node scripts/run-ci-tests.mjs plan|run|all'); process.exitCode = 2; }
}
