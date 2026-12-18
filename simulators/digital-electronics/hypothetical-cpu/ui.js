import {initialize} from '../../../assets/js/common.js';
import {escapeHtml} from '../../../assets/js/util.js';
import {language} from '../../../assets/js/i18n.js';
import {disassemble, decode} from '../../../assets/js/core/hypothetical-cpu.js';
import {
  EXAMPLES, DEFAULT_EXAMPLE, ISA_REFERENCE, RUN_LIMIT, createSession, load, reset, stepOnce, runToEnd, poke, signed
} from './model.js';

const $ = id => document.getElementById(id);
const source = $('source');

let dictionary = {};
let machine = 'neander';
let base = 10;
let session = createSession(machine);
const drafts = {neander: null, ramses: null};
const currentExample = {neander: DEFAULT_EXAMPLE.neander, ramses: DEFAULT_EXAMPLE.ramses};
let assembledSource = null;
let status = {key: 'statusIdle', values: {}};
let previous = null;
let timer = 0;
let running = false;

const tr = (key, values = {}) => Object.entries(values).reduce(
  (s, [k, v]) => s.replaceAll(`{${k}}`, String(v)),
  dictionary[language]?.[key] ?? dictionary.en?.[key] ?? key
);
// Texto traduzido com `código` em monoespaçado; o resto é escapado.
const rich = text => escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
const number = v => new Intl.NumberFormat(language).format(v);

const hex = v => v.toString(16).toUpperCase().padStart(2, '0');
const bin = v => v.toString(2).padStart(8, '0').replace(/^(\d{4})/, '$1 ');
const show = v => (base === 16 ? hex(v) : String(v));
const showAddress = v => (base === 16 ? hex(v) : String(v).padStart(3, ' '));

// ---------------------------------------------------------------- traduções
function applyTranslations() {
  document.querySelectorAll('[data-m]').forEach(el => { el.innerHTML = rich(tr(el.dataset.m)); });
  document.querySelectorAll('[data-m-aria]').forEach(el => el.setAttribute('aria-label', tr(el.dataset.mAria)));
  document.title = `${tr('title')} · EEVL`;
  renderMachineTexts();
}

function renderMachineTexts() {
  $('examples').innerHTML = Object.keys(EXAMPLES[machine]).map((id, k) =>
    `<button type="button" data-example="${id}" aria-pressed="${id === currentExample[machine]}">${k + 1} · ${escapeHtml(tr(`ex_${id}`))}</button>`).join('');
  $('question').innerHTML = rich(tr(`q_${currentExample[machine]}`));
  const syntaxKeys = ['synLine', 'synNumbers', 'synDirectives', machine === 'neander' ? 'synNeander' : 'synRamses'];
  $('syntax').innerHTML = `<ul>${syntaxKeys.map(k => `<li>${rich(tr(k))}</li>`).join('')}</ul>`;
  $('isa-intro').innerHTML = rich(tr(machine === 'neander' ? 'isaIntroNeander' : 'isaIntroRamses'));
  $('isa-notes').innerHTML = rich(tr(machine === 'neander' ? 'isaNotesNeander' : 'isaNotesRamses'));
  $('isa-rows').innerHTML = ISA_REFERENCE[machine].map(([mn, code, op, flags]) =>
    `<tr><th scope="row"><code>${escapeHtml(mn)}</code></th><td><code>${code}</code></td><td><code>${escapeHtml(op)}</code></td><td>${escapeHtml(flags || '—')}</td></tr>`).join('');
  renderMessages();
  renderStatus();
  renderSourceState();
}

// ---------------------------------------------------------------- montagem
function assembleSource() {
  stopRun();
  const text = source.value;
  const assembly = load(session, text);
  assembledSource = text;
  previous = null;
  if (assembly.ok) setStatus('statusReady');
  else setStatus('statusAsmErrors', {n: assembly.errors.length});
  renderAll(true);
}

