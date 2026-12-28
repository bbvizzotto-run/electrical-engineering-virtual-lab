# Fluxo de potência híbrido CA/CC (HVDC)

Estado: motor experimental (`assets/js/power-systems/hybrid-flow.js`), entrega 3 do plano 12.1 de
[PLANO-REPRESENTACAO-UNIFILAR-SEP.md](evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md). O lado CA é o de [SEP-LOAD-FLOW.md](SEP-LOAD-FLOW.md);
o balanço de cada estação, o de `converter-station.js` ([API.md](API.md)). Na Região SEP desenhada, ver «Na Região SEP», no fim.

## Contrato

`solveHybridFlow({ac, Sbase, acBases, dc, stations}, options)`:

- `ac`: a rede de `solveLoadFlow` (sequência positiva, pu na base `Sbase`, em VA). As estações entram nela como cargas `station:<id>` nas suas barras.
- `acBases`: a tensão-base de **linha** (V) de cada barra CA com estação (objeto ou `Map`), para levar |V| em pu à tensão das perdas.
- `dc`: `{buses: [{id}], branches: [{id, from, to, R, enabled?}]}`, em grandezas reais. Equivalente monopolar: cada barra CC tem uma tensão, a do par de
  terminais da zona CC (polo–polo num bipolo `PN`, polo–retorno num monopolo `PR`), e `R` é a resistência de **laço** do ramo, a soma das resistências dos
  condutores percorridos (por exemplo `R_P + R_N`). Em regime permanente a indutância da linha é curto e a capacitância, aberta.
- `stations`: `[{id, acBus, dcBus, control, Pref?, Qref?, Vdcref?, k?, technology, Smax, loss}]`, com `technology`, `Smax` e `loss = {a, b, c}` como em
  `converter-station.js`. Potências positivas **entrando** na estação.

| `control` | O que a estação fixa | O que sai da solução |
| --- | --- | --- |
| `p` | `P_ca = Pref`, `Q_ca = Qref` | `P_cc` pelo balanço |
| `vdc` | a tensão da sua barra CC, `Vdcref`; `Q_ca = Qref` | `P_cc` pela rede CC, `P_ca` pelo balanço |
| `droop` | `P_inj = P_inj0 + k·(Vdcref − V)` na rede CC, com `P_inj0` a injeção de uma estação `p` com `Pref`; `Q_ca = Qref` | `V`, `P_cc` e `P_ca` |

`P_inj = −P_cc` é a potência que a estação injeta na rede CC; `k` (W/V) > 0.

Cada ilha CC precisa de referência: **uma** estação `vdc`, ou ao menos uma `droop`. Os diagnósticos, antes de resolver (também por `dcIslands(dc, stations)`):

- `dc-island-no-reference`: só estações `p` na ilha; não resolve.
- `dc-island-several-vdc`: duas ou mais `vdc` na mesma ilha; não resolve.
- `dc-island-no-station`: ilha sem estação; fica desenergizada (`V = 0`) e o resto resolve.

Opções: `tolerance` (1e-9, em pu de `Sbase` para as potências e da tensão-base para |V_ca|), `maxIter` (50 iterações CA/CC), `dcMaxIter` (50, Newton CC),
`acOptions` (as de `solveLoadFlow`).

Retorno `{converged, reason, iterations, history, diagnostics, ac, dc: {buses, branches, islands}, stations, balance}`:

- `stations`: `{id, control, Pac, Qac, Pdc, Vac, Vdc, Idc, Ploss, S, limit, efficiency}`. `limit` marca `|S| > Smax`; o limite é verificado e informado
  (`station-limit` nos diagnósticos), **não** imposto.
- `dc.branches`: `{id, from, to, I, Pfrom, Pto, loss}`.
- `balance`: `stations`, o maior `|P_ca + P_cc − P_perdas|` (W); `dc`, o que as estações injetam na rede CC menos as perdas dos ramos (W); `dcLoss` e `stationLoss`.

