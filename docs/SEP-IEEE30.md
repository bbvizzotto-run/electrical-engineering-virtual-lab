# Exemplo IEEE 30 barras (Região SEP): GD, faltas e validação

Exemplo `ieee30-gd-faltas.evlm` (menu Exemplos). Desenho no estilo unifilar dos artigos, com fluxo de potência, geração distribuída (GD) e faltas trifásicas por cenário.

## Fontes e licenças
- **Artigo-base (Open Access, CC BY 4.0):** Chekembou, Omrane, Mokrani, Medjghou, Naimi, Miloudi. *An Analysis of the Effect of Fault Location on the Transient Stability of a PV-Integrated IEEE 30 Bus System with FACTS Devices*. ETASR 16(2), 2026, pp. 33351–33358. doi:10.48084/etasr.17081. https://etasr.com/index.php/ETASR/article/download/17081/6392
- **Dados da rede:** caso `case_ieee30` do MATPOWER (BSD-3; Zimmerman et al., doi:10.1109/TPWRS.2010.2051168), derivado do IEEE Common Data Format do arquivo da Univ. de Washington.
- O exemplo é uma **adaptação**: não reproduz os resultados do artigo (que usa MATLAB/PSAT e estabilidade transitória).

## O que bateu e o que não
- Fluxo sem GD contra um Newton–Raphson independente (mesmos dados): |ΔV| ≤ 2,7e-7 pu, |Δθ| ≤ 1,2e-4° (Rs da máquina → 0).
- Contra a solução publicada no arquivo de dados: |ΔV| ≤ 6,1e-4 pu, |Δθ| ≤ 0,43°, referência 260,95 vs 260,2 MW. A diferença é o arredondamento dos dados publicados (o Newton independente dá o mesmo).
- Despacho do artigo (Tabela I): geração da referência 2,118 pu contra 2,115 (0,14 %). As tensões diferem até 0,012–0,024 pu da Tabela I, porque os taps e limites de Q do PSAT não são publicados; não é reproduzível.
- Impedância de Thévenin de sequência positiva por barra contra uma Zbus independente: erro relativo máximo 5,2e-5.
- O artigo não traz correntes de curto-circuito (só tempos críticos de abertura), então as faltas não têm referência numérica nele.

## Decisões de modelagem
Dados **publicados**: topologia, impedâncias, shunts, taps, cargas, despacho e tensões do caso `case_ieee30` (MATPOWER) e o despacho da Tabela I do artigo. **Hipóteses nossas, não publicadas** (máquinas, conversores, faltas): X′d = 0,3 pu, potências nominais das máquinas, Rs, o fato de a barra 1 ser fonte ideal, a GD de 10 e 6 MW como fonte de corrente constante e as faltas por cenário.

- Referência (barra 1) é fonte ideal; geradores 2, 5, 8, 11, 13 são `wfsm` com tensão controlada (barras PV) e X′d = 0,3 pu (dados ilustrativos, sem dinâmica).
- Zonas de tensão 132/33/11 kV; barra 9 tratada como 11 kV. Sequência zero = positiva.
- Transformadores no modo elétrico: `tap = 1/τ` (convenção MATPOWER), impedância 99,9 % no lado X e 0,1 % no lado H (zero numa das pernas quebra o Newton).
- Linhas sem shunt no componente; a carga de linha entra como capacitor por barra.
- GD de 10 MW (barra 12) e 6 MW (barra 18) como fonte de corrente (conversor); faltas FLT2/4/5/8/12/18 por cenário, só FLT12 ligada por padrão.

## Correção encontrada na SEP
`assets/js/fastsim/sep-flow-network.js`: a propagação das tensões-base usava a relação do transformador **com o tap**; com taps fora do nominal em malha dava "Conflicting voltage bases". Agora usa a relação nominal (`nominal`), e o tap só entra no fluxo.

## Regerar e testar
`node scripts/build-ieee30-example.mjs [--check]` (dados em `scripts/lib/ieee30-data.mjs`, desenho em `scripts/lib/ieee30-example.mjs`). Teste: `tests/fastsim-ieee30.test.mjs`.

