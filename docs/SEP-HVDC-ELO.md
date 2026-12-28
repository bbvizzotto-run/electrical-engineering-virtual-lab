# Elo HVDC ponto a ponto: EMT e fluxo de potência CA/CC

Dois exemplos irmãos do menu **Exemplos** do FastSim desenham o mesmo elo em escala e o resolvem por caminhos independentes, para comparar o modelo no tempo com o regime permanente.
Cada arquivo abre na sua aba. O ponto de operação do fluxo aparece só nas tabelas da região e não gera sinais para a aba **Comparar** (que compara execuções no tempo): a comparação é manual, as tabelas do fluxo contra o regime permanente da EMT, como na tabela abaixo.

| Exemplo | Região SEP | Estação | Resultado |
| --- | --- | --- | --- |
| `hvdc-elo-emt.evlm` | EMT, unifilar | `vsc_station` da biblioteca `eevl.hvdc` (modelo médio, PLL e controle em dq), copiada para o arquivo | sinais no tempo: `S1/VDCM`, `S2/VDCM` (tensão CC), correntes e tensões CA de cada estação |
| `hvdc-elo-fluxo.evlm` | estacionária, sequência positiva, **Ponto de operação** | `converter_station` nativa do fluxo ([SEP-HYBRID-FLOW.md](SEP-HYBRID-FLOW.md)) | tabelas «Estações conversoras», «Barras CC» e «Linhas CC» da região |

## O elo

Duas redes de 400 V e 60 Hz (equivalente de Thévenin, 50 MVA, X/R 10), duas estações VSC de dois níveis e uma linha CC `PN` de 10 km, com 0,2 Ω por condutor (`R = 0,02 Ω/km`).
A estação S1 mantém a tensão CC em 800 V (`control = vdc`). A estação S2 mantém a potência ativa (`control = p`) em −10 kW, isto é, entrega 10 kW à rede 2; a potência atravessa o
elo da rede 1 para a rede 2. Os parâmetros `Pref2` (potência de S2, entrando nela) e `Vdc` são do modelo, e os mesmos nos dois arquivos.

**Como os modelos se correspondem.** Na EMT as perdas das estações são as dos três reatores de fase (0,05 Ω cada), e os conversores são sem perdas. No fluxo, a perda da estação é
`a + b·I + c·I²`, com `I` a corrente de linha eficaz; usa-se só `c = 3 × 0,05 = 0,15 Ω` (`a = b = 0`). A linha CC no fluxo tem a resistência de laço `len·(R + R) = 0,4 Ω`; em regime a
indutância é curto, e a EMT chega ao mesmo valor depois do transitório.

## Resultado (potência entrando na estação, regime)

| | EMT (média de 6 ciclos, no fim de 0,6 s) | Fluxo CA/CC |
| --- | --- | --- |
| P CA de S1 | 10 117,9 W | 10 127,0 W |
| P CA de S2 | −10 000,0 W | −10 000,0 W (referência) |
| Q CA de S1 e de S2 | ≈ 0 | 0 (referência) |
| Tensão CC de S1 | 800,000 V | 800 V (referência) |
| Tensão CC de S2 | 794,955 V | 794,953 V |
| Perdas do elo (P_ca1 + P_ca2) | 117,9 W | 127,0 W |

A diferença de 9 W (0,09 % de 10 kW) nas perdas é a discretização da EMT: ela cai com o passo, na proporção dele, como mostra `tests/sep-hvdc-vsc-station.test.mjs`. A queda na linha CC
(5,05 V) e a corrente CC (12,62 A, de `(800 − 794,953)/0,4`) conferem com a lei de Ohm.

## O que o fluxo não mostra

A EMT tem o transitório de partida, a ondulação e o limite de modulação; o fluxo, só o ponto de operação. As potências das estações são as que entram pelos terminais CA, no ponto
onde a EMT mede (antes do reator de fase), que é onde o fluxo fecha o balanço. `Smax` é só verificado no fluxo, e a falta CC e o disjuntor CC só existem na EMT
([SEP-HYBRID-FLOW.md](SEP-HYBRID-FLOW.md), «Hipóteses e limites»). O exemplo em escala (400 V, 10 kW) é didático, não é um projeto de elo.

## Verificação

`tests/hvdc-elo-examples.test.mjs`: o fluxo do exemplo contra a lei de Ohm e o balanço refeitos à parte, e a EMT contra o fluxo (potências CA a 1 %, tensões CC a 0,5 V e 1 V, perdas do elo
a 2·10⁻³·|P|). Os dois arquivos entram em `data/reference-examples.json` (`node scripts/reference-examples.mjs`); a referência do fluxo guarda as tensões e ângulos das barras CA.
