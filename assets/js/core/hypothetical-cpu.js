/**
 * Máquinas hipotéticas didáticas de 8 bits Neander e Ramsés (R. F. Weber,
 * Fundamentos de Arquitetura de Computadores, UFRGS): montador de duas
 * passagens, desmontador e execução instrução a instrução com o registro das
 * microoperações (REM, RDM, RI, PC) de cada passo. ESM puro, sem DOM.
 *
 * Especificação e decisões em docs/HYPOTHETICAL-CPU.md. Resumo:
 *  - memória de 256 bytes; endereços e PC são módulo 256; dados de 8 bits;
 *  - Neander: AC, PC, flags N e Z; 11 instruções (código = 4 bits altos do
 *    1º byte); códigos não definidos executam como NOP de 1 byte (decisão);
 *  - Ramsés: RA, RB, RX, PC, flags N, Z e C; 1º byte = oooo rr mm (código,
 *    registrador 00 A / 01 B / 10 X / 11 nenhum, modo 00 direto / 01
 *    indireto / 10 imediato / 11 indexado); C de SUB = inverso do borrow;
 *    desvio em modo imediato = NOP que ignora o 2º byte; JSR guarda o PC em
 *    MEM(end) e desvia para end + 1;
 *  - NEG calcula 0 − r com a mesma convenção de SUB: C = 1 só quando r = 0
 *    (decisão; as fontes consultadas não detalham o C do NEG);
 *  - registrador 11 em instrução que usa registrador interrompe a execução
 *    com erro (decisão).
 */

export const MEMORY_SIZE = 256;
const byte = v => ((v % 256) + 256) % 256;

// ---------------------------------------------------------------- ISAs
const NEANDER_OPS = [
  {op: 0x0, name: 'NOP', size: 1},
  {op: 0x1, name: 'STA', size: 2},
  {op: 0x2, name: 'LDA', size: 2},
  {op: 0x3, name: 'ADD', size: 2},
  {op: 0x4, name: 'OR', size: 2},
  {op: 0x5, name: 'AND', size: 2},
  {op: 0x6, name: 'NOT', size: 1},
  {op: 0x8, name: 'JMP', size: 2},
  {op: 0x9, name: 'JN', size: 2},
  {op: 0xA, name: 'JZ', size: 2},
  {op: 0xF, name: 'HLT', size: 1}
];

// kind: none (sem operando), reg (só registrador), regmem (registrador e
// operando com modo), jump (operando com modo, sem registrador).
const RAMSES_OPS = [
  {op: 0x0, name: 'NOP', kind: 'none'},
  {op: 0x1, name: 'STR', kind: 'regmem'},
  {op: 0x2, name: 'LDR', kind: 'regmem'},
  {op: 0x3, name: 'ADD', kind: 'regmem'},
  {op: 0x4, name: 'OR', kind: 'regmem'},
  {op: 0x5, name: 'AND', kind: 'regmem'},
  {op: 0x6, name: 'NOT', kind: 'reg'},
  {op: 0x7, name: 'SUB', kind: 'regmem'},
  {op: 0x8, name: 'JMP', kind: 'jump'},
  {op: 0x9, name: 'JN', kind: 'jump'},
  {op: 0xA, name: 'JZ', kind: 'jump'},
  {op: 0xB, name: 'JC', kind: 'jump'},
  {op: 0xC, name: 'JSR', kind: 'jump'},
  {op: 0xD, name: 'NEG', kind: 'reg'},
  {op: 0xE, name: 'SHR', kind: 'reg'},
  {op: 0xF, name: 'HLT', kind: 'none'}
];

export const REGISTER_NAMES = Object.freeze(['RA', 'RB', 'RX']);
export const MODES = Object.freeze(['direct', 'indirect', 'immediate', 'indexed']);

export const MACHINES = Object.freeze({
  neander: Object.freeze({
    id: 'neander', name: 'Neander', registers: Object.freeze(['AC']), flags: Object.freeze(['N', 'Z']),
    instructions: Object.freeze(NEANDER_OPS.map(Object.freeze))
  }),
  ramses: Object.freeze({
    id: 'ramses', name: 'Ramsés', registers: Object.freeze(['RA', 'RB', 'RX']), flags: Object.freeze(['N', 'Z', 'C']),
    instructions: Object.freeze(RAMSES_OPS.map(o => Object.freeze({...o, size: o.kind === 'regmem' || o.kind === 'jump' ? 2 : 1})))
  })
});

