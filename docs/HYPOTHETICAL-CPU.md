# Computadores hipotéticos Neander e Ramsés

Aplicativo: [`simulators/digital-electronics/hypothetical-cpu/`](../simulators/digital-electronics/hypothetical-cpu/index.html).
Núcleo compartilhado: [`assets/js/core/hypothetical-cpu.js`](../assets/js/core/hypothetical-cpu.js) (montador, desmontador e
execução). Testes: [`tests/hypothetical-cpu.test.mjs`](../tests/hypothetical-cpu.test.mjs). Validação:
[validation/hypothetical-cpu.md](validation/hypothetical-cpu.md).

## Objetivo didático

Neander e Ramsés são computadores hipotéticos de 8 bits criados pelo prof. Raul Fernando Weber (1953–2018) para ensinar
arquitetura de computadores na UFRGS. O aplicativo permite escrever um programa em assembly, montá-lo, carregá-lo na memória e
executá-lo instrução a instrução, vendo:

- os registradores visíveis (AC no Neander; RA, RB e RX no Ramsés), o PC e as flags;
- os registradores internos REM (endereço da memória), RDM (dado da memória) e RI (instrução), com os nomes do livro;
- as microoperações de cada instrução, a começar pela busca (`REM ← PC`, `RDM ← MEM(REM); PC ← PC + 1`, `RI ← RDM`);
- a memória de 256 bytes desmontada, com os endereços lidos e gravados no último passo;
- os contadores de instruções e de acessos à memória.

Os exemplos cobrem as estruturas de programação (sequência, decisão if-else, repetição) e os recursos próprios do Ramsés (modo
indexado, deslocamento com carry, sub-rotina com JSR).

## Arquiteturas

Comuns: memória de 256 bytes, dados de 8 bits em complemento de 2, endereços e PC módulo 256. As instruções têm 1 ou 2 bytes; o
código da operação são os 4 bits altos do 1º byte e o 2º byte, quando existe, é um endereço ou um valor imediato.

### Neander

Acumulador AC, PC e flags N (bit 7 do resultado) e Z (resultado nulo).

| Instrução | Código | Operação | Flags |
|---|---|---|---|
| `NOP` | 0000 | — | |
| `STA end` | 0001 | MEM(end) ← AC | |
| `LDA end` | 0010 | AC ← MEM(end) | N Z |
| `ADD end` | 0011 | AC ← AC + MEM(end) (módulo 256) | N Z |
| `OR end` | 0100 | AC ← AC OR MEM(end) | N Z |
| `AND end` | 0101 | AC ← AC AND MEM(end) | N Z |
| `NOT` | 0110 | AC ← NOT AC | N Z |
| `JMP end` | 1000 | PC ← end | |
| `JN end` | 1001 | se N = 1, PC ← end | |
| `JZ end` | 1010 | se Z = 1, PC ← end | |
| `HLT` | 1111 | para | |

### Ramsés

Registradores RA, RB e RX (índice), PC e flags N, Z e C. O 1º byte tem o formato `oooo rr mm`: código da operação, registrador
(00 = A, 01 = B, 10 = X, 11 = nenhum) e modo de endereçamento (00 direto, 01 indireto, 10 imediato, 11 indexado). Endereço
efetivo do operando, com `n` = 2º byte:

| Modo | Sintaxe | Endereço efetivo |
|---|---|---|
| direto | `LDR A n` | n |
| indireto | `LDR A n,I` | MEM(n) |
| imediato | `LDR A #n` | o próprio 2º byte (endereço PC + 1 da instrução) |
| indexado | `LDR A n,X` | (n + RX) módulo 256 |

| Instrução | Código | Operação | Flags |
|---|---|---|---|
| `NOP` | 0000 | — | |
| `STR r end` | 0001 | MEM(end) ← r | |
| `LDR r end` | 0010 | r ← MEM(end) | N Z |
| `ADD r end` | 0011 | r ← r + MEM(end); C = vai-um do bit 7 | N Z C |
| `OR r end` | 0100 | r ← r OR MEM(end) | N Z |
| `AND r end` | 0101 | r ← r AND MEM(end) | N Z |
| `NOT r` | 0110 | r ← NOT r | N Z |
| `SUB r end` | 0111 | r ← r − MEM(end); C = 1 se não houve borrow | N Z C |
| `JMP end` | 1000 | PC ← end | |
| `JN end` | 1001 | se N = 1, PC ← end | |
| `JZ end` | 1010 | se Z = 1, PC ← end | |
| `JC end` | 1011 | se C = 1, PC ← end | |
| `JSR end` | 1100 | MEM(end) ← PC; PC ← end + 1 | |
| `NEG r` | 1101 | r ← 0 − r | N Z C |
| `SHR r` | 1110 | C ← r[0]; r ← r >> 1 (entra 0 no bit 7) | N Z C |
| `HLT` | 1111 | para | |

