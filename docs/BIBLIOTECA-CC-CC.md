# Biblioteca CC-CC (`eevl.cc_cc`)

Arquivo: [assets/libraries/cc-cc.evlib](../assets/libraries/cc-cc.evlib). Item B1 do plano de componentes personalizados (PR #665). Testes:
`tests/library-cc-cc.test.mjs`. Instale pela janela **Bibliotecas** do FastSim, em **Catálogo de bibliotecas…** ([EVLIB.md](EVLIB.md), seção 6).

Cinco componentes, cada um com o parâmetro `level` (`variants`, um bloco por escolha): `switched` (chaveado, o padrão) e `average` (médio). A
instância escolhe o seu nível nas propriedades, e duas instâncias do mesmo conversor podem usar níveis diferentes.

| Componente | Pinos | Entrada de comando | Saída |
| --- | --- | --- | --- |
| `buck` | `inp`, `out`, `com` | `d`, razão cíclica, limitada a [0, 1] | `il`, corrente no indutor |
| `boost` | `inp`, `out`, `com` | `d`, limitada a [0, 1] | `il` |
| `buck_boost` | `inp`, `out` (negativa em relação a `com`), `com` | `d`, limitada a [0, 1] | `il` |
| `bidirectional` | `hv` (barramento), `lv` (bateria), `com` | `d`, razão cíclica da chave superior, limitada a [0, 1] | `il`, positiva do barramento para a bateria |
| `h_bridge` | `p`, `n` (barramento CC), `a`, `b` (saída) | `m`, índice de modulação, limitado a [−1, 1] | `ia`, corrente que sai por `a` |

Os três primeiros têm o indutor (`L`, com resistência série `rL`) e o capacitor de saída (`C`) dentro. O bidirecional tem só o indutor, no lado de
baixa: os capacitores do barramento e da bateria ficam fora. A ponte H não tem filtro: a carga fica fora, entre `a` e `b`.

**Bidirecional.** É a meia ponte síncrona que liga uma bateria a um barramento CC. A mesma razão cíclica serve como buck (do barramento para a
bateria) e como boost (da bateria para o barramento). O sentido da potência sai das tensões ligadas: com $d\,V_{hv}$ maior que a tensão da
bateria, ela carrega; com menor, descarrega. As duas chaves conduzem nos dois sentidos, e por isso não há condução descontínua, nem no chaveado
nem no médio.

## Nível chaveado

- **Buck, boost e buck-boost:**
  - uma chave (`switch`, resistência `Ron` fechada) e um diodo (`diode`, `Vf = 0`);
  - a chave é comandada por um `pwm` interno de portadora dente de serra, de 0 a 1, na frequência `fsw`: a chave fecha enquanto $d$ é maior que a portadora.
- **Bidirecional:** duas chaves complementares (a superior com $d$), cada uma com diodo em antiparalelo, e o mesmo `pwm` dente de serra, sem tempo morto.
- **Ponte H:**
  - quatro chaves (`Ron`), cada uma com diodo em antiparalelo;
  - modulação bipolar: um `pwm` de portadora triangular, de −1 a 1, comanda os pares `SA1`/`SB2` e `SB1`/`SA2`, complementares e sem tempo morto.
  - Os diodos dão caminho à corrente da carga no instante em que as duas chaves de um braço estão abertas; sem eles, com `switchingEvents`, esse
    instante cortava a corrente de uma carga indutiva.

O nível chaveado representa a condução descontínua. O erro dele é de primeira ordem no passo. Nos testes, com 100 e 200 passos por período, a tensão
de saída fica a menos de 0,6 % do valor analítico, e o erro cai com o passo.

## Nível médio

Fontes comandadas pelos valores médios em um período de chaveamento, com $d$ no lugar do comando da chave:

| Conversor | Nó da chave (fonte de tensão) | Corrente de entrada | Corrente na saída |
| --- | --- | --- | --- |
| buck | $v_{sw} = d\,V_{in}$ | $d\,i_L$ | pelo indutor |
| boost | $v_{sw} = (1-d)\,V_o$ | pelo indutor | $(1-d)\,i_L$ |
| buck-boost | $v_{sw} = d\,V_{in} + (1-d)\,V_o$ | $d\,i_L$ | $(1-d)\,i_L$ |
| bidirecional | $v_{sw} = d\,V_{hv}$ | $d\,i_L$ (no lado de alta) | pelo indutor, para o lado de baixa |
| ponte H | $v_a = \tfrac{1+m}{2}V_{cc}$, $v_b = \tfrac{1-m}{2}V_{cc}$ (em relação a `n`) | $m\,i_a$ | — |

As fontes não têm perdas: a potência de entrada é a de saída, mais a perda em `rL`.

**Hipóteses e limitações do médio:**

- **Condução contínua.** Com carga leve, o chaveado entra em condução descontínua e a tensão sobe acima de $d\,V_{in}$. O médio não representa
  isso, e a corrente média do indutor pode ficar negativa. O teste de carga leve mostra a diferença.
- **Sem perdas na chave e no diodo.** `Ron` não entra.
- **Sem ondulação de chaveamento.**

## Regime permanente (testes)

Com carga resistiva $R$ e a resistência $r_L$ do indutor, em condução contínua:

$$V_o = \frac{G(d)\,V_{in}}{1 + r_L/(k^2 R)}$$

| Conversor | $G(d)$ | $k$ |
| --- | --- | --- |
| buck | $d$ | 1 |
| boost | $1/(1-d)$ | $1-d$ |
| buck-boost | $-d/(1-d)$ | $1-d$ |

O bidirecional como buck segue a linha do buck. Como boost, com a fonte no lado de baixa e carga $R$ no barramento, segue $V_{hv} = V_{lv}/d$,
dividido por $1 + r_L/(d^2 R)$. Entre um barramento de tensão $V_{hv}$ e uma bateria de tensão $V_b$ e resistência interna $R_b$, vale
$i_L = (d\,V_{hv} - V_b)/(R_b + r_L)$, positiva na carga e negativa na descarga.

O médio reproduz $V_o$ e o balanço de potência a 0,1 %. Na ponte H, a corrente média numa carga RL é $m\,V_{cc}/R$, nos dois sentidos de $m$.
