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

## Jacobiano reaproveitado (Newton modificado no Tustin)

O Jacobiano do passo implícito, `I − h/2·∂f/∂y`, por diferenças finitas, custava N + 1 avaliações da rede por iteração. Agora a **inversa** dele é guardada e reaproveitada
nas iterações e nos passos seguintes, enquanto o passo `h` e a rede forem os mesmos (qualquer evento que não seja `tick` de controlador a descarta). O critério de
convergência é o mesmo (`|Δy| < newtonTol`); o Jacobiano é refeito se a iteração passar de 4 sem fechar, e, se um passo com Jacobiano guardado não converge, ele é refeito do zero e o
passo repetido uma vez antes do erro. Com o Newton modificado a convergência é linear, então há mais iterações, cada uma com **uma** avaliação da rede e um produto matriz-vetor.
`reuseJacobian: false` volta ao comportamento anterior (referência dos testes); `stats.jacobians` conta as montagens.

Dois mecanismos diferentes, para não confundir: o **refresco periódico** (iteração ≥ 4 e par, dentro do mesmo passo) só refaz a inversa e continua o Newton modificado; o **fallback** é a segunda
tentativa do passo, com Newton completo (Jacobiano refeito a cada iteração), e entra quando a primeira tentativa não converge. `stats.newtonFallbacks` conta os fallbacks (ausente quando nenhum
ocorreu); com `reuseJacobian: false` o Newton já é completo e não há segunda tentativa duplicada. Se a inversa do Jacobiano guardado sai singular ou não finita, o passo cai nesse mesmo fallback
em vez de abortar. `createNetworkSolver` recusa `cacheLimit` que não seja inteiro ≥ 1 (`RangeError`) e trata `enabled` diferente de `true`/`false` como erro mesmo quando a chave já está no cache
(`tests/phasor-network-solver-cache.test.mjs` compara o solver com `solvePhasorNetwork` em A→B→A, mudanças no lugar e ZIP).

Medido (gerador síncrono + falta, 1,5 s a 1 ms, 1500 passos, com o cache da rede ligado nos dois casos):

| trechos | Jacobiano refeito | Jacobiano guardado | avaliações da rede | diferença máxima nos sinais |
|---|---|---|---|---|
| 3 | 0,64 s | 0,27 s | 12 703 → 5 514 | 2,8e-10 |
| 30 | 3,3 s | 1,2 s | 12 703 → 4 312 | 3,9e-12 |

A diferença nos resultados é da ordem da tolerância do Newton (1e-10), não de um erro novo. `tests/sep-rms-cache-rede.test.mjs` confere até 1e-8 (máquina, falta e ZIP) e que
os Jacobianos montados caem mais de 20 vezes.

## Teste de igualdade do estado sem montar texto

Depois do cache e do Jacobiano guardado, o perfil (30 trechos) mostrava 27 % do tempo na montagem da chave de texto e 24 % no produto matriz-vetor; o resolvedor denso
(`msolve`) **não aparece** entre as funções mais pesadas, porque a rede só é invertida uma vez por estado e o Jacobiano uma vez por trecho sem eventos. Por isso a troca
do resolvedor denso não foi feita: ela só ganha onde o resolvedor ainda domina (a `main`, antes do cache). Agora o último estado usado é comparado campo a campo, sem alocar
(mesmas barras, ramos, valores e barras de tensão fixa); a chave de texto só é montada quando o estado muda. A verificação de barras desconhecidas passou a usar o índice da entrada.

Tempo (mesmo cenário, 1,5 s a 1 ms, gerador síncrono + falta; mesma máquina, uma rodada):

| trechos | `main` | + cache, Jacobiano (832, 842, 848) | + teste de estado sem texto |
|---|---|---|---|
| 3 | 1,40 s | 0,46 s | 0,28 s |
| 15 | 6,1 s | 1,1 s | 0,92 s |
| 30 | 21,3 s | 1,5 s | 1,1 s |
