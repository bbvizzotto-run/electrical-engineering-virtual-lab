// Harness of the widgets of the shared Canvas (docs/WIDGETS-CANVAS-PLANO.md, W0): the same widget layer the editors will use, fed by TEST DATA and no
// simulation engine. A tiny fake "engine" steps every 50 ms: it takes the pending commands from the command queue, computes y = 2 x and feeds the sinks.
// Nothing here is a model of anything: it only exercises controls and readouts, the Edit / Interact toggle and the order of the commands.
import {initialize} from '../../assets/js/common.js';
import {language as initialLanguage} from '../../assets/js/i18n.js';
import {mountWidgetLayer, mountModeToggle} from '../../assets/js/editor/widgets/dom.js?v=1.1.183';
import {createCommandQueue} from '../../assets/js/editor/widgets/command-queue.js?v=1.1.183';
import {channelOf, initialValue, widgetPorts, widgetType, resolveWidgetParams} from '../../assets/js/editor/widgets/contract.js?v=1.1.183';

const $ = (id) => document.getElementById(id);
const [page, shared] = await Promise.all(['locales.json', '../../assets/js/editor/widgets/locales.json'].map(async (u) => (await fetch(u)).json()));
let lang = initialLanguage in page ? initialLanguage : 'en';
const tr = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), page[lang]?.[key] ?? shared[lang]?.[key] ?? page.en[key] ?? shared.en[key] ?? key);

const DT = 0.05;   // seconds of test time per step
const WIDGETS = [
  {id: 'x', type: 'slider', x: 40, y: 60, params: {label: 'x', unit: 'V', min: 0, max: 5, step: 0.1, initial: 1}},
  {id: 'n', type: 'numeric', x: 40, y: 150, params: {label: 'n', min: -10, max: 10, step: 1, initial: 3, integer: true}},
  {id: 'sw', type: 'switch', x: 40, y: 240, params: {label: 'sw', initial: false}},
  {id: 'btn', type: 'button', x: 40, y: 310, params: {label: 'push'}},
  {id: 'dy', type: 'display', x: 400, y: 60, params: {label: 'y = 2x', unit: 'V', decimals: 2}},
  {id: 'scope', type: 'scope', x: 400, y: 120, params: {label: 'y(t)', unit: 'V', window: 10, autoscale: false, ymin: 0, ymax: 10}},
  {id: 'dn', type: 'display', x: 220, y: 150, params: {label: 'n', decimals: 0}},
  {id: 'l1', type: 'led', x: 220, y: 240, params: {label: 'sw', color: 'green'}},
  {id: 'l2', type: 'led', x: 220, y: 310, params: {label: 'btn', color: 'red'}},
  {id: 'kn', type: 'knob', x: 600, y: 240, params: {label: 'k', min: 0, max: 10, step: 0.5, initial: 5}},
  {id: 'se', type: 'selector', x: 500, y: 60, params: {label: 'mode', options: 'Low=0, Mid=0.5, High=1', initial: 2}},
  {id: 'pad', type: 'xy', x: 220, y: 370, params: {label: 'x, y', xmin: -10, xmax: 10, ymin: 0, ymax: 5, step: 0.5}},
  {id: 'ga', type: 'gauge', x: 400, y: 240, params: {label: 'y', unit: 'V', min: 0, max: 8, decimals: 1}},
  {id: 'ba', type: 'bar', x: 400, y: 340, params: {label: 'n', min: -10, max: 10, decimals: 0}},
  {id: 'v', type: 'slider', x: 640, y: 60, params: {label: 'v', min: -1, max: 1, step: 0.1, initial: 0, orientation: 'vertical'}},
];
const WIRES = [['x', 'gain'], ['gain', 'dy'], ['gain', 'scope'], ['n', 'dn'], ['sw', 'l1'], ['btn', 'l2'], ['gain', 'ga'], ['n', 'ba']];

const svg = $('canvas'), group = $('widgets');
let running = false, step = 0, t = 0, seq = 0;
const queue = createCommandQueue(), series = {t: [], y: []}, applied = new Map();
const setStatus = (key, vars) => { $('state').textContent = key ? tr(key, vars) : ''; };

const layer = mountWidgetLayer({svg, group, container: $('canvas-host'), tr, lang,
  onCommand: (c) => { if (c.kind === 'level') for (const q of c.channels ?? [c]) queue.level(q.id, q.value); else queue.edge(c.id, c.value); setStatus(''); },
  onMove: (id, x, y) => { const w = WIDGETS.find((q) => q.id === id); if (w) { w.x = x; w.y = y; drawWires(); } },
  onBlocked: (b) => setStatus(b.reason === 'disabled' ? 'blocked' : 'typedInvalid'),
});
const mode = mountModeToggle($('mode'), {tr, onChange: (m) => { layer.setMode(m); setStatus(m === 'edit' ? 'modeEdit' : 'modeInteract'); }});