## Validação adicional: tempos críticos de abertura e correntes de curto (sem referência publicada encontrada)
Procurei referências Open Access para comparar a RMS (falta e abertura por tempo) e as correntes de curto. Nada foi ajustado para "bater"; o que faltou fica registrado:
- **Artigo-base (ETASR 17081):** os tempos críticos são do PSAT com PV/FACTS; não publica dados das máquinas, taps nem limites de Q, então não dá para reproduzi-los.
- **WSCC 9 barras, modelo clássico:** Pizano-Martínez et al., *Energies* 17(20):5065, 2024, doi:10.3390/en17205065 (CC BY 3.0) usa falta em 7 com abertura da linha 5–7, mas só cita um "tCCT" sem valor e sem dados das máquinas (remete a outras referências). Arxiv 2511.13289 dá CCT entre 0,25 e 0,26 s para uma falta na barra 9 com modelo de 6ª ordem e sem licença declarada; não serve para o modelo clássico da RMS.
- **Correntes de curto do IEEE 30 barras:** não achei tabela publicada em fonte aberta; a verificação segue sendo contra a Zbus independente (erro 5,2e-5).
Próximo passo possível: comparar a RMS com um integrador clássico independente (mesma Zbus reduzida, mesmos H e X′d) no WSCC 9 barras. Isso valida o motor, não é uma validação contra a literatura.

## Verificação do motor RMS no WSCC de 9 barras (não é validação contra a literatura)
`tests/sep-rms-wscc9-verificacao.test.mjs` compara `simulateRms` (Tustin) com um integrador clássico independente (Kron + RK4) no WSCC de 9 barras: falta trifásica na barra 7 e abertura da linha 5–7 (no case9 do MATPOWER, barra 8 e linha 8–9; a numeração foi trocada). Dados de máquina (X′d 0,0608/0,1198/0,1813; H 23,64/6,4/3,01 s) vêm do livro de Anderson & Fouad, de memória, não de um artigo aberto verificado; H foi lido na base do sistema (leitura principal) e na base de cada máquina (sensibilidade). Como o motor não aceita máquina na referência, a barra 1 vira PV ligada a uma referência fictícia (j1 pu); o integrador independente inclui a mesma ligação.
- Curvas de ângulo: diferença máxima 0,024° (100 ms), 0,087° (150 ms) e 0,32° (250 ms, instável).
- Tempo crítico de abertura: motor e independente coincidem (149,6 ms com H na base do sistema; 189,5 ms na base de cada máquina), com resolução de 0,5 ms.
- Contexto: o mesmo integrador sem a referência fictícia dá 162,0 ms; um repositório MIT de terceiros (`ferserna95/power-system-stability`) informa 161 ms para o mesmo caso. Não é artigo, e a H do livro tem leitura ambígua; fica só como ordem de grandeza.
- Limite do motor encontrado: não aceita máquina na barra de referência, o que obriga a ligação fictícia (ela ancora o ângulo e muda o CCT em 12 ms neste caso).

## Simulação no tempo: o que o exemplo não faz (e a referência dele)
O exemplo é um estudo **algébrico** da região (fluxo de potência e correntes de falta): todo o desenho pertence à região, e o FastSim roda como *Ponto de operação* por padrão. A simulação no tempo (EMT) da rede inteira **não** é uma simulação de estabilidade, e não deve ser lida como tal:
- As cinco máquinas partem do repouso (`w = 0`), sem torque mecânico no eixo e com campo constante de 100 A (valor ilustrativo, não é o ponto de operação). É uma energização a frio, com ressonâncias LC sem amortecimento que dependem do passo (a velocidade final de GS11 foi −0,37, +1,15 e +2,59 rad/s com 100 µs, dt/5 e dt/20; com a GD zerada, −0,27 e +1,97 com 100 µs e dt/5).
- A falta FLT12 não chega a atuar: o `t_on` padrão do componente é 0,1 s, igual ao `tStop`.
- O que parecia perda de sincronismo, portanto, não é físico nem vem dos dados do IEEE 30 ou da GD: não há torque de equilíbrio nem partida em regime.
- Escolher o tipo *Transitório* à mão num desenho só de regiões com estudo de falta avisa no console, depois da execução, **se a partida em regime não foi aplicada** (`an.tranColdStart`, `needsColdStartNotice`): com `steadyStart` aplicado não há aviso, e uma região só de fluxo não é generalizada.
- A referência do exemplo (`data/reference-examples.json`) passou a ser a solução da região (tensão em pu e ângulo de cada barra, perda de cada elemento e corrente e ângulo de cada fase da falta, **guardados por id**, de modo que trocar o valor de duas barras é notado), que não depende do passo. A anterior era a energização a frio.