function machineOf(id) {
  const m = MACHINES[id];
  if (!m) throw new RangeError(`Máquina desconhecida: ${id}`);
  return m;
}
const neanderByOp = new Map(NEANDER_OPS.map(o => [o.op, o]));
const ramsesByOp = new Map(MACHINES.ramses.instructions.map(o => [o.op, o]));

/** Decodifica o 1º byte de uma instrução: {name, size, reg?, mode?, defined}. */
export function decode(machine, first) {
  const op = first >> 4;
  if (machineOf(machine).id === 'neander') {
    const d = neanderByOp.get(op);
    return d ? {name: d.name, size: d.size, defined: true} : {name: 'NOP', size: 1, defined: false};
  }
  const d = ramsesByOp.get(op);
  const out = {name: d.name, size: d.size, kind: d.kind, defined: true};
  if (d.kind === 'reg' || d.kind === 'regmem') out.reg = (first >> 2) & 3;
  if (d.kind === 'regmem' || d.kind === 'jump') out.mode = first & 3;
  return out;
}

// ---------------------------------------------------------------- estado
/** Estado inicial: memória zerada (ou a fornecida), registradores em 0, Z = 1. */
export function createState(machine, memory) {
  machineOf(machine);
  const mem = new Uint8Array(MEMORY_SIZE);
  if (memory) mem.set(memory.subarray ? memory.subarray(0, MEMORY_SIZE) : memory.slice(0, MEMORY_SIZE));
  const state = {machine, mem, pc: 0, n: 0, z: 1, c: 0, halted: false, error: null, instructions: 0, accesses: 0, rem: 0, rdm: 0, ri: 0};
  if (machine === 'neander') state.ac = 0;
  else { state.ra = 0; state.rb = 0; state.rx = 0; }
  return state;
}

/** Zera registradores, flags e contadores, mantendo a memória. */
export function resetRegisters(state) {
  const fresh = createState(state.machine, state.mem);
  Object.assign(state, fresh);
  return state;
}

export function cloneState(state) {
  return {...state, mem: new Uint8Array(state.mem)};
}

const REG_KEYS = ['ra', 'rb', 'rx'];

// ---------------------------------------------------------------- execução
/**
 * Executa uma instrução. Devolve o registro do passo:
 *   {address, bytes, text, name, micro: [{rtl, reg?, value?}], reads, writes, halted, error}
 * ou null se a máquina já estava parada.
 */
