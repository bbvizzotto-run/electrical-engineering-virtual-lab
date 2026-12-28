import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {BASELINE, blendTimings, changedPaths, ciPlan, estimate, listTests, loadTimings, root, selectTests, shard, shardCount, validateLanes} from '../scripts/run-ci-tests.mjs';
import {BROWSER, BROWSER_FULL, BROWSER_SCOPED, FULL, MODULES, NODE_LANES} from '../scripts/ci/test-map.mjs';
import {DependencyGraph} from '../scripts/ci/dependency-graph.mjs';
import {collect, gaps} from '../scripts/ci/audit-test-deps.mjs';

const graph = new DependencyGraph(root), tests = listTests(), timings = loadTimings();
const plan = (...paths) => selectTests(paths.map(path => typeof path === 'string' ? {status: 'M', path} : path), {graph, tests, timings});
const exists = path => existsSync(join(root, path));

test('documentation and stylesheet changes run the baseline; stylesheets also run the browser checks that load them', () => {
  assert.equal(plan('README.md').mode, 'selective');
  const docs = plan('docs/API.md');
  assert.equal(docs.mode, 'selective');
  assert.deepEqual(docs.files, [...BASELINE].sort());
  assert.deepEqual(docs.browser, []);
  const css = plan('assets/css/editor-shell.css');
  assert.equal(css.mode, 'selective');
  assert.ok(css.browser.includes('canvas') && css.browser.includes('scripts'));
  assert.ok(BASELINE.includes('tests/ci-test-selection.test.mjs'));
});

test('a module change runs its tests and the tests that reach the changed files, not the rest', () => {
  // The files of PR 516 (.evlm source spans): the tests that reach the EVLM, not the whole suite.
  const evlm = plan('assets/js/evlm/expand.js', 'assets/js/evlm/parser.js', {status: 'A', path: 'assets/js/evlm/source.js'},
    'docs/evlm/IR.md', 'tests/evlm-expand.test.mjs', {status: 'A', path: 'tests/evlm-source.test.mjs'});
  assert.equal(evlm.mode, 'selective');
  for (const file of ['tests/evlm-source.test.mjs', 'tests/evlm-parser.test.mjs', 'tests/evlm-expand.test.mjs', ...BASELINE]) {
    assert.ok(evlm.files.includes(file), file);
  }
  assert.ok(!evlm.files.includes('tests/fastsim-engine.test.mjs') && !evlm.files.includes('tests/script-runtime-types.test.mjs'));
  // The boundary is inclusive: splitting an existing case into files can land exactly on the limit.
  // a third of the suite at most: the tests that reach the EVLM grew with the language (198 of 789 files on 27/12/2026, at the old limit of a quarter);
  // the inclusions and exclusions above and below still say that the selection is the EVLM's and not the whole suite
  assert.ok(evlm.files.length <= tests.length / 3, `${evlm.files.length} files`);
  const fastsim = plan('assets/js/fastsim/engine.js');
  assert.ok(fastsim.files.includes('tests/fastsim-engine.test.mjs'));
  assert.ok(fastsim.browser.includes('canvas'));
  // An application goes inside a lesson with its code, the style and the texts of the site.
  for (const path of ['assets/js/lecture/embedded-app.js', 'assets/js/lecture/embedded/katex.js', 'data/lecture-apps/entropy-coding.json', 'assets/js/lesson-view.js', 'experiments/lecture-l2/app-setup.js', 'locales/es.json', 'assets/css/lesson-view.css',
    'simulators/signal-processing/image-compression-dct/ui.js', 'simulators/digital-communications/adaptive-streaming/locales.json']) assert.ok(plan(path).browser.some(group => group === 'lecture' || group.startsWith('lecture-')), path);
  assert.ok(plan('scripts/check-lecture-app-setup-browser.mjs').browser.includes('lecture-setup'));
  const changedTest = plan('tests/ltspice-asc-flyback.test.mjs');
  assert.ok(changedTest.files.includes('tests/ltspice-asc-flyback.test.mjs'));
});