function renderMessages() {
  const list = $('asm-messages');
  const assembly = session.assembly;
  if (!assembly) { list.innerHTML = ''; return; }
  if (assembly.ok) {
    const used = assembly.kinds.filter(k => k !== null).length;
    list.innerHTML = `<li class="ok">${rich(tr('asmOk', {bytes: number(used)}))}</li>`;
    return;
  }
  list.innerHTML = assembly.errors.map(e => {
    const message = tr(`asm_${e.code}`, {name: e.params.name ?? '', value: e.params.value ?? '', text: e.params.text ?? '', address: e.params.address ?? ''});
    return `<li><button type="button" class="link" data-line="${e.line}">${escapeHtml(tr('lineN', {n: e.line}))}</button> ${rich(message)}</li>`;
  }).join('');
}

function selectLine(line) {
  const lines = source.value.split('\n');
  let start = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[line - 1]?.length ?? 0);
  source.focus();
  source.setSelectionRange(start, end);
  const lineHeight = parseFloat(getComputedStyle(source).lineHeight) || 18;
  source.scrollTop = Math.max(0, (line - 4) * lineHeight);
}

function renderSourceState() {
  const stale = session.assembly && assembledSource !== null && source.value !== assembledSource;
  $('source-state').textContent = stale ? tr('sourceChanged') : '';
}

// ---------------------------------------------------------------- execução
function snapshot() {
  const s = session.state;
  return {ac: s.ac, ra: s.ra, rb: s.rb, rx: s.rx, pc: s.pc, rem: s.rem, rdm: s.rdm, ri: s.ri, n: s.n, z: s.z, c: s.c};
}

function canRun() {
  if (!session.assembly) { setStatus('statusNotAssembled'); renderStatus(); return false; }
  if (!session.assembly.ok) { setStatus('statusAsmErrors', {n: session.assembly.errors.length}); renderStatus(); return false; }
  if (session.state.halted) { setStatus(session.state.error ? 'statusErrorHalted' : 'statusHalted'); renderStatus(); return false; }
  return true;
}

function afterSteps(result) {
  const s = session.state;
  if (s.error) setStatus('statusError', {address: show(s.error.address)});
  else if (s.halted) setStatus('statusHalt', {n: number(s.instructions)});
  else if (result === 'limit') setStatus('statusLimit', {n: number(RUN_LIMIT)});
  else if (result === 'paused') setStatus('statusPaused', {pc: show(s.pc)});
  else setStatus('statusStepped', {pc: show(s.pc)});
}

function doStep() {
  stopRun();
  if (!canRun()) return;
  previous = snapshot();
  stepOnce(session);
  afterSteps('step');
  renderAll();
}

function startRun() {
  if (running) { stopRun(); afterSteps('paused'); renderAll(); return; }
  if (!canRun()) return;
  const speed = Number($('speed').value);
  previous = snapshot();
  if (!Number.isFinite(speed)) {
    const r = runToEnd(session, RUN_LIMIT);
    afterSteps(r.reason);
    renderAll();
    return;
  }
  running = true;
  setStatus('statusRunning');
  renderRunButton();
  const tick = () => {
    previous = snapshot();
    stepOnce(session);
    if (session.state.halted) { running = false; afterSteps('halt'); renderAll(); renderRunButton(); return; }
    setStatus('statusRunning');
    renderAll();
    timer = setTimeout(tick, 1000 / speed);
  };
  tick();
}

function stopRun() {
  clearTimeout(timer);
  if (running) { running = false; renderRunButton(); }
}

function doReset() {
  stopRun();
  if (!session.assembly?.ok) { canRun(); return; }
  reset(session);
  previous = null;
  setStatus('statusReset');
  renderAll(true);
}

function setStatus(key, values = {}) { status = {key, values}; }
function renderStatus() {
  $('status').innerHTML = rich(tr(status.key, status.values));
  $('status').dataset.kind = /Error|Asm/.test(status.key) ? 'error' : /Halt|Limit/.test(status.key) ? 'done' : '';
}
function renderRunButton() {
  $('run').innerHTML = rich(tr(running ? 'pause' : 'run'));
  $('run').setAttribute('aria-pressed', String(running));
}