export function step(state) {
  if (state.halted) return null;
  const m = state.mem;
  const micro = [];
  const reads = [];
  const writes = [];
  const set = (reg, value, rtl) => { micro.push({rtl, reg, value}); return value; };
  const read = address => { reads.push(address); state.accesses++; return m[address]; };
  const write = (address, value) => { writes.push(address); state.accesses++; m[address] = value; };
  const address = state.pc;

  // Busca: REM ← PC; RDM ← MEM(REM), PC ← PC + 1; RI ← RDM
  state.rem = set('REM', state.pc, 'REM ← PC');
  state.rdm = read(state.rem);
  state.pc = byte(state.pc + 1);
  micro.push({rtl: 'RDM ← MEM(REM); PC ← PC + 1', reg: 'RDM', value: state.rdm});
  state.ri = set('RI', state.rdm, 'RI ← RDM');
  const first = state.ri;
  const d = decode(state.machine, first);

  // Lê o 2º byte (endereço) e avança o PC.
  const fetchOperand = () => {
    state.rem = set('REM', state.pc, 'REM ← PC');
    state.rdm = read(state.rem);
    state.pc = byte(state.pc + 1);
    micro.push({rtl: 'RDM ← MEM(REM); PC ← PC + 1', reg: 'RDM', value: state.rdm});
    return state.rdm;
  };
  const skipOperand = () => { state.pc = byte(state.pc + 1); micro.push({rtl: 'PC ← PC + 1', reg: 'PC', value: state.pc}); };
  const nz = v => { state.n = v >> 7; state.z = v === 0 ? 1 : 0; };
  const loadData = () => { state.rdm = read(state.rem); micro.push({rtl: 'RDM ← MEM(REM)', reg: 'RDM', value: state.rdm}); return state.rdm; };

  let operandByte = null;
  if (state.machine === 'neander') {
    const name = d.name;
    if (d.size === 2) {
      const taken = name === 'JMP' || (name === 'JN' && state.n) || (name === 'JZ' && state.z);
      if (name.startsWith('J') && !taken) {
        operandByte = m[state.pc];
        skipOperand();
      } else {
        operandByte = fetchOperand();
        if (name.startsWith('J')) {
          state.pc = set('PC', state.rdm, 'PC ← RDM');
        } else {
          state.rem = set('REM', state.rdm, 'REM ← RDM');
          if (name === 'STA') {
            state.rdm = set('RDM', state.ac, 'RDM ← AC');
            write(state.rem, state.rdm);
            micro.push({rtl: 'MEM(REM) ← RDM'});
          } else {
            const v = loadData();
            const result = name === 'LDA' ? v : name === 'ADD' ? byte(state.ac + v) : name === 'OR' ? state.ac | v : state.ac & v;
            const rtl = {LDA: 'AC ← RDM', ADD: 'AC ← AC + RDM', OR: 'AC ← AC OR RDM', AND: 'AC ← AC AND RDM'}[name];
            state.ac = set('AC', result, `${rtl}; N, Z`);
            nz(state.ac);
          }
        }
      }
    } else if (name === 'NOT') {
      state.ac = set('AC', byte(~state.ac), 'AC ← NOT AC; N, Z');
      nz(state.ac);
    } else if (name === 'HLT') {
      state.halted = true;
      micro.push({rtl: 'HLT'});
    } else {
      micro.push({rtl: 'NOP'});
    }
  } else {
    const name = d.name;
    const regName = d.reg !== undefined ? REGISTER_NAMES[d.reg] : null;
    const regKey = d.reg !== undefined ? REG_KEYS[d.reg] : null;
    if ((d.kind === 'reg' || d.kind === 'regmem') && d.reg === 3) {
      if (d.kind === 'regmem') operandByte = m[state.pc];
      state.halted = true;
      state.error = {code: 'INVALID_REGISTER', address};
      micro.push({rtl: 'rr = 11 ⇒ HLT'});
    } else if (d.kind === 'none') {
      if (name === 'HLT') { state.halted = true; micro.push({rtl: 'HLT'}); } else micro.push({rtl: 'NOP'});
    } else if (d.kind === 'reg') {
      const r = state[regKey];
      let v;
      if (name === 'NOT') { v = byte(~r); micro.push({rtl: `${regName} ← NOT ${regName}; N, Z`, reg: regName, value: v}); }
      else if (name === 'NEG') { v = byte(-r); state.c = r === 0 ? 1 : 0; micro.push({rtl: `${regName} ← 0 − ${regName}; N, Z, C`, reg: regName, value: v}); }
      else { state.c = r & 1; v = r >> 1; micro.push({rtl: `C ← ${regName}[0]; ${regName} ← ${regName} >> 1; N, Z`, reg: regName, value: v}); }
      state[regKey] = v;
      nz(v);
    } else {
      // Operando com modo de endereçamento.
      const mode = d.mode;
      const isJump = d.kind === 'jump';
      const taken = !isJump || name === 'JMP' || name === 'JSR' || (name === 'JN' && state.n) || (name === 'JZ' && state.z) || (name === 'JC' && state.c);
      if (isJump && (mode === 2 || !taken)) {
        operandByte = m[state.pc];
        skipOperand();
      } else {
        if (mode === 2) {
          // Imediato: o operando é o próprio 2º byte (endereço PC + 1 da instrução).
          operandByte = m[state.pc];
          state.rem = set('REM', state.pc, 'REM ← PC');
          state.pc = byte(state.pc + 1);
          micro.push({rtl: 'PC ← PC + 1', reg: 'PC', value: state.pc});
        } else {
          operandByte = fetchOperand();
          if (mode === 0) state.rem = set('REM', state.rdm, 'REM ← RDM');
          else if (mode === 1) {
            state.rem = set('REM', state.rdm, 'REM ← RDM');
            loadData();
            state.rem = set('REM', state.rdm, 'REM ← RDM');
          } else state.rem = set('REM', byte(state.rdm + state.rx), 'REM ← RDM + RX');
        }
        if (isJump) {
          if (name === 'JSR') {
            state.rdm = set('RDM', state.pc, 'RDM ← PC');
            write(state.rem, state.rdm);
            micro.push({rtl: 'MEM(REM) ← RDM'});
            state.pc = set('PC', byte(state.rem + 1), 'PC ← REM + 1');
          } else state.pc = set('PC', state.rem, 'PC ← REM');
        } else if (name === 'STR') {
          state.rdm = set('RDM', state[regKey], `RDM ← ${regName}`);
          write(state.rem, state.rdm);
          micro.push({rtl: 'MEM(REM) ← RDM'});
        } else {
          const v = loadData();
          const r = state[regKey];
          let result;
          let rtl;
          if (name === 'LDR') { result = v; rtl = `${regName} ← RDM; N, Z`; }
          else if (name === 'ADD') { result = byte(r + v); state.c = r + v > 255 ? 1 : 0; rtl = `${regName} ← ${regName} + RDM; N, Z, C`; }
          else if (name === 'SUB') { result = byte(r - v); state.c = r >= v ? 1 : 0; rtl = `${regName} ← ${regName} − RDM; N, Z, C`; }
          else if (name === 'OR') { result = r | v; rtl = `${regName} ← ${regName} OR RDM; N, Z`; }
          else { result = r & v; rtl = `${regName} ← ${regName} AND RDM; N, Z`; }
          state[regKey] = set(regName, result, rtl);
          nz(result);
        }
      }
    }
  }

  state.instructions++;
  const bytes = d.size === 2 ? [first, operandByte ?? m[byte(address + 1)]] : [first];
  return {
    address, bytes, name: d.name, text: formatInstruction(state.machine, bytes), micro, reads, writes,
    halted: state.halted, error: state.error
  };
}