test('shared, CI, removed, unmapped and unexpected paths run everything', () => {
  for (const paths of [['assets/js/core/matrix.js'], ['package.json'], ['.github/workflows/checks.yml'], ['scripts/ci/test-map.mjs'],
    ['scripts/run-ci-tests.mjs'], ['assets/vendor/plotly-2.35.2.min.js'], ['docs/API.md', 'assets/js/util.js'],
    [{status: 'D', path: 'assets/js/evlm/parser.js'}], [{status: 'U', path: 'assets/js/evlm/parser.js'}],
    ['unmapped-folder/data.bin'], ['assets/css/../unsafe.css'], ['./README.md'], ['/etc/passwd'], ['']]) {
    const result = plan(...paths);
    assert.equal(result.mode, 'full', JSON.stringify(paths));
    assert.deepEqual(result.files, tests);
    assert.deepEqual(result.browser, Object.keys(BROWSER));
    assert.deepEqual(result.browserFull, Object.keys(BROWSER_FULL));
  }
  assert.equal(selectTests(null, {graph, tests}).mode, 'full');
  assert.equal(selectTests([], {graph, tests}).mode, 'full');
  assert.equal(selectTests([{status: 'M', path: 'docs/API.md'}], {graph, tests, forceFull: true}).mode, 'full');
});

test('a selection that costs most of the Node suite runs every Node file instead', () => {
  const heavy = Object.fromEntries(tests.map(file => [file, file.startsWith('tests/evlm-') ? 1000 : 1]));
  const result = selectTests([{status: 'M', path: 'assets/js/evlm/parser.js'}], {graph, tests, timings: heavy});
  assert.equal(result.mode, 'full');
  assert.match(result.reasons[0], /% of the full suite time/);
});

test('the wide Node fallback does not add unrelated browser groups', () => {
  const isolatedGraph = {reaches: () => false, readsFromNode: () => false};
  const smallTests = ['tests/evlm-parser.test.mjs', 'tests/script-heavy.test.mjs', 'tests/unrelated.test.mjs'];
  for (const [path, heavy, browser] of [
    ['assets/js/evlm/parser.js', smallTests[0], ['canvas-fastsim-offline']],
    ['assets/js/script/runtime.js', smallTests[1], ['scripts', 'scripts-sharing']],
  ]) {
    const times = Object.fromEntries(smallTests.map(file => [file, file === heavy ? 1000 : 1]));
    const result = selectTests([{status: 'M', path}], {graph: isolatedGraph, tests: smallTests, timings: times});
    assert.equal(result.mode, 'full');
    assert.deepEqual(result.files, smallTests);
    assert.deepEqual(result.browser, browser);
  }
  // Unknown/shared changes still fail closed, even when the Node timing threshold is bypassed.
  const unsafe = selectTests([{status: 'M', path: 'assets/js/core/matrix.js'}], {graph: isolatedGraph, tests: smallTests});
  assert.deepEqual(unsafe.browser, Object.keys(BROWSER));
});

