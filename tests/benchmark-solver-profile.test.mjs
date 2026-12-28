import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {solverBenchmarkProfile,validateSolverBenchmark} from '../scripts/benchmarks/solver-profile.mjs';

test('solver benchmark profiles preserve full measurements and keep a small CI sample',()=>{
  assert.deepEqual(solverBenchmarkProfile(),{warmups:5,samples:30});
  assert.deepEqual(solverBenchmarkProfile('full'),{warmups:5,samples:30});
  assert.deepEqual(solverBenchmarkProfile('smoke'),{warmups:1,samples:3});
  assert.throws(()=>solverBenchmarkProfile('other'),RangeError);
});

test('solver benchmark evidence rejects missing, invalid or wrong-profile trials',()=>{
  for(const profile of ['smoke','full']){
    const {warmups,samples}=solverBenchmarkProfile(profile);
    const candidate=()=>({eligible:true,trials:[...Array(warmups).fill('warmup'),...Array(samples).fill('sample')].map(phase=>({phase,valid:true}))});
    const report={summary:{reports:1,candidates:2,ineligible:0},reports:[{warmups,samples,results:[candidate(),candidate()]}]};
    assert.equal(validateSolverBenchmark(report,profile,1),true);
    assert.equal(validateSolverBenchmark(report,profile,2),false);
    assert.equal(validateSolverBenchmark(report,profile==='smoke'?'full':'smoke',1),false);
    const trial=report.reports[0].results[0].trials[0];
    trial.valid=false;
    assert.equal(validateSolverBenchmark(report,profile,1),false);
    trial.valid=true;
    trial.phase='sample';
    assert.equal(validateSolverBenchmark(report,profile,1),false);
    trial.phase='warmup';
    report.reports[0].results[0].trials.pop();
    assert.equal(validateSolverBenchmark(report,profile,1),false);
  }
});

test('CI requests full solver evidence on schedule/manual, smoke otherwise, and labels both artifacts',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/checks.yml',import.meta.url),'utf8');
  const job=workflow.split('\n  browser-solver:')[1].split(/\n  [\w-]+:/)[0];
  assert.ok(job.includes("SOLVER_BENCHMARK_PROFILE: ${{ (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && 'full' || 'smoke' }}"));
  for(const [flag,artifact] of [['--linear-spice','linear-dc-foundation-browser'],['--sparse','sparse-integration-browser']]){
    assert.ok(job.includes('node scripts/check-worker-browser.mjs '+flag+' --benchmark-profile="$SOLVER_BENCHMARK_PROFILE"'));
    assert.ok(job.includes('name: '+artifact+'-${{ env.SOLVER_BENCHMARK_PROFILE }}'));
  }
});
