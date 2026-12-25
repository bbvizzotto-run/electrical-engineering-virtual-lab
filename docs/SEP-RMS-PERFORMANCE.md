# Desempenho da RMS: matrizes da rede montadas uma vez por estado

A RMS resolve a rede (`Y·V = I` com tensões fixas) em **toda** avaliação do lado direito: cada estágio do ode45, cada iteração de Newton do Tustin
(o Jacobiano por diferenças finitas faz N + 1 avaliações por iteração), cada instante gravado e cada evento. Antes, cada solução montava a Y e resolvia o
bloco das barras livres por eliminação de Gauss-Jordan, O(n³) com alocação de objetos complexos.

## Como é agora

`createNetworkSolver` (`assets/js/power-systems/phasor-network.js`) segue a gestão de estados do FastSim (`fastsim/network.js`: uma entrada de cache por
estado da rede, contadores de acertos e falhas, limite de entradas):

- **estado da rede** = barras com tensão fixa, shunts das barras (carga congelada, SVC, corte de carga, falta) e, em cada ramo, `enabled`, `z`, `yShunt` e `tap`.
  Chave de texto montada a cada chamada (O(barras + ramos), sem matriz);
- por estado: Y, a inversa do bloco das barras livres (uma vez) e o bloco `Yfk`; depois, cada solução é `V_livre = Z (I_livre − Yfk V_conhecido)`, O(n²);
- uma falta que entra e sai, chaves, relés, taps de OLTC e SVC voltam a estados já vistos e **reaproveitam** a matriz; `cacheLimit` (padrão 256) limita as entradas
  (descarta a menos recente);
- **cargas ZIP**: a admitância muda com a tensão a cada avaliação, então não cabe na chave. Entra como correção diagonal D da matriz de referência da entrada,
  resolvida por iteração de corda `x ← Z (b − D x)` (tolerância 1e-15); se a correção for grande demais (não converge em 30 iterações) a entrada é refeita em torno do
  valor atual (`refactors` nas estatísticas);
- `simulateRms` aceita `networkCache: false` para montar a rede a cada avaliação (referência dos testes); `stats.network` traz `topologies`, `cacheHits`,
  `cacheMisses`, `buildMs` e `refactors`.

## Equivalência e medidas

`tests/sep-rms-cache-rede.test.mjs` compara o resultado com e sem cache (máquina síncrona, falta e carga ZIP, Tustin e ode45) até 1e-9 relativo, e confere que a falta
que entra e sai cria poucos estados e muitos acertos.

Tempo (gerador síncrono + falta trifásica, cadeia de trechos entre a grade e o gerador, 1 s a 1 ms, 1003 pontos; mesma máquina, sem e com cache):

| trechos | sem cache | com cache |
|---|---|---|
| 3 | 0,72 s | 0,37 s |
| 15 | 4,6 s | 1,4 s |
| 30 | 17,4 s | 2,1 s |

Não foi alterado: o Jacobiano do Tustin continua por diferenças finitas, refeito a cada iteração (reaproveitá-lo mudaria os resultados na ordem da tolerância do Newton).
