import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  assemble, createState, step, run, decode, disassemble, formatInstruction, tokenize, resetRegisters, MACHINES
} from '../assets/js/core/hypothetical-cpu.js';
import {
  EXAMPLES, DEFAULT_EXAMPLE, MACHINE_IDS, SPEEDS, createSession, load, reset, stepOnce, runToEnd, poke, signed
} from '../simulators/digital-electronics/hypothetical-cpu/model.js';

const asm = (src, machine) => {
  const a = assemble(src, machine);
  assert.deepEqual(a.errors, [], JSON.stringify(a.errors));
  return a;
};
const bytesAt = (a, from, n) => Array.from(a.memory.slice(from, from + n));
/** Monta, executa até parar e devolve o estado. */
const exec = (src, machine, setup = {}) => {
  const s = createState(machine, asm(src, machine).memory);
  Object.assign(s, setup);
  const r = run(s, {maxSteps: 10000});
  return {s, r};
};
const errorCodes = (src, machine) => assemble(src, machine).errors.map(e => e.code);

test('as duas máquinas: registradores, flags e conjuntos de instruções', () => {
  assert.deepEqual(MACHINES.neander.instructions.map(i => i.name), ['NOP', 'STA', 'LDA', 'ADD', 'OR', 'AND', 'NOT', 'JMP', 'JN', 'JZ', 'HLT']);
  assert.deepEqual(MACHINES.ramses.instructions.map(i => i.name),
    ['NOP', 'STR', 'LDR', 'ADD', 'OR', 'AND', 'NOT', 'SUB', 'JMP', 'JN', 'JZ', 'JC', 'JSR', 'NEG', 'SHR', 'HLT']);
  assert.deepEqual(MACHINES.ramses.flags, ['N', 'Z', 'C']);
  const s = createState('ramses');
  assert.equal(s.mem.length, 256);
  assert.deepEqual([s.pc, s.ra, s.rb, s.rx, s.n, s.z, s.c], [0, 0, 0, 0, 0, 1, 0]);
  assert.throws(() => createState('cesar'), RangeError);
});

test('Neander: codificação das 11 instruções (código nos 4 bits altos)', () => {
  const a = asm('NOP\nSTA 128\nLDA 129\nADD 130\nOR 131\nAND 132\nNOT\nJMP 0\nJN 1\nJZ 2\nHLT', 'neander');
  assert.deepEqual(bytesAt(a, 0, 19), [0x00, 0x10, 128, 0x20, 129, 0x30, 130, 0x40, 131, 0x50, 132, 0x60, 0x80, 0, 0x90, 1, 0xA0, 2, 0xF0]);
  assert.deepEqual(a.kinds.slice(0, 4), ['code', 'code', 'operand', 'code']);
  assert.equal(a.lineOf[3], 3);
  // Decodificação usa só os 4 bits altos; códigos não definidos executam como NOP de 1 byte.
  assert.deepEqual(decode('neander', 0x2F), {name: 'LDA', size: 2, defined: true});
  assert.deepEqual(decode('neander', 0x70), {name: 'NOP', size: 1, defined: false});
});

test('Neander: aritmética de 8 bits e flags N e Z', () => {
  // 100 + 200 = 300 → 44 (o Neander não tem carry); 44 é positivo e não nulo.
  let {s} = exec('LDA 128\nADD 129\nSTA 130\nHLT\nORG 128\nDB 100\nDB 200\nDB 0', 'neander');
  assert.equal(s.ac, 44);
  assert.equal(s.mem[130], 44);
  assert.deepEqual([s.n, s.z], [0, 0]);
  // NOT 0 = 255 (−1): N = 1.
  ({s} = exec('NOT\nHLT', 'neander'));
  assert.deepEqual([s.ac, s.n, s.z], [255, 1, 0]);
  // AND que zera: Z = 1. OR: 0xF0 | 0x0F = 0xFF.
  ({s} = exec('LDA 10\nAND 11\nHLT\nORG 10\nDB hF0\nDB h0F', 'neander'));
  assert.deepEqual([s.ac, s.n, s.z], [0, 0, 1]);
  ({s} = exec('LDA 10\nOR 11\nHLT\nORG 10\nDB 0xF0\nDB 0x0F', 'neander'));
  assert.equal(s.ac, 255);
  // STA não altera as flags.
  ({s} = exec('LDA 10\nSTA 11\nHLT\nORG 10\nDB 0', 'neander'));
  assert.deepEqual([s.n, s.z], [0, 1]);
});

