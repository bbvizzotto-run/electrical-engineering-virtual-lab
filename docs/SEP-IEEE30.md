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
- Referência (barra 1) é fonte ideal; geradores 2, 5, 8, 11, 13 são `wfsm` com tensão controlada (barras PV) e X′d = 0,3 pu (dados ilustrativos, sem dinâmica).
- Zonas de tensão 132/33/11 kV; barra 9 tratada como 11 kV. Sequência zero = positiva.
- Transformadores no modo elétrico: `tap = 1/τ` (convenção MATPOWER), impedância 99,9 % no lado X e 0,1 % no lado H (zero numa das pernas quebra o Newton).
- Linhas sem shunt no componente; a carga de linha entra como capacitor por barra.
- GD de 10 MW (barra 12) e 6 MW (barra 18) como fonte de corrente (conversor); faltas FLT2/4/5/8/12/18 por cenário, só FLT12 ligada por padrão.

## Correção encontrada na SEP
`assets/js/fastsim/sep-flow-network.js`: a propagação das tensões-base usava a relação do transformador **com o tap**; com taps fora do nominal em malha dava "Conflicting voltage bases". Agora usa a relação nominal (`nominal`), e o tap só entra no fluxo.

## Regerar e testar
`node scripts/build-ieee30-example.mjs [--check]` (dados em `scripts/lib/ieee30-data.mjs`, desenho em `scripts/lib/ieee30-example.mjs`). Teste: `tests/fastsim-ieee30.test.mjs`.