/**
 * Executa até HLT, erro, ponto de parada ou limite de instruções.
 * Devolve {steps, reason: 'halt' | 'error' | 'breakpoint' | 'limit', last}.
 */
export function run(state, {maxSteps = 100000, breakpoints = null} = {}) {
  let steps = 0;
  let last = null;
  while (!state.halted && steps < maxSteps) {
    if (steps > 0 && breakpoints && breakpoints.has(state.pc)) return {steps, reason: 'breakpoint', last};
    last = step(state);
    steps++;
  }
  return {steps, reason: state.error ? 'error' : state.halted ? 'halt' : 'limit', last};
}

// ---------------------------------------------------------------- desmontador
/** Texto em assembly de uma instrução já lida (bytes = [1º] ou [1º, 2º]). */
export function formatInstruction(machine, bytes) {
  const d = decode(machine, bytes[0]);
  if (machine === 'neander') return d.size === 2 ? `${d.name} ${bytes[1]}` : d.name;
  const reg = d.reg !== undefined ? (d.reg === 3 ? '?' : REGISTER_NAMES[d.reg].slice(1)) : null;
  if (d.kind === 'none') return d.name;
  if (d.kind === 'reg') return `${d.name} ${reg}`;
  const v = bytes[1];
  const operand = d.mode === 0 ? `${v}` : d.mode === 1 ? `${v},I` : d.mode === 2 ? `#${v}` : `${v},X`;
  return d.kind === 'jump' ? `${d.name} ${operand}` : `${d.name} ${reg} ${operand}`;
}

/** Desmonta a instrução que começa no endereço dado: {text, size, name}. */
export function disassemble(machine, memory, address) {
  const first = memory[byte(address)];
  const d = decode(machine, first);
  const bytes = d.size === 2 ? [first, memory[byte(address + 1)]] : [first];
  return {text: formatInstruction(machine, bytes), size: d.size, name: d.name};
}

// ---------------------------------------------------------------- montador
class AsmError extends Error {
  constructor(code, params = {}) { super(code); this.code = code; this.params = params; }
}
const fail = (code, params) => { throw new AsmError(code, params); };

const ESCAPES = {n: 10, t: 9, r: 13, '\\': 92, "'": 39, 0: 0};

/** Divide a linha em campos, respeitando aspas simples; para no ';' fora de aspas. */
export function tokenize(line) {
  const tokens = [];
  let current = '';
  let quoted = false;
  const push = () => { if (current) tokens.push(current); current = ''; };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      current += ch;
      if (ch === '\\' && i + 1 < line.length) { current += line[++i]; continue; }
      if (ch === "'") quoted = false;
      continue;
    }
    if (ch === ';') break;
    if (ch === "'") { quoted = true; current += ch; continue; }
    if (ch === ' ' || ch === '\t' || ch === ',') { push(); continue; }
    current += ch;
  }
  if (quoted) fail('BAD_STRING', {text: current});
  push();
  return tokens;
}