test('Neander: desvios condicionais, acessos à memória e microoperações', () => {
  // AC = −1 → JN desvia; JZ com Z = 0 não desvia.
  const src = 'LDA 20\nJZ 10\nJN 12\nHLT\nORG 10\nHLT\nNOP\nORG 12\nLDA 21\nHLT\nORG 20\nDB 255\nDB 7';
  const s = createState('neander', asm(src, 'neander').memory);
  const r1 = step(s);
  assert.equal(r1.text, 'LDA 20');
  assert.deepEqual(r1.micro.map(m => m.rtl), [
    'REM ← PC', 'RDM ← MEM(REM); PC ← PC + 1', 'RI ← RDM',
    'REM ← PC', 'RDM ← MEM(REM); PC ← PC + 1', 'REM ← RDM', 'RDM ← MEM(REM)', 'AC ← RDM; N, Z'
  ]);
  assert.deepEqual(r1.reads, [0, 1, 20]);
  const r2 = step(s); // JZ 10 não desvia: só a busca do código é acesso à memória
  assert.equal(s.pc, 4);
  assert.deepEqual(r2.reads, [2]);
  assert.equal(r2.text, 'JZ 10');
  const r3 = step(s); // JN 12 desvia
  assert.equal(s.pc, 12);
  assert.deepEqual(r3.micro.at(-1), {rtl: 'PC ← RDM', reg: 'PC', value: 12});
  run(s);
  assert.equal(s.ac, 7);
  assert.equal(s.instructions, 5);
  assert.equal(s.accesses, 3 + 1 + 2 + 3 + 1);
  assert.equal(step(s), null); // parada
});

test('Neander: PC e endereços são módulo 256', () => {
  const s = createState('neander');
  s.mem[255] = 0x60; // NOT no último endereço
  s.pc = 255;
  step(s);
  assert.equal(s.pc, 0);
  const t = createState('neander');
  t.mem[255] = 0x20; t.mem[0] = 9; t.mem[9] = 77; // LDA com operando em 0
  t.pc = 255;
  step(t);
  assert.equal(t.ac, 77);
  assert.equal(t.pc, 1);
});

test('Ramsés: formato oooo rr mm e os quatro modos de endereçamento', () => {
  const a = asm('LDR A 128\nLDR B 128,I\nLDR X #5\nADD A 10,X\nSTR B 200\nJMP 0\nJSR 9,X\nNOT X\nNEG B\nSHR A\nHLT', 'ramses');
  assert.deepEqual(bytesAt(a, 0, 19), [
    0x20, 128, 0x25, 128, 0x2A, 5, 0x33, 10, 0x14, 200, 0x80, 0, 0xC3, 9, 0x68, 0xD4, 0xE0, 0xF0, 0
  ]);
  assert.deepEqual(decode('ramses', 0x2B), {name: 'LDR', size: 2, kind: 'regmem', defined: true, reg: 2, mode: 3});
  // RA/RB/RX e minúsculas também valem.
  assert.deepEqual(bytesAt(asm('ldr rb #1\nadd rx 3,x', 'ramses'), 0, 4), [0x26, 1, 0x3B, 3]);

  // Direto, indireto, imediato e indexado lendo o mesmo valor 42.
  const memSrc = 'ORG 100\nDB 120\nORG 120\nDB 42\nORG 0\n';
  for (const [operand, setup] of [['120', {}], ['100,I', {}], ['#42', {}], ['115,X', {rx: 5}], ['250,X', {rx: 126}]]) {
    const {s} = exec(`${memSrc}LDR A ${operand}\nHLT`, 'ramses', setup);
    assert.equal(s.ra, 42, operand);
  }
});

