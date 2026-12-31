// Measurements of a regenerated FastSim drawing for the rails baseline (docs/BARRAMENTOS-PLANO.md, stage B0). Separates TOTAL crossings (some are allowed and inevitable,
// such as the K3,3 of two series rectifier bridges) from HARD violations (forbidden crossings, bent axes, wires through bodies), which must stay at zero.
import {fromJSON} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
import {analyzeWires} from '../../assets/js/editor/wire-quality.js';
import {domainViolations} from '../../assets/js/editor/auto-layout.js';
import {barParallelClose} from '../../assets/js/editor/bar-clearance.js';
import {bodyOf} from './editor-finish-fixtures.mjs';

const TRIAL_FIELDS = ['selected', 'skipped', 'rejected', 'failure', 'candidateCrossings', 'candidateBends', 'candidateLabels', 'candidateQuality', 'interfaceTrial'];

/** Quality of a drawing (editor document JSON) with its submodels: hard violations and soft totals. */
export function drawingReport(diagram, subs = {}) {
  const registry = createFastSimRegistry(subs), {state} = fromJSON(diagram, registry);
  const q = analyzeWires(state, registry, {bodyOf: (c) => { try { return bodyOf(c); } catch { return null; } }});
  return {
    domainViolations: domainViolations(state, registry).length,
    throughBody: q.throughBody.length, bodyOverlaps: q.bodyOverlaps.length, pinsOnWire: q.pinsOnWire.length, overlaps: q.overlaps.length, crossingsNearPin: q.crossingsNearPin.length,
    barParallelClose: barParallelClose(state, registry).length,
    crossingsTotal: q.crossings.length, uTurns: q.uTurns.length, bends: q.bends, length: q.length,
  };
}
/** What a profile of `regenerateLayout` reports: the effective geometry, and the CANDIDATE trial (its own measures and rejection), kept apart from the fallback. */
export function profileReport(p, subs = {}) {
  const m = p.metrics, t = p.trial ?? null;
  return {
    components: m.components, effective: p.verdict.effective, requested: p.verdict.requested, reasons: p.verdict.reasons, wires: m.wires, expansions: p.expansions ?? null,
    labels: m.byClass.labels, ...drawingReport(p.diagram, subs),
    trial: t ? Object.fromEntries(TRIAL_FIELDS.filter((k) => t[k] !== undefined).map((k) => [k, t[k]])) : null,
    topologyTrial: p.topologyTrial ? Object.fromEntries(Object.entries(p.topologyTrial)) : null,
    evaluated: p.verdict.evaluated,
  };
}
