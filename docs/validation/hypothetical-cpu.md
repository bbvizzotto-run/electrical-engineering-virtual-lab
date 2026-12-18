# Validação — Computadores hipotéticos Neander e Ramsés

- **Versão do modelo:** `1.0.0`
- **Ambiente de execução dos testes:** Node.js `v22+` (`node --test tests/hypothetical-cpu.test.mjs`)
- **Escopo:** verificação analítica do montador, do desmontador e da execução em `assets/js/core/hypothetical-cpu.js` e dos
  programas de exemplo em `simulators/digital-electronics/hypothetical-cpu/model.js`, com resultados calculados à mão a partir da
  especificação em [HYPOTHETICAL-CPU.md](../HYPOTHETICAL-CPU.md). Não houve comparação automática com os simuladores originais
  da UFRGS (Neander, Ramses, Daedalus ou Pocket Ramses).

## Casos verificados

| Caso | Critério / referência | Resultado |
|---|---|---|
| Codificação do Neander | Bytes das 11 instruções; código nos 4 bits altos; códigos não definidos como NOP de 1 byte | Aprovado |
| Aritmética e flags do Neander | 100 + 200 = 44 (módulo 256); NOT 0 = 255 com N = 1; AND que zera com Z = 1; STA não altera flags | Aprovado |
| Ciclo de instrução | Sequência de microoperações do `LDA` (busca, leitura do endereço, leitura do dado) e endereços lidos; desvio não tomado sem leitura do 2º byte; contagem de acessos de um programa | Aprovado |
| Aritmética modular de endereços | PC de 255 para 0; operando lido no endereço 0 | Aprovado |
| Formato do Ramsés | Bytes `oooo rr mm` de todas as formas; nomes `A`/`RA`; minúsculas | Aprovado |
| Modos de endereçamento | Direto, indireto, imediato e indexado lendo o mesmo valor; indexado módulo 256 | Aprovado |
| Flags de ADD e SUB | 200 + 100 = 44 com C = 1; H85 + H93 = H18 com C = 1 (exemplo das notas da UFRGS); H45 − H30 = H15 com C = 1 (sem borrow); 3 − 5 = 254 com N = 1 e C = 0; LDR/OR não mexem no C | Aprovado |
| NOT, NEG e SHR | NEG 5 = 251 com C = 0; NEG 0 com C = 1 (decisão documentada); NEG −128 = −128; SHR leva o bit 0 ao C | Aprovado |
| Desvios | JC tomado e não tomado; desvio indireto e indexado; desvio imediato como NOP que ignora o 2º byte | Aprovado |
| Sub-rotina | `JSR` grava o retorno em MEM(end), desvia para end + 1; retorno por `JMP end,I` | Aprovado |
| STR e registrador 11 | STR indexado, indireto e imediato (grava no 2º byte); código 11 para com `INVALID_REGISTER` | Aprovado |
| Desmontador | Formatação dos quatro modos; instrução que começa no endereço 255; montar → desmontar → montar reproduz os bytes | Aprovado |
| Montador | Rótulos, referências adiante, `EQU`, `ORG`, `DB`, `DAB` (lista, `[n]`, texto com escape), números decimais/hexadecimais/caracteres, expressões e `END` | Aprovado |
| Erros de montagem | Os 17 códigos de erro, com a linha; vários erros relatados em ordem | Aprovado |
| Programas de exemplo | Soma (42), maior de dois nos dois ramos e com valores negativos, multiplicação 7 × 6 = 42, soma de vetor (50), bits em 1 de 1011 0101 (5), valor absoluto por sub-rotina (23 e 41) | Aprovado |
| Sessão | Passo, reinício que mantém a memória, edição de um byte e nova execução (7 × 4 = 28), limite de laço infinito, programa com erro não carregado | Aprovado |
| Traduções | Mesmas chaves em PT-BR, EN e ES; mensagens para todos os códigos de erro e para todos os exemplos | Aprovado |

## Verificação no navegador

Google Chrome (Playwright), larguras de 1440 px e 390 px, em português e inglês: montagem, três passos, execução até o `HLT`,
troca para o Ramsés com o exemplo de sub-rotina e um programa com três erros de montagem. Sem erros no console e sem rolagem
horizontal. Não verificado: Firefox, Safari e leitores de tela.

## Referências

- Weber (2012) e as notas de aula de M. Johann (INF/UFRGS), conforme [HYPOTHETICAL-CPU.md](../HYPOTHETICAL-CPU.md).