test('Ramsés: flags de ADD e SUB (C de SUB é o inverso do borrow)', () => {
  const flags = s => [s.n, s.z, s.c];
  // 200 + 100 = 300 → 44 com carry.
  let {s} = exec('LDR A #200\nADD A #100\nHLT', 'ramses');
  assert.equal(s.ra, 44); assert.deepEqual(flags(s), [0, 0, 1]);
  // 0x85 + 0x93 = 0x118 → 0x18, C = 1 (exemplo das notas de aula do Ramsés).
  ({s} = exec('LDR A #h85\nADD A #h93\nHLT', 'ramses'));
  assert.equal(s.ra, 0x18); assert.equal(s.c, 1);
  // 0x45 − 0x30 = 0x15: não houve borrow → C = 1.
  ({s} = exec('LDR A #h45\nSUB A #h30\nHLT', 'ramses'));
  assert.equal(s.ra, 0x15); assert.deepEqual(flags(s), [0, 0, 1]);
  // 3 − 5 = −2 (254): houve borrow → C = 0, N = 1.
  ({s} = exec('LDR B #3\nSUB B #5\nHLT', 'ramses'));
  assert.equal(s.rb, 254); assert.deepEqual(flags(s), [1, 0, 0]);
  // 7 − 7 = 0: Z = 1, C = 1.
  ({s} = exec('LDR X #7\nSUB X #7\nHLT', 'ramses'));
  assert.deepEqual(flags(s), [0, 1, 1]);
  // LDR, OR, AND e NOT não mexem no carry.
  ({s} = exec('LDR A #200\nADD A #100\nLDR A #0\nOR A #128\nHLT', 'ramses'));
  assert.equal(s.ra, 128); assert.deepEqual(flags(s), [1, 0, 1]);
});

test('Ramsés: NOT, NEG e SHR', () => {
  let {s} = exec('LDR A #h0F\nNOT A\nHLT', 'ramses');
  assert.equal(s.ra, 0xF0); assert.equal(s.n, 1);
  // NEG: 0 − 5 = 251, com borrow → C = 0; NEG 0 = 0 sem borrow → C = 1.
  ({s} = exec('LDR B #5\nNEG B\nHLT', 'ramses'));
  assert.deepEqual([s.rb, s.n, s.z, s.c], [251, 1, 0, 0]);
  ({s} = exec('LDR B #0\nNEG B\nHLT', 'ramses'));
  assert.deepEqual([s.rb, s.z, s.c], [0, 1, 1]);
  // NEG de −128 continua −128.
  ({s} = exec('LDR A #128\nNEG A\nHLT', 'ramses'));
  assert.equal(s.ra, 128);
  // SHR: bit 0 vai para o carry, 0 entra no bit 7.
  ({s} = exec('LDR X #h81\nSHR X\nHLT', 'ramses'));
  assert.deepEqual([s.rx, s.n, s.c], [0x40, 0, 1]);
  ({s} = exec('LDR X #1\nSHR X\nHLT', 'ramses'));
  assert.deepEqual([s.rx, s.z, s.c], [0, 1, 1]);
});

test('Ramsés: desvios, modo imediato como NOP e JSR', () => {
  // JC só desvia com C = 1; JZ e JN pelos flags correntes.
  let {s} = exec('LDR A #255\nADD A #1\nJC 10\nHLT\nORG 10\nLDR B #9\nHLT', 'ramses');
  assert.equal(s.rb, 9);
  ({s} = exec('LDR A #1\nADD A #1\nJC 10\nHLT\nORG 10\nLDR B #9\nHLT', 'ramses'));
  assert.equal(s.rb, 0);
  // Desvio indireto e indexado.
  ({s} = exec('JMP 50,I\nORG 50\nDB 60\nORG 60\nLDR A #1\nHLT', 'ramses'));
  assert.equal(s.ra, 1);
  ({s} = exec('LDR X #10\nJMP 50,X\nHLT\nORG 60\nLDR A #2\nHLT', 'ramses'));
  assert.equal(s.ra, 2);
  // Código de desvio com modo imediato (0x82) na memória: NOP que ignora o 2º byte.
  const t = createState('ramses');
  t.mem.set([0x82, 40, 0xF0]);
  const r = step(t);
  assert.equal(r.text, 'JMP #40');
  assert.equal(t.pc, 2);
  assert.deepEqual(r.reads, [0]);
  // JSR: MEM(end) ← PC (retorno) e PC ← end + 1; retorno por JMP end,I.
  const u = createState('ramses', asm('JSR 20\nHLT\nORG 20\nDB 0\nLDR A #5\nJMP 20,I', 'ramses').memory);
  const j = step(u);
  assert.equal(u.mem[20], 2);
  assert.equal(u.pc, 21);
  assert.deepEqual(j.writes, [20]);
  run(u);
  assert.equal(u.ra, 5);
  assert.equal(u.pc, 3);
});