/** Wires between the pins of the widgets (and the gain triangle between x and the sinks), drawn with the ports of the contract. */
function pin(id) {
  if (id === 'gain') return null;
  const w = WIDGETS.find((q) => q.id === id), p = widgetPorts(w.type, w.params)[0];
  return {x: w.x + p.offset.x, y: w.y + p.offset.y};
}
function drawWires() {
  const gx = (pin('x').x + pin('dy').x) / 2 - 40, gy = pin('x').y;   // gain triangle between x.out and the sinks
  const nodes = [];
  const path = (a, b) => `M${a.x},${a.y}H${(a.x + b.x) / 2}V${b.y}H${b.x}`;
  const d = [];
  d.push(`M${pin('x').x},${pin('x').y}H${gx}`);
  const gout = {x: gx + 60, y: gy};
  d.push(path(gout, pin('dy')), path(gout, pin('scope')), path(pin('n'), pin('dn')), path(pin('sw'), pin('l1')), path(pin('btn'), pin('l2')), path(gout, pin('ga')), path(pin('n'), pin('ba')));
  $('wires').innerHTML = `<path class="wc-wire" d="${d.join(' ')}"/><path class="wc-wire" fill="var(--paper)" d="M${gx},${gy - 20}L${gx + 60},${gy}L${gx},${gy + 20}Z"/><text x="${gx + 14}" y="${gy + 4}" font-size="12" fill="var(--ink)">2</text>`;
  return nodes;
}

const sourcesEnabled = () => running;
function pushStates() {
  for (const w of WIDGETS) if (widgetType(w.type).role === 'source') layer.setState(w.id, {enabled: sourcesEnabled()});
}
const current = {};   // value of each command, as the "engine" holds it
for (const w of WIDGETS) if (widgetType(w.type).role === 'source') current[w.id] = initialValue(w.type, w.params);

function logLine(c) {
  const li = document.createElement('li');
  li.textContent = tr('logLine', {seq: c.seq, step: c.step, t: c.t.toFixed(2), id: c.id, kind: tr(c.kind === 'level' ? 'kindLevel' : 'kindEvent'), value: c.value});
  const log = $('log'); log.append(li);
  while (log.children.length > 200) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
function tick() {
  for (const c of queue.take(step, t)) { const {id, axis} = channelOf(c.id); current[id] = axis ? {...current[id], [axis]: c.value} : c.value; logLine(c); }
  const y = 2 * current.x;
  series.t.push(t); series.y.push(y);
  if (series.t.length > 4000) { series.t.splice(0, 1000); series.y.splice(0, 1000); }
  layer.setState('dy', {value: y});
  layer.setState('scope', {series});
  layer.setState('ga', {value: y});
  layer.setState('dn', {value: current.n});
  layer.setState('ba', {value: current.n});
  layer.setState('l1', {value: current.sw});
  layer.setState('l2', {value: current.btn});
  for (const id of ['x', 'n', 'sw', 'v', 'kn', 'se', 'pad']) layer.setState(id, {value: current[id] ?? initialValue(WIDGETS.find((q) => q.id === id).type, WIDGETS.find((q) => q.id === id).params)});
  step++; t += DT;
}
let timer = null;
function setRunning(on) {
  running = on;
  $('run').setAttribute('aria-pressed', on ? 'true' : 'false');
  $('run').textContent = tr(on ? 'pause' : 'run');
  if (on && !timer) timer = setInterval(tick, DT * 1000);
  if (!on && timer) { clearInterval(timer); timer = null; }
  pushStates();
  setStatus(on ? 'running' : 'paused');
}
function reset() {
  setRunning(false);
  queue.reset(); step = 0; t = 0; series.t.length = 0; series.y.length = 0; $('log').replaceChildren();
  for (const k of Object.keys(current)) { const w = WIDGETS.find((q) => q.id === k); current[k] = initialValue(w.type, w.params); }
  layer.reset();
  for (const w of WIDGETS) if (['display', 'led', 'gauge', 'bar'].includes(w.type)) layer.setState(w.id, {value: w.type === 'led' ? 0 : NaN});
  layer.setState('scope', {series});
  pushStates();
  setStatus('restarted');
}
function applyLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-local]').forEach((n) => { n.textContent = tr(n.dataset.local); });
  $('run').textContent = tr(running ? 'pause' : 'run');
  mode.repaint(); layer.render();
}

await initialize();
lang = $('language')?.value in page ? $('language').value : lang;
layer.setWidgets(WIDGETS);
drawWires();
reset();
setStatus('');
applyLanguage();
$('mode').textContent = tr(mode.mode === 'edit' ? 'widget.mode.edit' : 'widget.mode.interact');
$('language')?.addEventListener('change', (e) => { lang = e.target.value in page ? e.target.value : 'en'; applyLanguage(); });
$('run').addEventListener('click', () => setRunning(!running));
$('reset').addEventListener('click', reset);
window.__widgetsCanvas = {layer, queue, tick: () => tick(), get step() { return step; }, current, setRunning, params: (id) => resolveWidgetParams(WIDGETS.find((q) => q.id === id).type, WIDGETS.find((q) => q.id === id).params)};
document.documentElement.dataset.ready = '1';