test('browser jobs are individually selected, with separate smoke/full coverage', () => {
  const isolatedGraph = {reaches: () => false, readsFromNode: () => false};
  const select = (path, status = 'M', graph = isolatedGraph) => selectTests([{status, path}], {graph, tests, timings});
  for (const [path, group] of [
    ['scripts/check-fastsim-symbol-browser.mjs', 'canvas-fastsim-editor'],
    ['scripts/check-sep-bases-browser.mjs', 'canvas-sep-sharing'],
    ['scripts/check-script-research-browser.mjs', 'scripts-sharing'],
    ['scripts/check-lecture-app-setup-browser.mjs', 'lecture-setup'],
    ['scripts/check-lecture-code-browser.mjs', 'lecture-editor'],
  ]) {
    const result = select(path);
    assert.deepEqual(result.browser, [group], path);
    assert.deepEqual(result.browserFull, [], path);
    assert.deepEqual(plan(path).browser, [group], `real graph: ${path}`);
  }
  const ui = select('experiments/fast-sim/scenario-panel.js');
  assert.ok(ui.browser.includes('canvas-fastsim-offline') && ui.browser.includes('canvas-fastsim-tour'));
  assert.deepEqual(ui.browserFull, []);
  // Direct changes always choose the extensive mode, even without a graph edge.
  assert.deepEqual(select('experiments/fast-sim/examples.js').browserFull, ['canvas-fastsim-offline']);
  assert.deepEqual(select('assets/js/fastsim/engine.js').browserFull, ['canvas-fastsim-offline']);
  assert.deepEqual(select('service-worker.js').browserFull, ['canvas-fastsim-offline']);
  const tutorial = select('experiments/fast-sim/tour/steps.js', 'M', {reaches: () => true, readsFromNode: () => true});
  assert.deepEqual(tutorial.browser, ['canvas-fastsim-offline', 'canvas-fastsim-tour']);
  assert.deepEqual(tutorial.browserFull, ['canvas-fastsim-tour']);
  const help = plan('experiments/fast-sim/help.js');
  assert.deepEqual(help.browser, ['canvas-fastsim-offline', 'canvas-fastsim-tour']);
  assert.deepEqual(help.browserFull, ['canvas-fastsim-offline']);
  assert.deepEqual(select('experiments/fast-sim/tour/steps.js', 'D').browserFull, Object.keys(BROWSER_FULL));
  assert.ok(select('experiments/fast-sim/tour/new.js', 'A').browser.includes('canvas'));
  for (const key of Object.keys(BROWSER_FULL)) assert.ok(Object.hasOwn(BROWSER, key));
  for (const scope of BROWSER_SCOPED) for (const key of scope.groups) assert.ok(Object.hasOwn(BROWSER, key));
});

test('git diff is parsed with its status; an incomplete diff gives no list', () => {
  const base = 'a'.repeat(40);
  assert.equal(changedPaths(''), null);
  assert.equal(changedPaths('0'.repeat(40)), null);
  assert.equal(changedPaths(base, () => ({status: 1, stdout: ''})), null);
  assert.equal(changedPaths(base, () => ({error: new Error('git unavailable')})), null);
  assert.equal(changedPaths(base, () => ({status: 0, stdout: 'M\0'})), null);
  const names = changedPaths(base, (cmd, args) => {
    assert.equal(cmd, 'git');
    assert.ok(args.includes('--no-renames') && args.includes('--name-status') && args.includes('-z'));
    return {status: 0, stdout: 'M\0assets/css/site.css\0D\0assets/js/evlm/old.js\0'};
  });
  assert.deepEqual(names, [{status: 'M', path: 'assets/css/site.css'}, {status: 'D', path: 'assets/js/evlm/old.js'}]);
  assert.equal(selectTests(names, {graph, tests}).mode, 'full');
});

test('groups cover every file once and are balanced by the recorded times', () => {
  const groups = shard(tests, timings, 4);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.flatMap(g => g.files).sort(), tests);
  const longest = Math.max(...tests.map(file => estimate([file], timings)));
  const ideal = Math.max(longest, estimate(tests, timings) / 4);
  for (const g of groups) {
    assert.ok(g.seconds <= ideal + longest, `${g.seconds} s`);
    assert.ok(validateLanes(g.lanes, tests));
    assert.deepEqual(g.lanes.flat().sort(), g.files);
    assert.ok(Math.abs(g.wallSeconds - Math.max(...g.lanes.map(lane => estimate(lane, timings)))) <= 1 + 1e-8);
  }
  assert.deepEqual(shard(tests, timings, 4), groups, 'reproducible');
  assert.deepEqual(shard(['tests/a.test.mjs'], {}, 4).map(g => g.files), [['tests/a.test.mjs']]);
});

