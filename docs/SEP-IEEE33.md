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
se aplica ao fluxo. Para gerar um relatório consolidado de contingências,
use também a rotina Node, sem dependências adicionais:

```sh
node scripts/ieee33-contingencies.mjs > ieee33.csv
node scripts/ieee33-contingencies.mjs --json > ieee33.json
```

O relatório contém cenário, trecho aberto, barras energizadas/desenergizadas,
potência ativa e reativa atendida e interrompida, tensão mínima/máxima entre
barras energizadas, perdas ativas; o JSON contém também as 33 tensões
ordenadas pelo número da barra (null se desenergizada). A rotina termina
com erro se o fluxo falhar, em vez de confundir falha com interrupção.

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
dinâmica, duração de interrupção, energia não suprida ou integração do
relatório consolidado com Script Studio/GUI nesta etapa.

Regeneração: `node scripts/build-ieee33-example.mjs`; depois
`npm run examples:build` e `npm run offline:manifest`. Mudanças deliberadas
no caso base precisam de nova versão do registro de referência.