// ---------------------------------------------------------------- desenho
function registerCard(name, value, changed, extra = '') {
  const sValue = signed(value);
  return `<div class="register${changed ? ' changed' : ''}">
    <span class="reg-name">${name}</span>
    <span class="reg-value">${show(value)}</span>
    <span class="reg-detail">${base === 16 ? value : `${hex(value)}h`}${sValue !== value ? ` · ${sValue}` : ''}</span>
    <span class="reg-bits">${bin(value)}</span>${extra}
  </div>`;
}

function renderRegisters() {
  const s = session.state;
  const p = previous;
  const regs = machine === 'neander' ? [['AC', 'ac'], ['PC', 'pc']] : [['RA', 'ra'], ['RB', 'rb'], ['RX', 'rx'], ['PC', 'pc']];
  $('registers').className = `registers n${regs.length}`;
  $('registers').innerHTML = regs.map(([name, key]) => registerCard(name, s[key], p && p[key] !== s[key])).join('');
  const flags = machine === 'neander' ? ['n', 'z'] : ['n', 'z', 'c'];
  $('flags').innerHTML = flags.map(f => `<span class="flag${s[f] ? ' on' : ''}${p && p[f] !== s[f] ? ' changed' : ''}" title="${escapeHtml(tr(`flag_${f}`))}"><b>${f.toUpperCase()}</b>${s[f]}</span>`).join('');
  $('count-instructions').textContent = number(s.instructions);
  $('count-accesses').textContent = number(s.accesses);
  const d = decode(machine, s.ri);
  $('internal').innerHTML = [['REM', s.rem], ['RDM', s.rdm], ['RI', s.ri]].map(([name, v]) =>
    `<span class="internal-reg"><b>${name}</b> ${show(v)}${name === 'RI' && session.last ? ` <small>(${escapeHtml(d.name)})</small>` : ''}</span>`).join('');
}

function renderLast() {
  const last = session.last;
  if (!last) {
    $('last-instruction').innerHTML = rich(tr('noLast'));
    $('micro').innerHTML = '';
    return;
  }
  const bytes = last.bytes.map(show).join(' ');
  $('last-instruction').innerHTML = `<span class="addr">[${show(last.address)}]</span> <code>${escapeHtml(last.text)}</code> <span class="bytes">${bytes}</span>`;
  $('micro').innerHTML = last.micro.map(m => `<li><code>${escapeHtml(m.rtl)}</code>${m.value !== undefined ? ` <span class="micro-value">${escapeHtml(m.reg)} = ${show(m.value)}</span>` : ''}</li>`).join('');
}

function renderMemory(scroll = false) {
  const s = session.state;
  const assembly = session.assembly;
  const kinds = assembly?.ok ? assembly.kinds : null;
  const labels = assembly?.ok ? assembly.labels : {};
  const reads = new Set(session.last?.reads ?? []);
  const writes = new Set(session.last?.writes ?? []);
  const rows = [];
  for (let a = 0; a < 256; a++) {
    const kind = kinds?.[a] ?? null;
    const isPc = a === s.pc;
    let instruction = '';
    if (a === s.pc || kind === 'code') instruction = escapeHtml(disassemble(machine, s.mem, a).text);
    else if (kind === 'operand') instruction = '<span class="muted">↳</span>';
    const cls = [isPc ? 'pc' : '', writes.has(a) ? 'write' : reads.has(a) ? 'read' : '', kind ?? 'free'].filter(Boolean).join(' ');
    rows.push(`<tr class="${cls}" data-address="${a}"><td>${showAddress(a)}</td><td>${escapeHtml(labels[a] ?? '')}</td><td>${show(s.mem[a])}</td><td>${instruction}</td></tr>`);
  }
  $('memory-rows').innerHTML = rows.join('');
  if (scroll) $('memory-scroll').scrollTop = 0;
  else revealPc();
}