test('serial lane balancing separates long files and keeps deterministic coverage', () => {
  const files = Array.from({length: 14}, (_, i) => `tests/file-${String(i).padStart(2, '0')}.test.mjs`);
  const times = Object.fromEntries(files.map((file, i) => [file, i >= 10 ? 90 : 10]));
  const groups = shard(files, times, 2);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.flatMap(g => g.lanes.flat()).sort(), files);
  assert.ok(groups.every(g => g.lanes.length <= NODE_LANES));
  // Four long files should not share a serial lane; the ideal makespan is max(90, 460/6).
  assert.equal(Math.max(...groups.map(g => g.wallSeconds)), 90);
  assert.deepEqual(shard([...files].reverse(), times, 2), groups);
  assert.ok(validateLanes([[files[0]], [files[1]]], files));
  for (const bad of [null, [], [[]], [[files[0]], [files[0]]], [['unknown.test.mjs']], [files[0]], [[files[0]], [files[1]], [files[2]], [files[3]]]]) {
    assert.equal(validateLanes(bad, files), false);
  }
});

test('selective plans scale from one to four jobs, without changing test coverage', () => {
  const files = ['tests/a.test.mjs', 'tests/b.test.mjs', 'tests/c.test.mjs', 'tests/d.test.mjs'];
  for (const [seconds, expected] of [[20, 1], [50, 2], [100, 3], [200, 4]]) {
    const timings = Object.fromEntries(files.map(file => [file, seconds]));
    const n = shardCount(files, timings);
    assert.equal(n, expected);
    assert.deepEqual(shard(files, timings, n).flatMap(s => s.lanes.flat()).sort(), files);
  }
  assert.equal(shardCount(files, {}, true), 4);
});

test('timing forecasts smooth valid measurements and retain last known timings for unmeasured files', () => {
  const files = ['tests/a.test.mjs', 'tests/b.test.mjs', 'tests/c.test.mjs', 'tests/d.test.mjs'];
  assert.deepEqual(blendTimings(files, {
    [files[0]]: 20, [files[1]]: 5, [files[2]]: -1, 'tests/removed.test.mjs': 100,
  }, {
    [files[0]]: 40, [files[1]]: null, [files[2]]: 8, [files[3]]: Infinity,
  }), {[files[0]]: 30, [files[1]]: 5, [files[2]]: 8});
  assert.equal(estimate([files[0]], {[files[0]]: -1}), 1);
  assert.equal(estimate([files[0]], {[files[0]]: 0}), 0.05);
});

test('main, weekly and manual runs are complete, in groups, with the dependency audit', () => {
  for (const event of ['push', 'schedule', 'workflow_dispatch', undefined]) {
    const result = ciPlan({event});
    assert.equal(result.mode, 'full');
    assert.equal(result.audit, true);
    assert.deepEqual(result.browser, Object.keys(BROWSER));
    assert.deepEqual(result.browserFull, Object.keys(BROWSER_FULL));
    assert.equal(result.shards.length, 4);
    assert.deepEqual(result.shards.flatMap(s => s.files).sort(), tests);
  }
  const pr = ciPlan({event: 'pull_request', base: 'b'.repeat(40), runGit: () => ({status: 0, stdout: 'M\0docs/API.md\0'})});
  assert.equal(pr.mode, 'selective');
  assert.equal(pr.audit, false);
  assert.equal(pr.shards.length, 1);
  assert.deepEqual(pr.verifySmoke, []);
  const harnessChange = ciPlan({event: 'pull_request', base: 'b'.repeat(40), runGit: () => ({status: 0, stdout: 'M\0.github/workflows/checks.yml\0M\0scripts/check-fastsim-tour-browser.mjs\0'})});
  assert.deepEqual(harnessChange.verifySmoke, ['canvas-fastsim-tour']);
  assert.deepEqual(harnessChange.browserFull, Object.keys(BROWSER_FULL));
});