test('Ramsés: STR com modos e registrador 11', () => {
  let {s} = exec('LDR A #9\nLDR X #3\nSTR A 100,X\nSTR A 50,I\nHLT\nORG 50\nDB 70', 'ramses');
  assert.equal(s.mem[103], 9);
  assert.equal(s.mem[70], 9);
  // STR imediato grava no próprio 2º byte da instrução (endereço PC + 1).
  ({s} = exec('LDR B #77\nSTR B #0\nHLT', 'ramses'));
  assert.equal(s.mem[3], 77);
  // Registrador 11 em instrução com registrador: para com erro.
  const t = createState('ramses');
  t.mem.set([0x2C, 5]);
  const r = step(t);
  assert.equal(t.halted, true);
  assert.deepEqual(t.error, {code: 'INVALID_REGISTER', address: 0});
  assert.equal(r.text, 'LDR ? 5');
  assert.equal(run(createState('ramses', [0x6C])).reason, 'error');
});

test('desmontador e formatação', () => {
  assert.equal(formatInstruction('ramses', [0x25, 128]), 'LDR B 128,I');
  assert.equal(formatInstruction('ramses', [0x3B, 4]), 'ADD X 4,X');
  assert.equal(formatInstruction('ramses', [0x72, 1]), 'SUB A #1');
  assert.equal(formatInstruction('ramses', [0xC1, 30]), 'JSR 30,I');
  assert.equal(formatInstruction('ramses', [0xE4]), 'SHR B');
  assert.equal(formatInstruction('neander', [0x30, 7]), 'ADD 7');
  const mem = new Uint8Array(256);
  mem.set([0x60, 0x20], 254);
  mem[0] = 128;
  // A instrução que começa no último endereço lê o operando no endereço 0.
  assert.deepEqual(disassemble('neander', mem, 255), {text: 'LDA 128', size: 2, name: 'LDA'});
  // Montar → desmontar → montar reproduz os mesmos bytes.
  const src = 'LDR A 1\nLDR B 2,I\nLDR X #3\nADD A 4,X\nSUB B #250\nOR X 5\nAND A 6\nNOT B\nNEG X\nSHR A\nSTR B 7\nJMP 8\nJN 9,I\nJZ 10,X\nJC 11\nJSR 12\nNOP\nHLT';
  const a = asm(src, 'ramses');
  const lines = [];
  for (let addr = 0; addr < 31;) { const d = disassemble('ramses', a.memory, addr); lines.push(d.text); addr += d.size; }
  assert.deepEqual(bytesAt(asm(lines.join('\n'), 'ramses'), 0, 31), bytesAt(a, 0, 31));
});

test('montador: rótulos, números, caracteres, expressões e diretivas', () => {
  assert.deepEqual(tokenize("MSG: DAB 'a, b', 'c' ; texto"), ['MSG:', 'DAB', "'a, b'", "'c'"]);
  const a = asm(`
TAM     EQU 3
        ORG 10
INICIO: LDA DADOS+1     ; endereço calculado
        JMP INICIO
DADOS:  DAB 1, h1F, 0x20, -1, 'A'
FILA:   DAB [TAM]
TEXTO:  DAB 'Oi\\n'
DOBRO:  DB TAM*2
FIM     EQU FILA-DADOS
        DB FIM
        END
        DB 99`, 'neander');
  assert.equal(a.symbols.INICIO, 10);
  assert.equal(a.symbols.DADOS, 14);
  assert.equal(a.symbols.TAM, 3);
  assert.equal(a.labels[14], 'DADOS');
  assert.equal(a.labels[3], undefined); // EQU não é endereço
  assert.deepEqual(bytesAt(a, 10, 4), [0x20, 15, 0x80, 10]);
  assert.deepEqual(bytesAt(a, 14, 5), [1, 31, 32, 255, 65]);
  assert.deepEqual(bytesAt(a, 19, 3), [0, 0, 0]);
  assert.equal(a.symbols.TEXTO, 22);
  assert.deepEqual(bytesAt(a, 22, 3), [79, 105, 10]);
  assert.equal(a.memory[25], 6);
  assert.equal(a.memory[26], 5);
  assert.equal(a.memory[27], 0); // depois de END nada é montado
  assert.deepEqual(a.kinds.slice(18, 20), ['data', 'data']);
  // Rótulos não diferenciam maiúsculas e minúsculas; referência adiante funciona.
  assert.deepEqual(bytesAt(asm('jmp Fim\nfim: hlt', 'neander'), 0, 3), [0x80, 2, 0xF0]);
});