Limitações anotadas, não corrigidas aqui:
1. **Partida em regime (steadyStart) recusada** ("a rede elétrica não tem regime permanente único"): as 21 cargas `cpl_ac3` são de potência constante, e o cálculo do regime não as aceita; as máquinas também precisariam de torque e campo vindos do fluxo.
2. **RMS recusa o caso** (`rms-load-on-machine-bus` em GS2, GS5 e GS8): essas máquinas dividem a barra com carga, e mudar isso alteraria a topologia do IEEE 30. Sem isso, não há comparação RMS × EMT para este exemplo.

## Comparação com o OpenDSS (fluxo de potência e correntes de curto-circuito)
O exemplo foi montado também no **OpenDSS** (dss-python 0.15.7, licença BSD-3, EPRI), de forma independente do motor do FastSim: `scripts/validacao-ieee30/ieee30-opendss.py` lê os dados em pu (`ieee30-dados.mjs`: caso `case_ieee30` do MATPOWER, despacho do artigo e a GD de 10 MW na barra 12 e 6 MW na 18) e monta linhas, transformadores com tap (`wdg=1 tap=τ`, convenção do MATPOWER), capacitores, cargas PQ constantes, geradores PV (`Model=3`) e a barra 1 como fonte. A saída fica em `scripts/validacao-ieee30/dss_ieee30.json`; o teste `tests/sep-ieee30-opendss.test.mjs` compara o motor com ela e não roda o OpenDSS. `scripts/validacao-ieee30/ieee30-motor.mjs` imprime a comparação.

| Grandeza | Com GD | Sem GD |
|---|---|---|
| Tensão das 30 barras (pu na tensão da zona), maior diferença | 2,8e-4 | 2,4e-4 |
| Ângulo das 30 barras, maior diferença | 0,011° | 0,011° |
| Potência da fonte (motor × OpenDSS) | 194,57 × 194,38 MW | 212,04 × 211,82 MW |
| Perdas ativas (motor × OpenDSS) | 10,976 × 10,964 MW | 12,421 × 12,406 MW |
| Corrente de curto trifásica franca, 29 barras (X′d = 0,3 pu, GD aberta, fonte ideal) | até 0,75 %, motor sempre abaixo | |

- A maior diferença de tensão (barra 5) vem do gerador PV do OpenDSS, que fecha a tensão com tolerância própria (1,0097 em vez de 1,01 pu); no motor as barras PV ficam exatas.
- A potência reativa de cada máquina difere até 2 %, pela mesma tolerância do PV e pela Rs das máquinas do exemplo (a potência ativa no terminal sai 0,1 a 0,3 % abaixo da pedida).
- No estudo de falta o OpenDSS usa X′d = 0,3 pu na base de cada máquina (a hipótese do exemplo), a GD aberta e a fonte ideal. O motor liga a carga pelas tensões pré-falta e o OpenDSS, pelas suas regras de carga; não isolei a causa da diferença de até 0,75 %.
- Não foi tentado: faltas assimétricas, sequência zero (o exemplo usa sequência zero = positiva) e os limites de potência reativa (Qmax/Qmin) dos geradores, que o OpenDSS foi mantido sem limite.
- Para repetir: `pip install dss-python==0.15.7; node scripts/validacao-ieee30/ieee30-dados.mjs > /tmp/ieee30_dados.json; python3 scripts/validacao-ieee30/ieee30-opendss.py /tmp/ieee30_dados.json scripts/validacao-ieee30/dss_ieee30.json`.
