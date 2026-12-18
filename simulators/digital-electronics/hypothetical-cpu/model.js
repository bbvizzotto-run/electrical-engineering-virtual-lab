/**
 * Máquinas hipotéticas Neander e Ramsés: programas de exemplo e a sessão do
 * simulador (montar, carregar, executar). O montador e a CPU ficam no núcleo
 * compartilhado assets/js/core/hypothetical-cpu.js. ESM puro, sem DOM.
 * Especificação, decisões e limites: docs/HYPOTHETICAL-CPU.md.
 */
import {assemble, createState, resetRegisters, step, run, MACHINES} from '../../../assets/js/core/hypothetical-cpu.js';

export {MACHINES};
export const MACHINE_IDS = Object.freeze(['neander', 'ramses']);
// Instruções por segundo na execução contínua (Infinity = até parar).
export const SPEEDS = Object.freeze([0.5, 1, 2, 10, 50, Infinity]);
export const RUN_LIMIT = 100000;

// Comentários dos exemplos em português: o código-fonte é material da aula, e
// os rótulos e mnemônicos não dependem do idioma. A descrição traduzida de
// cada exemplo fica em locales.json.
export const EXAMPLES = Object.freeze({
  neander: Object.freeze({
    sum: `; S = A + B
        LDA A
        ADD B
        STA S
        HLT

        ORG 128
A:      DB 25
B:      DB 17
S:      DB 0
`,
    max: `; Decisão (if-else): M = maior entre A e B
; Neander não tem subtração: B - A = B + NOT(A) + 1.
; Vale para A e B entre -128 e 127 com |B - A| < 128.
        LDA A
        NOT
        ADD UM        ; AC = -A
        ADD B         ; AC = B - A
        JN  AMAIOR    ; se B - A < 0, A é o maior
        LDA B         ; senão M = B
        JMP FIM
AMAIOR: LDA A         ; M = A
FIM:    STA M
        HLT

        ORG 128
A:      DB 37
B:      DB 52
M:      DB 0
UM:     DB 1
`,
    multiply: `; Repetição (enquanto B != 0): P = A x B por somas sucessivas
; O laço usa B como contador e o zera no fim.
        LDA ZERO
        STA P
LACO:   LDA B
        JZ  FIM       ; enquanto B != 0
        ADD MENOS1
        STA B         ; B = B - 1
        LDA P
        ADD A
        STA P         ; P = P + A
        JMP LACO
FIM:    HLT

        ORG 128
A:      DB 7
B:      DB 6
P:      DB 0
ZERO:   DB 0
MENOS1: DB -1         ; 255 em complemento de 2
`
  }),
  ramses: Object.freeze({
    arraySum: `; Soma dos N elementos de um vetor (modo indexado)
; RA acumula, RX percorre o vetor e RB conta os elementos (N >= 1).
        LDR A #0
        LDR X #0
        LDR B N
LACO:   ADD A VETOR,X ; RA = RA + VETOR[RX]
        ADD X #1
        SUB B #1
        JZ  FIM
        JMP LACO
FIM:    STR A SOMA
        HLT

        ORG 128
N:      DB 5
VETOR:  DAB 3, 8, 12, 20, 7
SOMA:   DB 0
`,
    countBits: `; Quantos bits valem 1? (SHR leva o bit 0 para o carry)
        LDR A VALOR
        LDR B #0
LACO:   OR  A #0      ; atualiza N e Z conforme RA
        JZ  FIM
        SHR A         ; C = bit 0 de RA
        JC  CONTA
        JMP LACO
CONTA:  ADD B #1
        JMP LACO
FIM:    STR B UNS
        HLT

        ORG 128
VALOR:  DB hB5        ; 1011 0101
UNS:    DB 0
`,
    subroutine: `; Sub-rotina: valor absoluto, chamada duas vezes com JSR
; JSR guarda o endereço de retorno no 1º byte da sub-rotina
; e o retorno é um desvio indireto por esse byte.
        LDR A P
        JSR ABS
        STR A ABSP
        LDR A Q
        JSR ABS
        STR A ABSQ
        HLT

ABS:    DB 0          ; endereço de retorno
        OR  A #0
        JN  NEGA
        JMP ABS,I     ; retorna
NEGA:   NEG A
        JMP ABS,I     ; retorna

        ORG 128
P:      DB -23
Q:      DB 41
ABSP:   DB 0
ABSQ:   DB 0
`
  })
});

