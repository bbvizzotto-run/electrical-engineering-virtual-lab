// Peripherals of the Simulated DSP (`dsp` block, docs/C-CONTROLLER-ABI.md and the plan in planos/plano-blocos-c-blackbox-dsp.md): the analog-to-digital
// converter (ADC), the digital-to-analog converter (DAC) and the computational delay. Pure functions, no engine. The DSP is generic on purpose: bits, ranges,
// rounding rule and errors are parameters, there are no chip presets.
//
// Transfer function (the same one as the `quantizer` block in range mode): L = 2^bits levels spaced evenly over [lo, hi], code 0 <-> lo and code L-1 <-> hi,
// step (LSB) = (hi - lo) / (L - 1). Inputs outside the range saturate at the first or the last code.

export const MAX_BITS = 24;

/** A converter: {levels, top, lsb, code(v): integer, volts(code): the voltage a code stands for, quantize(v) = volts(code(v))}. */
export function makeConverter({bits = 12, lo = 0, hi = 3.3, rule = 'round', gain = 1, offset = 0} = {}, id = 'dsp') {
  if (!Number.isInteger(bits) || bits < 1 || bits > MAX_BITS) throw new Error(`fastsim: ${id}: bits must be an integer from 1 to ${MAX_BITS} (got ${bits})`);
  if (![lo, hi, gain, offset].every(Number.isFinite)) throw new Error(`fastsim: ${id}: range, gain and offset must be finite`);
  if (!(hi > lo)) throw new Error(`fastsim: ${id}: the maximum of the range (${hi}) must be greater than the minimum (${lo})`);
  if (rule !== 'round' && rule !== 'floor') throw new Error(`fastsim: ${id}: rounding rule must be round or floor (got ${rule})`);
  const levels = 2 ** bits, top = levels - 1, lsb = (hi - lo) / top, k = top / (hi - lo), floor = rule === 'floor';
  // gain and offset are the converter's own errors: the voltage that is converted is gain * v + offset
  const code = (v) => {
    const x = (gain * v + offset - lo) * k;
    if (!(x > 0)) return 0;                       // policy for an invalid input: NaN reads as the lowest code, like any value below the range
    const i = floor ? Math.floor(x) : Math.round(x);
    return i > top ? top : i;
  };
  const volts = (c) => lo + (c < 0 ? 0 : c > top ? top : c) * lsb;
  return {bits, levels, top, lsb, lo, hi, rule, code, volts, quantize: (v) => volts(code(v))};
}

/**
 * The value of a per-channel parameter: a scalar (all channels) or a list with one entry per channel. `value` can be a number, an array or a typed array.
 */
export function perChannel(value, n, name, id, fallback) {
  if (value === undefined || value === '' || value === null) return Array(n).fill(fallback);
  const list = typeof value === 'number' ? [value] : Array.from(value, Number);
  if (list.length === 1) return Array(n).fill(list[0]);
  if (list.length !== n) throw new Error(`fastsim: ${id}: '${name}' has ${list.length} values for ${n} channel(s): give one value or one per channel`);
  return list;
}

/** Builds the ADC channels of a `dsp` block from its parameters: [{conv, phys}] (phys: the program receives volts instead of the code). */
export function adcChannels(p, n, id) {
  const bits = perChannel(p.adcBits, n, 'adcBits', id, 12), lo = perChannel(p.adcMin, n, 'adcMin', id, 0), hi = perChannel(p.adcMax, n, 'adcMax', id, 3.3);
  const gain = perChannel(p.adcGain, n, 'adcGain', id, 1), offset = perChannel(p.adcOffset, n, 'adcOffset', id, 0), phys = perChannel(p.adcPhys, n, 'adcPhys', id, 0);
  const rule = String(p.adcRule ?? 'round').trim().toLowerCase();
  return Array.from({length: n}, (_, i) => ({conv: makeConverter({bits: bits[i], lo: lo[i], hi: hi[i], rule, gain: gain[i], offset: offset[i]}, `${id} ADC ${i + 1}`), phys: !!phys[i]}));
}
/** The DAC channels: [{conv, phys}] (phys: the program writes volts, which the DAC rounds to its codes; otherwise the program writes codes). */
export function dacChannels(p, n, id) {
  const bits = perChannel(p.dacBits, n, 'dacBits', id, 12), lo = perChannel(p.dacMin, n, 'dacMin', id, 0), hi = perChannel(p.dacMax, n, 'dacMax', id, 3.3);
  const gain = perChannel(p.dacGain, n, 'dacGain', id, 1), offset = perChannel(p.dacOffset, n, 'dacOffset', id, 0), phys = perChannel(p.dacPhys, n, 'dacPhys', id, 0);
  const rule = String(p.dacRule ?? 'round').trim().toLowerCase();
  for (let i = 0; i < n; i++) if (!Number.isFinite(gain[i]) || !Number.isFinite(offset[i])) throw new Error(`fastsim: ${id}: DAC ${i + 1}: gain and offset must be finite`);
  return Array.from({length: n}, (_, i) => ({conv: makeConverter({bits: bits[i], lo: lo[i], hi: hi[i], rule, gain: 1, offset: 0}, `${id} DAC ${i + 1}`), gain: gain[i], offset: offset[i], phys: !!phys[i]}));
}
/** What the program reads from the ADC: the code (an integer, as a double) or, for a physical channel, the voltage that code stands for. */
export const adcRead = (ch, v) => { const c = ch.conv.code(v); return ch.phys ? ch.conv.volts(c) : c; };
/** What the DAC puts out for a value the program wrote: a code (rounded and limited to the converter) or a voltage (quantized to the DAC's codes). */
export function dacWrite(ch, x) {
  const c = ch.phys ? ch.conv.code(x) : (x > 0 ? Math.min(ch.conv.top, ch.conv.rule === 'floor' ? Math.floor(x) : Math.round(x)) : 0);
  return ch.gain * ch.conv.volts(c) + ch.offset;
}

/**
 * Computational delay in steps of the base period: Tconv (ADC conversion) + Tcomp (the program) from the instant of the trigger until the outputs
 * are updated. It has to be a whole number of steps and shorter than the period of the block.
 */
export function delaySteps(tConv, tComp, dt, Ts, id) {
  const total = Number(tConv) + Number(tComp);
  if (!(Number(tConv) >= 0) || !(Number(tComp) >= 0)) throw new Error(`fastsim: ${id}: tConv and tComp must be >= 0`);
  if (total === 0) return 0;
  const d = Math.round(total / dt);
  if (Math.abs(d * dt - total) > 1e-6 * dt) throw new Error(`fastsim: ${id}: tConv + tComp = ${total} must be a whole number of steps dt = ${dt}`);
  if (!(total < Ts)) throw new Error(`fastsim: ${id}: tConv + tComp = ${total} must be shorter than the period Ts = ${Ts}`);
  return d;
}
