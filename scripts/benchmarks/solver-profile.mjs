// Keep the scientific benchmark defaults independent of the CI smoke profile.
export function solverBenchmarkProfile(profile='full') {
  if (profile==='full') return {warmups:5,samples:30};
  if (profile==='smoke') return {warmups:1,samples:3};
  throw new RangeError('Unknown solver benchmark profile: '+profile);
}

export function validateSolverBenchmark(report,profile,reportCount) {
  const {warmups,samples}=solverBenchmarkProfile(profile);
  return report?.summary?.reports===reportCount &&
    report.summary.candidates===2*reportCount && report.summary.ineligible===0 &&
    report.reports.length===reportCount &&
    report.reports.every(r=>r.warmups===warmups && r.samples===samples &&
      r.results.length===2 && r.results.every(c=>c.eligible &&
        c.trials.length===warmups+samples &&
        c.trials.filter(t=>t.phase==='warmup').length===warmups &&
        c.trials.filter(t=>t.phase==='sample').length===samples &&
        c.trials.every(t=>t.valid)));
}