export const DEFAULT_EXAMPLE = Object.freeze({neander: 'sum', ramses: 'arraySum'});

/**
 * Sessão do simulador: código-fonte montado, estado da CPU e o último passo.
 * `load` monta e carrega a memória; `reset` zera os registradores e mantém a
 * memória (os dados alterados pelo programa ou pelo usuário continuam).
 */
export function createSession(machine) {
  if (!MACHINE_IDS.includes(machine)) throw new RangeError(`Máquina desconhecida: ${machine}`);
  return {machine, assembly: null, state: createState(machine), last: null, history: []};
}

export function load(session, source) {
  const assembly = assemble(source, session.machine);
  session.assembly = assembly;
  session.last = null;
  session.state = createState(session.machine, assembly.ok ? assembly.memory : undefined);
  return assembly;
}

export function reset(session) {
  resetRegisters(session.state);
  session.last = null;
  return session;
}

export function stepOnce(session) {
  const record = step(session.state);
  if (record) session.last = record;
  return record;
}

export function runToEnd(session, maxSteps = RUN_LIMIT) {
  const result = run(session.state, {maxSteps});
  if (result.last) session.last = result.last;
  return result;
}

/** Grava um byte na memória (edição pelo usuário). */
export function poke(session, address, value) {
  if (!Number.isInteger(address) || address < 0 || address > 255) throw new RangeError('ADDRESS');
  if (!Number.isInteger(value) || value < -128 || value > 255) throw new RangeError('VALUE');
  session.state.mem[address] = (value + 256) % 256;
}

/** Valor de 8 bits sem sinal e em complemento de 2. */
export const signed = v => (v > 127 ? v - 256 : v);

/**
 * Quadro de referência das instruções, em notação de transferência entre
 * registradores (independente do idioma). end = endereço efetivo do operando.
 */
export const ISA_REFERENCE = Object.freeze({
  neander: Object.freeze([
    ['NOP', '0000', '—', ''],
    ['STA end', '0001', 'MEM(end) ← AC', ''],
    ['LDA end', '0010', 'AC ← MEM(end)', 'N Z'],
    ['ADD end', '0011', 'AC ← AC + MEM(end)', 'N Z'],
    ['OR end', '0100', 'AC ← AC OR MEM(end)', 'N Z'],
    ['AND end', '0101', 'AC ← AC AND MEM(end)', 'N Z'],
    ['NOT', '0110', 'AC ← NOT AC', 'N Z'],
    ['JMP end', '1000', 'PC ← end', ''],
    ['JN end', '1001', 'N = 1 ⇒ PC ← end', ''],
    ['JZ end', '1010', 'Z = 1 ⇒ PC ← end', ''],
    ['HLT', '1111', '—', '']
  ].map(Object.freeze)),
  ramses: Object.freeze([
    ['NOP', '0000', '—', ''],
    ['STR r end', '0001', 'MEM(end) ← r', ''],
    ['LDR r end', '0010', 'r ← MEM(end)', 'N Z'],
    ['ADD r end', '0011', 'r ← r + MEM(end)', 'N Z C'],
    ['OR r end', '0100', 'r ← r OR MEM(end)', 'N Z'],
    ['AND r end', '0101', 'r ← r AND MEM(end)', 'N Z'],
    ['NOT r', '0110', 'r ← NOT r', 'N Z'],
    ['SUB r end', '0111', 'r ← r − MEM(end)', 'N Z C'],
    ['JMP end', '1000', 'PC ← end', ''],
    ['JN end', '1001', 'N = 1 ⇒ PC ← end', ''],
    ['JZ end', '1010', 'Z = 1 ⇒ PC ← end', ''],
    ['JC end', '1011', 'C = 1 ⇒ PC ← end', ''],
    ['JSR end', '1100', 'MEM(end) ← PC; PC ← end + 1', ''],
    ['NEG r', '1101', 'r ← 0 − r', 'N Z C'],
    ['SHR r', '1110', 'C ← r[0]; r ← r >> 1', 'N Z C'],
    ['HLT', '1111', '—', '']
  ].map(Object.freeze))
});