Regras das notas de aula da UFRGS (Resumo do Ramses e Pocket Ramses Simulator, M. Johann) seguidas aqui: o carry gerado pelo
`SUB` é o inverso do borrow, e um desvio no modo imediato é tratado como `NOP`, ignorando o 2º byte. O retorno de uma sub-rotina
chamada por `JSR` é o desvio indireto `JMP sub,I`; como o endereço de retorno fica no 1º byte da sub-rotina, ela não pode ser
recursiva nem reentrante.

## Decisões deste simulador

Pontos que as fontes consultadas não detalham, resolvidos assim (e testados):

1. **Códigos não definidos do Neander** (0111 e 1011 a 1110) executam como `NOP` de 1 byte.
2. **Carry do `NEG`:** segue a convenção do `SUB` para 0 − r, isto é, C = 1 só quando r = 0. As notas da UFRGS dizem que o C do
   `NEG` corresponde ao “empresta um” do bit 7, sem fixar o valor; se o livro adotar outra convenção, basta mudar uma linha do
   núcleo e o teste correspondente.
3. **Código de registrador 11** (“nenhum”) numa instrução que usa registrador interrompe a execução com o erro
   `INVALID_REGISTER`. O montador nunca gera esse código.
4. **Desvios condicionais não tomados** não leem o 2º byte (o PC apenas avança), o que se reflete no contador de acessos.
5. **Estado inicial:** registradores em 0 e Z = 1 (coerente com AC = 0). **Reiniciar** zera registradores, flags e contadores e
   mantém a memória; **Montar e carregar** recarrega a memória a partir do código.
6. **`STR` com modo imediato** grava no próprio 2º byte da instrução (o endereço efetivo do modo imediato), e o montador aceita
   essa forma.
7. **Limite de execução:** “Executar” na velocidade máxima para depois de 100 000 instruções sem `HLT` e avisa sobre laço
   infinito.

## Montador

Duas passagens; maiúsculas e minúsculas são equivalentes. Formato da linha: `[rótulo:] [instrução] [operandos] [; comentário]`;
espaços, tabulações e vírgulas separam os campos.

- **Números:** decimal (`42`, `-1`), hexadecimal com prefixo `h` (estilo Daedalus, `h2A`) ou `0x` (`0x2A`), caractere entre aspas
  simples (`'A'`, com os escapes `\n`, `\t`, `\r`, `\\`, `\'`, `\0`). Um nome como `hA` é lido como número hexadecimal.
- **Expressões:** um termo, `-termo` ou `termo op termo` com `+ - * /` (divisão inteira), sem espaços.
- **Diretivas:** `ORG expr`, `NOME EQU expr` (ou `NOME: EQU expr`), `DB expr` (1 byte), `DAB lista`, `DAB [n]` (n zeros),
  `DAB 'texto'` e `END`. `ORG`, `EQU` e `DAB [n]` só aceitam símbolos já definidos.
- **Faixas:** endereços de 0 a 255; bytes de −128 a 255 (negativos em complemento de 2).
- **Erros** (relatados todos de uma vez, com a linha): `UNKNOWN_MNEMONIC`, `OPERAND_COUNT`, `MODE_NOT_ALLOWED`, `ADDRESS_RANGE`,
  `UNDEFINED_SYMBOL`, `DUPLICATE_LABEL`, `VALUE_RANGE`, `BAD_NUMBER`, `BAD_STRING`, `FORWARD_REF`, `EQU_LABEL`,
  `MEMORY_OVERFLOW`, `OVERLAP`, `BAD_REGISTER`, `BAD_MODE`, `IMMEDIATE_JUMP`, `BAD_LABEL`.

A sintaxe segue a do montador Daedalus e do montador JavaScript do Ramses 2024 descritos por M. Johann, com estas diferenças: não
há `DW`/`DAW` (palavras de 16 bits, usadas no Cesar) e `END` encerra a montagem.

## Limitações

- Sem temporização em ciclos de relógio, entrada e saída, pontos de parada na interface ou edição da memória por clique (há um
  formulário de endereço e valor).
- Ahmes e Cesar não estão incluídos. O núcleo separa as máquinas por tabela de instruções, o que facilita incluir o Ahmes depois.
- Não houve comparação automática com os simuladores originais da UFRGS; a validação é por casos calculados à mão (ver a página
  de validação).

## Referências

- WEBER, R. F. *Fundamentos de arquitetura de computadores*. 4. ed. Porto Alegre: Bookman, 2012 (Série Livros Didáticos
  Informática UFRGS, v. 8).
- JOHANN, M. *Resumo do Ramses* e *Ramses: conjunto de instruções, com exercícios* (notas de aula, INF/UFRGS):
  <https://www.inf.ufrgs.br/~johann/arq1/>.
- JOHANN, M. *Pocket Ramses Simulator: manual de usuário*, v. 1.6, 2023, e *Montador JavaScript do Ramses e do Cesar*, 2024:
  <https://www.inf.ufrgs.br/~johann/>.