test('the map names files that exist, and checks.yml has a job for every browser group', () => {
  for (const file of BASELINE) assert.ok(exists(file), file);
  for (const entry of FULL) assert.ok(exists(entry), entry);
  const all = [];
  const walk = dir => { for (const e of readdirSync(join(root, dir), {withFileTypes: true})) { if (e.name === '.git' || e.name === 'node_modules') continue; const p = dir ? `${dir}/${e.name}` : e.name; if (e.isDirectory()) walk(p); else all.push(p); } };
  walk('');
  for (const [name, module] of Object.entries(MODULES)) {
    for (const prefix of module.paths) assert.ok(all.some(file => file.startsWith(prefix)), `${name}: ${prefix}`);
    assert.ok(tests.some(file => module.tests.test(file.slice('tests/'.length))), `${name}: tests`);
  }
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  for (const [name, group] of Object.entries(BROWSER)) {
    for (const file of [...group.pages, ...group.scripts]) assert.ok(exists(file), `${name}: ${file}`);
    assert.ok(workflow.includes(`contains(fromJSON(needs.plan.outputs.browser), '${name}')`), `checks.yml job for ${name}`);
    assert.match(workflow, new RegExp(`needs: \\[plan, .*\\bbrowser-${name}\\b`), `the result of checks.yml waits for ${name}`);
  }
});

test('every Chromium shard is planned, covered by the browser dependency map and awaited by the final check', () => {
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  const jobs = [...workflow.matchAll(/^  (browser-[\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n)/gm)];
  const required = new Set(workflow.match(/^    needs: \[plan, integrity, ([^\n]+)\]/m)[1].split(', '));
  for (const [, id, body] of jobs) {
    const group = body.match(/contains\(fromJSON\(needs\.plan\.outputs\.browser\), '([^']+)'\)/)?.[1];
    assert.ok(Object.hasOwn(BROWSER, group), id);
    assert.equal(id, `browser-${group}`, id);
    assert.ok(required.has(id), id);
    for (const [, script] of body.matchAll(/^\s*(?:run: )?node (scripts\/[\w/-]+\.mjs)\b/gm)) {
      assert.ok(BROWSER[group].scripts.includes(script), `${id}: ${script}`);
    }
  }
  assert.ok(jobs.filter(([, id]) => id.startsWith('browser-canvas')).length >= 4);
  assert.ok(jobs.filter(([, id]) => id.startsWith('browser-lecture')).length >= 3);
  for (const id of required) if (id.startsWith('browser-')) assert.ok(jobs.some(([, job]) => job === id), id);
});

test('Lecture setup runs all three independent phases and the script check exactly once', () => {
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  const body = workflow.slice(workflow.indexOf('  browser-lecture-setup:'), workflow.indexOf('  browser-lecture-editor:'));
  assert.match(body, /fail-fast: false/);
  assert.match(body, /phase: \[controls, teacher, shared\]/);
  assert.ok(body.includes('node scripts/check-lecture-app-setup-browser.mjs --phase=${{ matrix.phase }}'));
  assert.match(body, /if: matrix\.phase == 'shared'\s+timeout-minutes: 4\s+run: node scripts\/check-lecture-script-browser\.mjs/);
});

test('split slow files are discoverable and retain the dependency selection', () => {
  const groups = [
    ['tests/helpers/script-studio-example-run.mjs', 'tests/script-studio-examples.test.mjs',
      'tests/script-studio-examples-pso-pt.test.mjs', 'tests/script-studio-examples-pso-en.test.mjs', 'tests/script-studio-examples-pso-es.test.mjs'],
    ['tests/helpers/ieee30-verification.mjs', 'tests/fastsim-ieee30.test.mjs', 'tests/fastsim-ieee30-faults.test.mjs'],
    ['tests/helpers/editor-wire-quality-metrics.mjs', 'tests/editor-wire-quality.test.mjs', 'tests/editor-wire-quality-scratch.test.mjs'],
    ['tests/helpers/editor-wire-hops.mjs', 'tests/editor-wire-hops.test.mjs', 'tests/editor-wire-quality.test.mjs'],
    ['tests/helpers/ltspice-asc.mjs', 'tests/ltspice-asc-buck.test.mjs', 'tests/ltspice-asc-buck-pfc.test.mjs'],
  ];
  for (const [helper, ...files] of groups) {
    const result = plan(helper);
    for (const file of files) {
      assert.ok(tests.includes(file), file);
      assert.ok(graph.reaches(file, helper), `${file} reads ${helper}`);
      assert.ok(result.files.includes(file), `${helper} selects ${file}`);
    }
  }
  // The grouped rebuild regression must still be selected by any input or metric implementation.
  for (const path of ['experiments/fast-sim/examples/ieee30-gd-faltas.evlm',
    'experiments/fast-sim/examples/dab-battery.json', 'assets/js/fastsim/netlist-diagram.js',
    'assets/js/editor/wire-geometry.js', 'assets/js/editor/wire-junctions.js', 'assets/js/editor/wire-quality.js']) {
    assert.ok(plan(path).files.includes('tests/editor-wire-quality.test.mjs'), path);
  }
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  const prefix = "ci-test-timings-${{ hashFiles('scripts/ci/test-timings.json') }}-";
  assert.equal(workflow.split(prefix).length - 1, 5, 'all cache keys and restore prefixes follow the timing seed');
});

test('final CI check fails if a selected Chromium shard or audit is skipped', () => {
  const workflow = readFileSync(join(root, '.github/workflows/checks.yml'), 'utf8');
  const code = workflow.slice(workflow.indexOf('  result:')).match(/node --input-type=module -e "([\s\S]*?)"/)[1];
  const jobs = {
    plan: {result: 'success'}, integrity: {result: 'success'}, 'node-tests': {result: 'success'},
    'browser-canvas': {result: 'success'}, 'browser-canvas-fastsim-editor': {result: 'success'},
    'browser-lecture': {result: 'skipped'}, audit: {result: 'skipped'},
  };
  const run = (results, audit = 'false', browser = '["canvas","canvas-fastsim-editor"]') => spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: {...process.env, RESULTS: JSON.stringify(results), PLANNED_BROWSER: browser, PLANNED_AUDIT: audit},
    encoding: 'utf8',
  }).status;
  assert.equal(run(jobs), 0);
  assert.equal(run({...jobs, 'browser-canvas-fastsim-editor': {result: 'skipped'}}, 'false', '["canvas"]'), 0);
  assert.equal(run({...jobs, 'browser-canvas-fastsim-editor': {result: 'skipped'}}), 1);
  assert.equal(run({...jobs, 'browser-canvas-fastsim-editor': {result: 'failure'}}), 1);
  assert.equal(run(jobs, 'true'), 1);
  assert.equal(run({...jobs, audit: {result: 'success'}}, 'true'), 0);
});