function revealPc() {
  const box = $('memory-scroll');
  const row = $('memory-rows').querySelector('tr.pc');
  if (!row) return;
  const top = row.offsetTop - box.querySelector('thead').offsetHeight;
  if (top < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTop = Math.max(0, top - box.clientHeight / 3);
  }
}

function renderAll(scroll = false) {
  renderMessages();
  renderStatus();
  renderSourceState();
  renderRegisters();
  renderLast();
  renderMemory(scroll);
}

// ---------------------------------------------------------------- escolhas
function selectMachine(id) {
  if (id === machine) return;
  stopRun();
  drafts[machine] = source.value;
  machine = id;
  document.querySelectorAll('[data-machine]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.machine === id)));
  session = createSession(machine);
  source.value = drafts[machine] ?? EXAMPLES[machine][currentExample[machine]];
  renderMachineTexts();
  assembleSource();
}

function selectExample(id) {
  currentExample[machine] = id;
  source.value = EXAMPLES[machine][id];
  renderMachineTexts();
  assembleSource();
  $('question-box').open = false;
}

function setBase(b) {
  base = b;
  document.querySelectorAll('[data-base]').forEach(el => el.setAttribute('aria-pressed', String(Number(el.dataset.base) === b)));
  renderStatus();
  renderRegisters();
  renderLast();
  renderMemory();
}

function writeMemory(event) {
  event.preventDefault();
  const address = Number($('poke-address').value);
  const value = Number($('poke-value').value);
  const box = $('poke-error');
  const valid = $('poke-address').value !== '' && $('poke-value').value !== '' && Number.isInteger(address) && Number.isInteger(value);
  try {
    if (!valid) throw new RangeError('ADDRESS');
    poke(session, address, value);
    box.hidden = true;
    renderMemory();
    const row = $('memory-rows').querySelector(`tr[data-address="${address}"]`);
    row?.classList.add('write');
  } catch (error) {
    box.hidden = false;
    box.textContent = tr(error.message === 'VALUE' ? 'pokeValueError' : 'pokeAddressError');
  }
}

// ---------------------------------------------------------------- eventos
document.querySelectorAll('[data-machine]').forEach(b => b.addEventListener('click', () => selectMachine(b.dataset.machine)));
document.querySelectorAll('[data-base]').forEach(b => b.addEventListener('click', () => setBase(Number(b.dataset.base))));
$('examples').addEventListener('click', e => { const b = e.target.closest('[data-example]'); if (b) selectExample(b.dataset.example); });
$('asm-messages').addEventListener('click', e => { const b = e.target.closest('[data-line]'); if (b) selectLine(Number(b.dataset.line)); });
$('assemble').addEventListener('click', assembleSource);
$('step').addEventListener('click', doStep);
$('run').addEventListener('click', startRun);
$('reset').addEventListener('click', doReset);
$('poke').addEventListener('submit', writeMemory);
source.addEventListener('input', renderSourceState);
source.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); assembleSource(); }
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && source.selectionStart === source.selectionEnd) {
    // Tab insere espaços até a próxima coluna múltipla de 8; Esc antes do Tab sai do editor.
    if (source.dataset.escape === '1') { source.dataset.escape = ''; return; }
    e.preventDefault();
    const pos = source.selectionStart;
    const col = pos - source.value.lastIndexOf('\n', pos - 1) - 1;
    source.setRangeText(' '.repeat(8 - (col % 8)), pos, pos, 'end');
    renderSourceState();
  }
  source.dataset.escape = e.key === 'Escape' ? '1' : '';
});
document.addEventListener('languagechange', () => {
  if (!dictionary.en) return;
  applyTranslations();
  renderRunButton();
  renderAll();
});

try {
  await initialize();
  dictionary = await fetch(new URL('./locales.json', import.meta.url)).then(r => r.json());
  source.value = EXAMPLES[machine][currentExample[machine]];
  applyTranslations();
  renderRunButton();
  assembleSource();
} catch (error) {
  console.error(error);
  $('status').textContent = 'Error';
}
