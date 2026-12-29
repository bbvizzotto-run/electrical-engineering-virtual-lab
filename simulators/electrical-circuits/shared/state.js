import {validate,presets,MAX_STEPS} from './model.js';
import {traces} from './chart.js';

/** Shared state for both transient circuit applications. No samples are persisted. */
export function checkCircuitState(input, allowed) {
  if (!input || !allowed.includes(input.parameters?.topology) || typeof input.analytical !== 'boolean' ||
      !Number.isInteger(input.sampleIndex) || input.sampleIndex < 0 || input.sampleIndex > MAX_STEPS) throw new RangeError('state');
  const p=validate(input.parameters);
  const visible={},scales={};
  for (const q of ['voltage','current']) {
    const selected=input.visible?.[q], options=traces(p.topology,q);
    if (!Array.isArray(selected) || selected.some(key=>!options.includes(key)) || new Set(selected).size!==selected.length) throw new RangeError('traces');
    visible[q]=[...selected];
    for (const type of allowed) {
      const key=type+':'+q, range=input.scales?.[key];
      if (range===undefined) continue;
      if (!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite)||!(range[1]>range[0])) throw new RangeError('range');
      scales[key]=[...range];
    }
  }
  return {parameters:Object.fromEntries(Object.keys(presets[p.topology]).map(key=>[key,p[key]])),analytical:input.analytical,sampleIndex:input.sampleIndex,visible,scales};
}