test('the audit reports files whose change would not select the test that used them', () => {
  const byTest = new Map([
    ['tests/evlm-parser.test.mjs', {reads: new Set(['assets/js/evlm/parser.js', 'assets/js/fastsim/engine.js', 'artifacts/x.json']),
      lists: new Set(['docs/evlm/examples'])}],
    ['tests/i18n.test.mjs', {reads: new Set(['assets/js/fastsim/engine.js']), lists: new Set()}],   // baseline: always runs
  ]);
  assert.deepEqual(gaps(byTest, {graph, tests, timings}),
    [{test: 'tests/evlm-parser.test.mjs', path: 'assets/js/fastsim/engine.js', kind: 'read'}]);
  const dir = mkdtempSync(join(tmpdir(), 'eevl-trace-'));
  try {
    writeFileSync(join(dir, '1-0.json'), JSON.stringify({owner: 'tests/evlm-parser.test.mjs', self: true, modules: true, seconds: 1.234,
      reads: ['assets/js/evlm/parser.js'], lists: []}));
    writeFileSync(join(dir, '2-0.json'), JSON.stringify({owner: 'tests/evlm-parser.test.mjs', self: false, modules: true, seconds: null,
      reads: ['docs/evlm/README.md'], lists: ['docs/evlm/examples']}));
    writeFileSync(join(dir, 'broken.json'), '{');
    const traced = collect(dir);
    assert.equal(traced.modules, true);
    assert.deepEqual(traced.seconds, {'tests/evlm-parser.test.mjs': 1.2});
    assert.deepEqual([...traced.byTest.get('tests/evlm-parser.test.mjs').reads].sort(), ['assets/js/evlm/parser.js', 'docs/evlm/README.md']);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