test('montador: erros com linha e código', () => {
  assert.deepEqual(errorCodes('LDB 10', 'neander'), ['UNKNOWN_MNEMONIC']);
  assert.deepEqual(errorCodes('LDA', 'neander'), ['OPERAND_COUNT']);
  assert.deepEqual(errorCodes('HLT 3', 'neander'), ['OPERAND_COUNT']);
  assert.deepEqual(errorCodes('LDA #3', 'neander'), ['MODE_NOT_ALLOWED']);
  assert.deepEqual(errorCodes('LDA 3,I', 'neander'), ['MODE_NOT_ALLOWED']);
  assert.deepEqual(errorCodes('LDA 256', 'neander'), ['ADDRESS_RANGE']);
  assert.deepEqual(errorCodes('JMP NADA', 'neander'), ['UNDEFINED_SYMBOL']);
  assert.deepEqual(errorCodes('A: NOP\na: NOP', 'neander'), ['DUPLICATE_LABEL']);
  assert.deepEqual(errorCodes('DB 300', 'neander'), ['VALUE_RANGE']);
  assert.deepEqual(errorCodes('DB 12x', 'neander'), ['BAD_NUMBER']);
  assert.deepEqual(errorCodes("DAB 'abc", 'neander'), ['BAD_STRING']);
  assert.deepEqual(errorCodes('ORG DEPOIS\nDEPOIS: NOP', 'neander'), ['FORWARD_REF']);
  assert.deepEqual(errorCodes('EQU 3', 'neander'), ['EQU_LABEL']);
  assert.deepEqual(errorCodes('ORG 255\nLDA 1', 'neander'), ['MEMORY_OVERFLOW']);
  assert.deepEqual(errorCodes('ORG 5\nDB 1\nORG 5\nDB 2', 'neander'), ['OVERLAP']);
  assert.deepEqual(errorCodes('1A: NOP', 'neander'), ['BAD_LABEL']);
  assert.deepEqual(errorCodes('LDR Q 10', 'ramses'), ['BAD_REGISTER']);
  assert.deepEqual(errorCodes('LDR A', 'ramses'), ['OPERAND_COUNT']);
  assert.deepEqual(errorCodes('LDR A 10,Y', 'ramses'), ['BAD_MODE']);
  assert.deepEqual(errorCodes('JMP #10', 'ramses'), ['IMMEDIATE_JUMP']);
  assert.deepEqual(errorCodes('LDR A #-129', 'ramses'), ['VALUE_RANGE']);
  // Vários erros são relatados juntos, em ordem de linha, e o resto monta.
  const a = assemble('NOP\nFOO 1\nLDA 300\nHLT', 'neander');
  assert.equal(a.ok, false);
  assert.deepEqual(a.errors.map(e => [e.line, e.code]), [[2, 'UNKNOWN_MNEMONIC'], [3, 'ADDRESS_RANGE']]);
  assert.deepEqual(a.errors[0].params, {name: 'FOO'});
});

test('exemplos: resultados calculados à mão', () => {
  const result = (machine, id) => {
    const session = createSession(machine);
    const assembly = load(session, EXAMPLES[machine][id]);
    assert.ok(assembly.ok, `${machine}/${id}: ${JSON.stringify(assembly.errors)}`);
    const r = runToEnd(session);
    assert.equal(r.reason, 'halt', `${machine}/${id}`);
    return label => session.state.mem[assembly.symbols[label]];
  };
  assert.equal(result('neander', 'sum')('S'), 25 + 17);
  assert.equal(result('neander', 'max')('M'), 52);
  const mul = result('neander', 'multiply');
  assert.equal(mul('P'), 7 * 6);
  assert.equal(mul('B'), 0);
  assert.equal(result('ramses', 'arraySum')('SOMA'), 3 + 8 + 12 + 20 + 7);
  assert.equal(result('ramses', 'countBits')('UNS'), 5); // 1011 0101
  const sub = result('ramses', 'subroutine');
  assert.equal(sub('ABSP'), 23);
  assert.equal(sub('ABSQ'), 41);
  for (const m of MACHINE_IDS) assert.ok(Object.hasOwn(EXAMPLES[m], DEFAULT_EXAMPLE[m]));
});