function parseCharLiteral(text) {
  const inner = text.slice(1, -1);
  if (inner.length === 1 && inner !== '\\') return inner.charCodeAt(0);
  if (inner.length === 2 && inner[0] === '\\' && Object.hasOwn(ESCAPES, inner[1])) return ESCAPES[inner[1]];
  return null;
}

/** Valor de um termo: decimal, hexadecimal (h1F, 0x1F), caractere ('A') ou símbolo. */
function termValue(text, symbols, pass) {
  if (/^\d+$/.test(text)) return Number(text);
  if (/^0x[0-9a-f]+$/i.test(text)) return parseInt(text.slice(2), 16);
  if (/^h[0-9a-f]+$/i.test(text)) return parseInt(text.slice(1), 16);
  if (/^'.*'$/.test(text) && text.length >= 3) {
    const v = parseCharLiteral(text);
    if (v === null) fail('BAD_NUMBER', {text});
    return v;
  }
  if (/^[A-Za-z_]\w*$/.test(text)) {
    const key = text.toUpperCase();
    if (symbols.has(key)) return symbols.get(key);
    if (pass === 1) return null;
    fail('UNDEFINED_SYMBOL', {name: text});
  }
  fail('BAD_NUMBER', {text});
}

/** Expressão: termo, -termo ou termo op termo (op = + − * /), sem precedência. */
function evaluate(text, symbols, pass) {
  let s = text;
  let sign = 1;
  if (s.startsWith('-')) { sign = -1; s = s.slice(1); }
  const match = /^('(?:\\.|[^'])'|[^+\-*/]+)([+\-*/])('(?:\\.|[^'])'|[^+\-*/]+)$/.exec(s);
  if (!match) {
    const v = termValue(s, symbols, pass);
    return v === null ? null : sign * v;
  }
  const a = termValue(match[1], symbols, pass);
  const b = termValue(match[3], symbols, pass);
  if (a === null || b === null) return null;
  const left = sign * a;
  if (match[2] === '+') return left + b;
  if (match[2] === '-') return left - b;
  if (match[2] === '*') return left * b;
  if (b === 0) fail('BAD_NUMBER', {text});
  return Math.trunc(left / b);
}

function checkByte(value) {
  if (value < -128 || value > 255) fail('VALUE_RANGE', {value});
  return byte(value);
}
function checkAddress(value) {
  if (value < 0 || value > 255) fail('ADDRESS_RANGE', {value});
  return value;
}

const REGISTER_TOKENS = {A: 0, RA: 0, B: 1, RB: 1, X: 2, RX: 2};
const DIRECTIVES = new Set(['ORG', 'EQU', 'DB', 'DAB', 'END']);

/** Operando do Ramsés → {mode, expr}. tokens = campos depois do mnemônico (e do registrador). */
function parseRamsesOperand(tokens, name) {
  if (tokens.length === 0) fail('OPERAND_COUNT', {name});
  if (tokens.length > 2) fail('OPERAND_COUNT', {name});
  const [first, suffix] = tokens;
  if (first.startsWith('#')) {
    if (suffix !== undefined) fail('OPERAND_COUNT', {name});
    return {mode: 2, expr: first.slice(1)};
  }
  if (suffix === undefined) return {mode: 0, expr: first};
  const s = suffix.toUpperCase();
  if (s === 'I') return {mode: 1, expr: first};
  if (s === 'X') return {mode: 3, expr: first};
  fail('BAD_MODE', {text: suffix});
}

