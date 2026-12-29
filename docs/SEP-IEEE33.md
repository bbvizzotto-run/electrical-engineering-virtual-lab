# IEEE 33 barras — contingências N-1 de um alimentador radial

Exemplo FastSim `ieee33-contingencias.evlm` (issue #1004).
Dados físicos do benchmark Baran–Wu, [MATPOWER case33bw](https://matpower.org/docs/ref/matpower6.0/case33bw.html),
[artigo original](https://doi.org/10.1109/61.25627). Base escolhida de 10 MVA,
12,66 kV linha-linha, sequência positiva; referência ideal na barra 1, 1 pu,
ângulo zero. Cargas PQ constantes, demanda total de 3715 kW e 2300 kvar.
As impedâncias ôhmicas são as do benchmark, sem alteração ao mudar a base.
O Scc do equivalente é um parâmetro de preenchimento para o componente; não
representa um dado medido ou um estudo de curto-circuito deste alimentador.

## Uso

Em FastSim, Exemplos → Sistemas elétricos de potência → IEEE 33 barras:
contingências N-1. Abra o caso `base` ou um cenário `n1_f_t` (linha entre as
barras f e t), execute Simular (ponto de operação) e examine o resultado da região SEP.
Há 33 cenários no mesmo modelo: base e uma abertura por linha normalmente fechada.
As cinco interligações 21–8, 9–15, 12–22, 18–33 e 25–29 permanecem abertas em todos
os cenários. Nenhuma abertura anterior é acumulada. As ilhas sem referência
não são energizadas; ausência de tensão (null) não é divergência numérica.

Selecione vários cenários e use Simular selecionados, com o tipo de análise
Ponto de operação. O lote usa workers de fluxo de potência e mantém o resultado
por cenário, com exportação JSON e CSV de barras. A comparação temporal não
se aplica ao fluxo.

### Painel «Contingências N-1»

Quando pelo menos dois cenários foram resolvidos como ponto de operação, o painel
**Contingências N-1** (abaixo do fluxo de potência da região) mostra:

- a tabela por cenário: linha aberta, barras energizadas/total, P e Q interrompidas
  (kW, kvar), V mín. e V máx. (pu, **só nas barras energizadas**), perdas ativas (kW) e o tempo do solver (ms);
- o gráfico da potência ativa interrompida por contingência e o **ranking** das linhas pela carga não atendida;
- o perfil de tensão por barra do caso base (tracejado) e do caso selecionado (clique numa linha da tabela, numa barra
  dos gráficos ou use o seletor); a linha se interrompe nas barras desenergizadas;
- **Exportar CSV** e **Exportar JSON** (tabela, ranking e tensões, sem arredondar).

Valores indisponíveis (fluxo que falhou, caso base ausente, nenhuma barra energizada) aparecem como «—» e vão
vazios ao CSV, nunca como zero. «Potência interrompida» é potência no instante da abertura: sem duração não há energia
não suprida. O cálculo está em `assets/js/fastsim/sep-contingency.js` (puro, com `tests/fastsim-sep-contingency.test.mjs`);
`experiments/fast-sim/contingency-panel.js` só desenha. Só a primeira região do desenho entra na tabela.

### Script no EEVL Scripts e relatório em Node

A função `powerflow` do EEVL Scripts resolve o mesmo ponto de operação por cenário
([SCRIPT-RUNTIME.md](SCRIPT-RUNTIME.md)). O script didático
[`docs/evlm/scripts/ieee33_n1.evls`](evlm/scripts/ieee33_n1.evls) percorre as 32 aberturas, imprime o ranking e faz os gráficos de
potência interrompida e de perfil de tensão (copie-o e o modelo para a pasta aberta do EEVL Scripts). Para gerar o relatório sem navegador, com os
mesmos números do painel, use a rotina Node, sem dependências adicionais:

```sh
node scripts/ieee33-contingencies.mjs > ieee33.csv
node scripts/ieee33-contingencies.mjs --json > ieee33.json
```

O CSV tem as colunas `scenario, label, open, converged, buses, buses_energized, buses_deenergized, P_served_kW, Q_served_kvar,
P_interrupted_kW, Q_interrupted_kvar, Vmin_pu, Vmax_pu, loss_kW, iterations, time_ms`; o JSON traz também o ranking e as 33 tensões por
cenário (null se desenergizada). A rotina termina com erro se o fluxo falhar, em vez de confundir falha com interrupção. O tempo é
o de cada cálculo no Node e varia entre execuções; não entra nas comparações de teste.

## Validação

`node --test tests/fastsim-ieee33.test.mjs` compara os 33 casos com um
backward/forward sweep radial independente, em fasores de fase e unidades SI,
sem reutilizar a álgebra ou o solver EEVL. A conectividade foi verificada
por busca a partir da barra 1, inclusive quando só resta essa barra.
Verifica também demanda atendida e balanço P/Q; repete o caso base após a
varredura para comprovar independência das aberturas. Tolerâncias: 1e-7 pu
para tensão, 0,05 W para perdas ativas, 1 W/var para balanço.

Resultados locais (Node, modelo gerado a partir de `scripts/lib/ieee33-data.mjs`):

| Caso | Barras energizadas | P atendida (kW) | P interrompida (kW) | Vmin energizada (pu) | Perdas (kW) |
|---|---:|---:|---:|---:|---:|
| Base | 33 | 3715 | 0 | 0,913090 | 202,677 |
| 1–2 | 1 | 0 | 3715 | 1,000000 | 0 |
| 2–3 | 6 | 460 | 3255 | 0,994236 | 1,282 |
| 32–33 | 32 | 3655 | 60 | 0,914511 | 191,334 |

Máximo desvio em todas as contingências: 1,52e-9 pu de tensão e 0,00572 W
de perdas ativas. O caso base está também na referência versionada (33
tensões, ângulos e perdas por elemento), por solução algébrica, não em
partida EMT.

Limites: comparação numérica com implementação independente, não execução
do MATPOWER/OpenDSS nem validação experimental. Não foram atribuídos limites
térmicos fictícios. Não há reconfiguração automática, GD ilhada, proteção
dinâmica, duração de interrupção nem energia não suprida. O estudo opcional de
restauração (fechar uma interligação) não faz parte desta entrega.

Regeneração: `node scripts/build-ieee33-example.mjs`; depois
`npm run examples:build` e `npm run offline:manifest`. Mudanças deliberadas
no caso base precisam de nova versão do registro de referência.