test('exemplo de decisão: os dois ramos do if-else', () => {
  for (const [a, b, m] of [[37, 52, 52], [60, 15, 60], [-5, -20, -5], [9, 9, 9]]) {
    const src = EXAMPLES.neander.max.replace('DB 37', `DB ${a}`).replace('DB 52', `DB ${b}`);
    const session = createSession('neander');
    const assembly = load(session, src);
    runToEnd(session);
    assert.equal(signed(session.state.mem[assembly.symbols.M]), m, `${a}, ${b}`);
  }
});

test('sessão: passo, reinício que preserva a memória, edição e limite', () => {
  const session = createSession('neander');
  load(session, EXAMPLES.neander.multiply);
  const first = stepOnce(session);
  assert.equal(first.text, 'LDA 131');
  assert.equal(session.last, first);
  runToEnd(session);
  assert.equal(session.state.mem[129], 0); // o laço zera B
  reset(session);
  assert.deepEqual([session.state.pc, session.state.ac, session.state.instructions, session.state.halted], [0, 0, 0, false]);
  poke(session, 129, 4); // novo B
  runToEnd(session);
  assert.equal(session.state.mem[130], 28);
  assert.throws(() => poke(session, 256, 1), RangeError);
  assert.throws(() => poke(session, 1, 300), RangeError);
  poke(session, 2, -1);
  assert.equal(session.state.mem[2], 255);
  // Laço infinito: para no limite.
  load(session, 'L: JMP L');
  assert.deepEqual(runToEnd(session, 500).reason, 'limit');
  assert.equal(session.state.instructions, 500);
  // Programa com erro não carrega a memória.
  assert.equal(load(session, 'XYZ').ok, false);
  assert.ok(session.state.mem.every(v => v === 0));
  assert.throws(() => createSession('ahmes'), RangeError);
});

test('resetRegisters zera contadores e mantém a memória', () => {
  const s = createState('ramses', [0x2A, 5, 0xF0]);
  run(s);
  assert.equal(s.rx, 5);
  resetRegisters(s);
  assert.deepEqual([s.rx, s.pc, s.accesses, s.halted, s.mem[1]], [0, 0, 0, false, 5]);
});

test('catálogo e traduções do aplicativo', async () => {
  const catalog = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'));
  const entry = catalog.find(s => s.id === 'hypothetical-cpu');
  assert.ok(entry);
  assert.equal(entry.category, 'digital-electronics');
  assert.deepEqual(entry.languages, ['pt-BR', 'en', 'es']);
  const locales = JSON.parse(await readFile(new URL('../simulators/digital-electronics/hypothetical-cpu/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(locales['pt-BR']).sort();
  for (const lang of ['en', 'es']) assert.deepEqual(Object.keys(locales[lang]).sort(), keys, lang);
  // Toda mensagem de erro do montador e da execução tem tradução.
  const codes = ['UNKNOWN_MNEMONIC', 'OPERAND_COUNT', 'MODE_NOT_ALLOWED', 'ADDRESS_RANGE', 'UNDEFINED_SYMBOL', 'DUPLICATE_LABEL',
    'VALUE_RANGE', 'BAD_NUMBER', 'BAD_STRING', 'FORWARD_REF', 'EQU_LABEL', 'MEMORY_OVERFLOW', 'OVERLAP', 'BAD_REGISTER',
    'BAD_MODE', 'IMMEDIATE_JUMP', 'BAD_LABEL', 'INVALID_REGISTER'];
  for (const code of codes) assert.ok(locales['pt-BR'][`asm_${code}`], code);
  for (const m of MACHINE_IDS) for (const id of Object.keys(EXAMPLES[m])) assert.ok(locales['pt-BR'][`ex_${id}`], id);
  // As velocidades do seletor são as do modelo, da mais lenta (0,5 instrução/s) à execução até parar; 2/s é a inicial.
  const html = await readFile(new URL('../simulators/digital-electronics/hypothetical-cpu/index.html', import.meta.url), 'utf8');
  const options = [...html.matchAll(/<option value="([^"]+)" data-m="(speed\w+)"/g)];
  assert.deepEqual(options.map(o => Number(o[1])), [...SPEEDS]);
  for (const [, , key] of options) assert.ok(locales['pt-BR'][key] && locales.en[key] && locales.es[key], key);
  assert.match(html, /<option value="2" data-m="speed2" selected>/);
});