/** Analisa a linha (sem avaliar expressões): {label, mnemonic, size, emit(symbols, pass)}. */
function parseLine(tokens, machine, isa) {
  let label = null;
  let rest = tokens;
  if (rest.length && rest[0].endsWith(':')) {
    label = rest[0].slice(0, -1);
    if (!/^[A-Za-z_]\w*$/.test(label)) fail('BAD_LABEL', {name: label});
    rest = rest.slice(1);
  } else if (rest.length > 1 && rest[1].toUpperCase() === 'EQU') {
    // Forma "NOME EQU valor" sem os dois-pontos.
    label = rest[0];
    if (!/^[A-Za-z_]\w*$/.test(label)) fail('BAD_LABEL', {name: label});
    rest = rest.slice(1);
  }
  if (rest.length === 0) return {label, kind: 'empty'};
  const mnemonic = rest[0].toUpperCase();
  const args = rest.slice(1);

  if (DIRECTIVES.has(mnemonic)) {
    if (mnemonic === 'END') return {label, kind: 'end'};
    if (mnemonic === 'ORG' || mnemonic === 'EQU') {
      if (args.length !== 1) fail('OPERAND_COUNT', {name: mnemonic});
      if (mnemonic === 'EQU' && !label) fail('EQU_LABEL');
      return {label, kind: mnemonic.toLowerCase(), expr: args[0]};
    }
    if (mnemonic === 'DB') {
      if (args.length !== 1) fail('OPERAND_COUNT', {name: mnemonic});
      return {label, kind: 'data', items: args};
    }
    // DAB: lista, [n] ou 'texto'
    if (args.length === 0) fail('OPERAND_COUNT', {name: mnemonic});
    if (args.length === 1 && /^\[.+\]$/.test(args[0])) return {label, kind: 'reserve', expr: args[0].slice(1, -1)};
    return {label, kind: 'data', items: args, strings: true};
  }

  const def = isa.instructions.find(i => i.name === mnemonic);
  if (!def) fail('UNKNOWN_MNEMONIC', {name: rest[0]});
  if (machine === 'neander') {
    if (def.size === 1) {
      if (args.length) fail('OPERAND_COUNT', {name: mnemonic});
      return {label, kind: 'instr', size: 1, encode: () => [def.op << 4]};
    }
    if (args.length !== 1) fail(args.length > 1 && /^[IX]$/i.test(args[1]) ? 'MODE_NOT_ALLOWED' : 'OPERAND_COUNT', {name: mnemonic});
    if (args[0].startsWith('#')) fail('MODE_NOT_ALLOWED', {name: mnemonic});
    const expr = args[0];
    return {label, kind: 'instr', size: 2, encode: (symbols, pass) => {
      const v = evaluate(expr, symbols, pass);
      return [def.op << 4, v === null ? 0 : checkAddress(v)];
    }};
  }
  // Ramsés
  const register = token => {
    const r = REGISTER_TOKENS[token?.toUpperCase()];
    if (r === undefined) fail('BAD_REGISTER', {name: token ?? ''});
    return r;
  };
  if (def.kind === 'none') {
    if (args.length) fail('OPERAND_COUNT', {name: mnemonic});
    return {label, kind: 'instr', size: 1, encode: () => [def.op << 4]};
  }
  if (def.kind === 'reg') {
    if (args.length !== 1) fail('OPERAND_COUNT', {name: mnemonic});
    const r = register(args[0]);
    return {label, kind: 'instr', size: 1, encode: () => [(def.op << 4) | (r << 2)]};
  }
  let r = 0;
  let operandTokens = args;
  if (def.kind === 'regmem') {
    if (args.length < 2) fail('OPERAND_COUNT', {name: mnemonic});
    r = register(args[0]);
    operandTokens = args.slice(1);
  }
  const {mode, expr} = parseRamsesOperand(operandTokens, mnemonic);
  if (def.kind === 'jump' && mode === 2) fail('IMMEDIATE_JUMP', {name: mnemonic});
  return {label, kind: 'instr', size: 2, encode: (symbols, pass) => {
    const v = evaluate(expr, symbols, pass);
    const second = v === null ? 0 : mode === 2 ? checkByte(v) : checkAddress(v);
    return [(def.op << 4) | (r << 2) | mode, second];
  }};
}

function dataBytes(item, symbols, pass, allowStrings) {
  if (allowStrings && /^'.*'$/.test(item) && item.length >= 2) {
    const v = item.length >= 3 ? parseCharLiteral(item) : null;
    if (v !== null) return [v];
    const out = [];
    const inner = item.slice(1, -1);
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '\\' && i + 1 < inner.length && Object.hasOwn(ESCAPES, inner[i + 1])) { out.push(ESCAPES[inner[++i]]); continue; }
      const code = inner.charCodeAt(i);
      if (code > 255) fail('BAD_STRING', {text: item});
      out.push(code);
    }
    return out;
  }
  const v = evaluate(item, symbols, pass);
  return [v === null ? 0 : checkByte(v)];
}

