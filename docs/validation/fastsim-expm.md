# FastSim: exponencial da discretização e referências dos exemplos

Registro de validação conforme [VALIDATION.md](../VALIDATION.md), da troca de duas exponenciais com Padé(6) por uma com `expmTaylor` (PR #902). Três exemplos ganharam
nova versão em `data/reference-examples.json`: `inverter-motor`, `rectifier-12-pulse` e `motor-afundamento-emt`. As tolerâncias não mudaram.

**Reproduzir:** `node scripts/validation/fastsim-expm-trajectories.mjs --dt 1,0.5,0.25 rectifier-12-pulse.json` (precisa do histórico do git: a versão antiga vem do
commit `77e72ec`). Sem argumentos, roda os três exemplos no passo do modelo.

## Método
- **Referência:** a mesma simulação com a exponencial em aritmética dupla-dupla, escrita no próprio script. Conferida com o mpmath (90 dígitos) em 60 matrizes
  rígidas de ordem 2 a 7 e norma até 1e8: erro máximo de 1,0e-16 do maior elemento. Só a exponencial é de alta precisão; o resto da simulação é o mesmo.
- **Desvio de um sinal:** RMS(sinal − referência) / RMS(referência), em todos os pontos gravados. Os sinais são comparados no mesmo instante, sem alinhar eventos
  de comutação. A tabela traz o pior sinal do exemplo.
- **Perturbada:** a referência com cada elemento da exponencial multiplicado por 1 ± 2^-52. Mede o que um só arredondamento causa.
- Kernels em JavaScript (o WebAssembly é idêntico bit a bit), Node 22, 27/12/2026.

## Desvio por exponencial
| Exemplo | Passo | Antiga | Nova | Perturbada |
|---|---:|---:|---:|---:|
| `rectifier-12-pulse` (`AM3`) | 1 µs | 2,15e-2 | 2,18e-2 | 2e-12 a 4e-12 |
| | 0,5 µs | 1,10e-2 | 1,07e-2 | 6e-12 |
| | 0,25 µs | 5,8e-3 | 5,6e-3 | 7e-12 |
| `inverter-motor` (`AM4`) | do modelo | 8,4e-2 | 5,4e-2 | 7e-10 |
| | metade | 8,5e-2 | 8,0e-2 | 7e-10 |
| `motor-afundamento-emt` (`M.Te`) | do modelo | 1,07e-5 | 7,9e-7 | 2e-12 (`M.speed`) |

## De onde vem
Erro máximo das matrizes discretizadas dos exemplos, relativo ao maior elemento de cada uma, contra a referência (amostra de até 300 matrizes por exemplo):

| Exemplo | Maior norma | Quadraturas | Padé(6) | `expmTaylor` |
|---|---:|---:|---:|---:|
| `inverter-motor` | 1,2e3 | 11 | 1,6e-12 | 7,6e-14 |
| `rectifier-12-pulse` | 1,1e7 | 24 | 5,4e-8 | 2,6e-9 |
| `motor-afundamento-emt` | 8,0e8 | 30 | 7,0e-7 | 3,1e-8 |

Cada quadratura pode dobrar o erro relativo dos modos lentos. Em redes rígidas (diodo bloqueado de 10 MΩ em série com indutância) isso leva o arredondamento de 1e-16
a 1e-9 ou mais por passo. A nova exponencial reduz esse erro cerca de 20 vezes, mas não o elimina. Nos modelos com comutação ele basta para mudar a sequência
de trocas dos diodos em alguns passos, e o desvio ponto a ponto deixa de acompanhar o tamanho do erro da matriz: por isso antiga e nova têm desvio parecido no
retificador. Um só arredondamento no resultado da exponencial, sem essa amplificação, não causa desvio visível.

## Comparação com o erro do passo
Só com a referência, trocando o passo:

| Exemplo | Comparação | Desvio |
|---|---|---:|
| `rectifier-12-pulse` | 1 µs contra 0,25 µs | 2,3e-2 |
| | 0,5 µs contra 0,25 µs | 1,0e-2 |
| `motor-afundamento-emt` | do modelo contra um quarto | 7,5e-3 |
| `inverter-motor` | do modelo contra a metade | 2,9e-1 |

O desvio da exponencial é do tamanho do erro do passo no retificador e menor que ele nos outros dois.

## Valores do retificador
Final / média / eficaz, estas duas na segunda metade da simulação:

| Sinal | Passo | Referência | Antiga | Nova |
|---|---:|---|---|---|
| `VM1` (V) | 1 µs | 1018,1 / 1014,1 / 1014,2 | 1017,6 / 1014,1 / 1014,1 | 1018,4 / 1014,1 / 1014,1 |
| `AM1` (A) | 1 µs | 238,6 / −1,199 / 159,89 | 245,8 / −1,182 / 159,93 | 239,7 / −1,121 / 159,93 |
| `AM3` (A) | 1 µs | −59,56 / 2,461 / 159,94 | −68,46 / 2,361 / 159,89 | −61,01 / 2,382 / 159,91 |
| | 0,25 µs | −65,42 / 2,481 / 159,99 | −64,87 / 2,479 / 159,97 | −65,06 / 2,474 / 159,98 |

## Conclusão e limites
- As novas referências são sustentadas em `motor-afundamento-emt` (desvio 14 vezes menor) e em `inverter-motor` (desvio menor nos dois passos).
- Em `rectifier-12-pulse` a nova versão **não é mais precisa** ponto a ponto. Tensão média e corrente eficaz concordam com a referência em 0,1 %. O valor
  instantâneo da corrente de linha neste passo não é confiável melhor que cerca de 2 %, com qualquer das duas exponenciais: a referência do exemplo protege contra
  mudanças involuntárias, não certifica esse valor.
- O valor final de `AM3` ficar mais perto da referência em 1 µs não é evidência de ganho: em 0,25 µs as duas versões estão igualmente próximas.
- Uma exponencial com quadraturas em precisão estendida eliminaria o desvio, com custo por topologia nova. Não foi feita.
- Em matrizes não normais de rigidez extrema (razão de 1e16 entre os modos) as duas exponenciais perdem o modo lento.
- Isto não compara os exemplos com outro simulador nem com medições.