Entrada malformada lança `RangeError` ou `TypeError` com o motivo: barra inexistente, `R ≤ 0`, controle desconhecido, falta de base, opções inválidas, ou dados da estação (tecnologia recusada, capacidade ou perdas inválidas, conferidos com o balanço em vazio antes de resolver).
Sem solução, `converged` é falso e `reason` diz onde: `dc-reference`, `dc-flow`, `ac-flow: …`, o limite de iterações, ou `station-balance`.
`station-balance` aparece quando, num iterado, o balanço de uma estação não fecha: as perdas mínimas já passam do que entra, naquela tensão CA. É **não convergência**, e não prova de que o ponto não exista (ele depende das tensões da iteração). O diagnóstico `station-balance-unsolvable` diz a estação, a iteração, a tensão CA (`Vac`) e a potência pedida (`Pac` ou `Pdc`).

## Método

Solução sequencial. |V_ca| de cada estação começa num fluxo CA preliminar com as estimativas das estações: as `p` com `Pref` e `Qref`, as outras só com `Qref`. Ele parte da referência de cada ilha CA, como `solveLoadFlow`, e respeita um `initial` explícito. Se ele não converge, a partida é a tensão conhecida da barra (o fasor numa slack, `vm` numa PV, o `initial` numa PQ), senão 1 pu.

1. As estações `p` e `droop` dão as injeções CC por `stationFromAc`, com |V_ca| da iteração.
2. Fluxo CC por ilha, por Newton (`core/solvers.js:fsolve`, Jacobiano analítico, busca linear). As incógnitas são as tensões das barras sem `vdc`, e em
   cada uma `P_inj(V) − V·Σ G·V = 0`. A escala e a partida são as da própria ilha (a `Vdcref` da sua `vdc`, ou a maior das suas `droop`), com potências em `Sbase`.
3. `P_cc` das `vdc` vem da rede CC, e o das `droop` da sua lei; `P_ca` delas sai de `stationFromDc`, o ramo físico do balanço.
4. Fluxo CA com as estações como cargas `(P_ca, Q_ca)`.
5. Repete até a maior mudança de `P_ca/Sbase` e de |V_ca| em pu ficar abaixo de `tolerance`.

A tensão CA entra nas perdas (`I = |S|/(√3·V_ca)`), e por isso as duas redes se acoplam também pelo lado CA.

## Hipóteses e limites

- Só VSC (`vsc-2l`, `mmc`). LCC, com consumo de reativo ligado ao ângulo, não é modelado e é recusado.
- Sem limites de corrente impostos: `Smax` é só verificado.
- O controle de reativo é `Q_ca` fixo; não há controle de tensão CA pela estação.
- Sem perdas dependentes da tensão CC.
- A rede CC é o equivalente monopolar (resistências de laço). Um desequilíbrio entre polos, ou o retorno por terra, não aparece nele.
- A convergência do laço CA/CC não é garantida em redes muito fracas. O fluxo CA pode não ter solução de regime para a potência pedida, e então o motivo é informado.

## Verificação

`tests/sep-hybrid-flow.test.mjs`. As verificações não usam o próprio solucionador:

- **Elo ponto a ponto, nos dois sentidos:** a tensão CC da estação em potência é a raiz `V1 = (V2 + √(V2² + 4·R·P1))/2` da equação do ramo.
- **Cada estação:** perdas e balanço refeitos com a tensão CA que o fluxo CA deu; a carga `station:<id>` no fluxo CA é `(P_ca, Q_ca)`.
- **Rede multiterminal em malha:** Kirchhoff de correntes em cada barra e de tensões na malha, refeitos com as tensões devolvidas.
- **Droop:** a lei de cada estação, refeita.
- **Acoplamento pela tensão CA:** barra mais fraca, |V_ca| menor e perdas maiores; sem solução de regime, `ac-flow`.
- **Diagnósticos de referência**, ilha desenergizada, limite `Smax` informado e entradas inválidas.

## Na Região SEP

No **Ponto de operação** de uma região estacionária com a análise de fluxo de potência em **sequência positiva**, a estação conversora nativa
(`converter_station`, item «Estação conversora» da paleta da região) e a linha CC (`line_dc`) formam a rede CC, e `solveRegionFlow`
(`assets/js/fastsim/sep-flow.js`) usa este motor no lugar do fluxo CA comum. Montagem em `regionFlowNetwork` (`assets/js/fastsim/sep-flow-network.js`):