/**
 * Monta um programa de duas passagens.
 * Devolve {ok, memory, errors: [{line, code, params}], symbols: {NOME: valor},
 *          labels: {endereço: rótulo como escrito} (sem os de EQU),
 *          listing: [{line, address, bytes, source}], kinds: Array(256) de
 *          'code' | 'operand' | 'data' | null, lineOf: Int16Array(256) (-1 = nenhuma)}.
 * Linhas são numeradas a partir de 1.
 */
export function assemble(source, machine) {
  const isa = machineOf(machine);
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const errors = [];
  const symbols = new Map();
  const labels = {};
  const parsed = [];

  // Passagem 1: análise, tamanhos e tabela de símbolos.
  let address = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    try {
      const p = parseLine(tokenize(lines[i]), machine, isa);
      p.line = lineNo;
      p.source = lines[i];
      if (p.label) {
        const key = p.label.toUpperCase();
        if (symbols.has(key)) fail('DUPLICATE_LABEL', {name: p.label});
        if (p.kind !== 'equ' && p.kind !== 'org') { symbols.set(key, address); labels[address] ??= p.label; }
      }
      if (p.kind === 'end') { parsed.push(p); break; }
      if (p.kind === 'org') {
        const v = evaluate(p.expr, symbols, 1);
        if (v === null) fail('FORWARD_REF', {text: p.expr});
        address = checkAddress(v);
        if (p.label) { symbols.set(p.label.toUpperCase(), address); labels[address] ??= p.label; }
      } else if (p.kind === 'equ') {
        const v = evaluate(p.expr, symbols, 1);
        if (v === null) fail('FORWARD_REF', {text: p.expr});
        symbols.set(p.label.toUpperCase(), v);
      } else if (p.kind === 'reserve') {
        const n = evaluate(p.expr, symbols, 1);
        if (n === null) fail('FORWARD_REF', {text: p.expr});
        if (!Number.isInteger(n) || n < 0) fail('VALUE_RANGE', {value: n});
        p.address = address;
        p.size = n;
        address += n;
      } else if (p.kind === 'data') {
        p.address = address;
        p.size = p.items.reduce((s, item) => s + (p.strings && /^'.*'$/.test(item) ? dataBytes(item, symbols, 1, true).length : 1), 0);
        address += p.size;
      } else if (p.kind === 'instr') {
        p.address = address;
        address += p.size;
      }
      if (address > MEMORY_SIZE) fail('MEMORY_OVERFLOW');
      parsed.push(p);
    } catch (error) {
      if (!(error instanceof AsmError)) throw error;
      errors.push({line: lineNo, code: error.code, params: error.params});
    }
  }

  // Passagem 2: geração do código.
  const memory = new Uint8Array(MEMORY_SIZE);
  const kinds = new Array(MEMORY_SIZE).fill(null);
  const lineOf = new Int16Array(MEMORY_SIZE).fill(-1);
  const listing = [];
  for (const p of parsed) {
    if (p.kind !== 'instr' && p.kind !== 'data' && p.kind !== 'reserve') continue;
    try {
      let bytes;
      if (p.kind === 'instr') bytes = p.encode(symbols, 2);
      else if (p.kind === 'reserve') bytes = new Array(p.size).fill(0);
      else bytes = p.items.flatMap(item => dataBytes(item, symbols, 2, p.strings));
      for (let k = 0; k < bytes.length; k++) {
        const a = p.address + k;
        if (kinds[a] !== null) fail('OVERLAP', {address: a});
      }
      bytes.forEach((b, k) => {
        const a = p.address + k;
        memory[a] = b;
        kinds[a] = p.kind === 'instr' ? (k === 0 ? 'code' : 'operand') : 'data';
        lineOf[a] = p.line;
      });
      listing.push({line: p.line, address: p.address, bytes, source: p.source});
    } catch (error) {
      if (!(error instanceof AsmError)) throw error;
      errors.push({line: p.line, code: error.code, params: error.params});
    }
  }
  errors.sort((a, b) => a.line - b.line);
  return {ok: errors.length === 0, memory, errors, symbols: Object.fromEntries(symbols), labels, listing, kinds, lineOf};
}