- **Estação:** o terminal CA (`a`, `b`, `c`, ou a porta `S` no unifilar) é uma barra do fluxo, onde a estação entra como a carga `station:<id>`.
  O terminal CC (um pino por condutor do conjunto `PN`, `PR` ou `PMN`, ou a porta `D`) é uma barra CC. Parâmetros: `technology`, `control`, `Pref`,
  `Qref`, `Vdcref`, `k`, `Smax` e as perdas `la` (a, W), `lb` (b, V) e `lc` (c, Ω).
- **Barra CC:** a rede do condutor P. Cada barra tem o seu condutor de retorno (N em `PN` e `PMN`, R em `PR`) e, em `PMN`, o M; eles têm de ser os mesmos em todos os
  terminais dela (`flow-dc-return`), com o mesmo conjunto de condutores (`flow-dc-conductors`). A barra (`busbar`) CC só dá nome.
- **Topologia conferida antes da redução ao equivalente monopolar:**
  - P, retorno e M de um terminal em redes distintas (`flow-dc-short`);
  - nenhum deles numa fase CA (`flow-dc-ac`);
  - o P de uma barra nunca é o retorno ou o M de outra (`flow-dc-crossed`);
  - o P nunca na terra. O retorno pode ser aterrado, num ponto só por ilha CC;
  - duas barras da mesma ilha nunca com o retorno unido, seja pela mesma rede, seja por estarem as duas aterradas (`flow-dc-shared-return`). Nesses casos, o fio ideal contornaria o condutor de retorno da linha, e o equivalente monopolar somaria uma resistência que não conduz. Elos separados, cada um aterrado uma vez, continuam válidos.
- **Nada na rede CC é ignorado:** da região, só a estação, a linha CC, a barra e os medidores têm lugar nela, e outro componente ligado a ela é `flow-unsupported`. De fora da região, é fronteira. A referência comum (um retorno aterrado) não conta como ligação.
- **Linha CC:** a resistência de laço `len·(R + R)` em `PN` e `PMN` (bipolo equilibrado: o retorno metálico não conduz) e `len·(R + Rr)` em `PR`.
  Em regime a indutância é curto e a capacitância, aberta; `sections`, `L`, `Lm` e `C` não entram.
- **Recusas:**
  - fora da sequência positiva ou fora do fluxo de potência, a estação dá `flow-hvdc-positive`, e a linha CC, `flow-unsupported`;
  - falta e disjuntor CC não têm modelo em regime;
  - um componente de fora da região ligado à rede CC é fronteira (`flow-boundary`);
  - a barra CA da estação precisa de fonte (`flow-hvdc-dead-ac`).
- **Diagnósticos do motor:** viram `flow-<código>`, por exemplo `flow-dc-island-no-reference`. São avisos a ilha CC desenergizada e o limite `Smax`; os demais são erros.
- **Resultado:** o mesmo do fluxo comum, mais `dc` (`buses` com a tensão, `branches`, `stations`, `balance`). Cada estação traz `station` e o terminal CA
  com P_ca e Q_ca. O total `station` é o que as estações tiram da rede CA.
- **Painel:** «Estações conversoras», «Barras CC» e «Linhas CC», com as potências na unidade da região e as tensões CC em kV.
- **No tempo:** a estação não tem modelo (erro na simulação). Em EMT, use a `vsc_station` da biblioteca `eevl.hvdc`.

Exemplos prontos do mesmo elo, em EMT e neste fluxo, com a comparação dos números: [SEP-HVDC-ELO.md](SEP-HVDC-ELO.md).

Verificação: `tests/sep-hybrid-region.test.mjs`. Cobre o elo desenhado, com a raiz do ramo e as perdas refeitas na tensão da barra; a linha `PR`; três terminais
com droop; os diagnósticos; a compatibilidade e as portas unifilares. Também `scripts/check-sep-hvdc-flow-browser.mjs`: elo desenhado no unifilar,
tabelas do painel e estação recusada na região EMT.
