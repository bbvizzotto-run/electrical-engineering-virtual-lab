# Streaming adaptativo de vídeo (ABR) / Adaptive video streaming (ABR)

Aplicativo v1.0.0 em [Comunicações Digitais](../simulators/digital-communications/adaptive-streaming/index.html).
Interface, explicações, erros e equações disponíveis em PT-BR, EN e ES.
Modelo do experimento: [model.js](../simulators/digital-communications/adaptive-streaming/model.js).
Simulação e regras na biblioteca compartilhada: [adaptive-streaming.js](../assets/js/core/adaptive-streaming.js).
Contratos em [API.md](API.md); evidências em [validation/adaptive-streaming.md](validation/adaptive-streaming.md).

## Objetivo e experiências

Mostrar como um player DASH/HLS escolhe a qualidade de cada segmento e por que isso é uma troca entre bitrate, travamentos e estabilidade. Três regras clássicas rodam sobre a mesma trilha de rede e a mesma escada de bitrates: por vazão (média harmônica), por buffer (BBA-0) e BOLA-BASIC. O aplicativo mostra uma tabela de resultados, uma linha do tempo com vazão, bitrate escolhido, nível do buffer e travamentos, e a composição do QoE linear.

Experiências guiadas:

1. **Queda brusca de banda:** 6 Mbit/s até 60 s, 1,2 Mbit/s até 140 s, depois 6 Mbit/s; buffer de 30 s.
2. **Rede oscilante:** onda quadrada 4,8/1,2 Mbit/s com período de 24 s. A regra por vazão troca de qualidade mais vezes que a regra por buffer.
3. **Buffer pequeno:** rede móvel com buffer máximo de 10 s. Com reserva de 20 % (2 s) e segmentos de 4 s, o BBA-0 trava com frequência.
4. **Escada com lacunas:** níveis de 0,4, 4,5 e 8 Mbit/s numa rede de média 3 Mbit/s. A regra por vazão nunca sobe de 0,4 Mbit/s; as regras por buffer arriscam o nível de 4,5 Mbit/s.
5. **Rede móvel:** trilha aleatória com semente.

## Modelo da sessão

- Escada $R_1 < \dots < R_M$ em kbit/s; segmentos de $\tau \in \{2, 4, 6\}$ s com $R\tau$ kbit (bitrate constante); $N = \mathrm{round}(D/\tau)$ segmentos para um vídeo de $D$ s.
- Trilha de vazão $c(t)$ constante por partes, em passos de 1 s, mantendo o último valor após o fim. O tempo de download $d$ resolve $\int_{t}^{t+d} c = R\tau$ exatamente.
- O segmento $k$ é pedido quando o anterior termina. Se a reprodução já começou, o buffer esvazia $d$ segundos; se zerar, o tempo restante é travamento e a reprodução volta quando o segmento chega. Ao chegar, o buffer ganha $\tau$.
- A reprodução começa quando o buffer tem $\tau$ segundos (atraso inicial = fim do primeiro download). Se $B > B_{\max} - \tau$, o player espera $B - (B_{\max} - \tau)$ antes do próximo pedido, de modo que o buffer nunca passa de $B_{\max}$. Exige $B_{\max} \ge 2\tau$.
- Sem latência de requisição por padrão (o núcleo aceita `latency`), sem TCP, cabeçalhos ou concorrência: um único player usa toda a vazão.

## Regras

1. **Por vazão:** estimativa $\hat{C}$ = média harmônica das 5 últimas vazões medidas $C_j = R_j\tau/d_j$; escolhe o maior $R_m \le 0{,}9\,\hat{C}$. O primeiro segmento usa $R_1$.
2. **BBA-0** (Huang et al., 2014): reserva $r = 0{,}2\,B_{\max}$ e colchão $c = 0{,}6\,B_{\max}$; mapa linear $f(B)$ entre $R_1$ e $R_M$. Com histerese do artigo: sobe para $\max\{R_i < f(B)\}$ só se $f(B) \ge R_+$ e desce para $\min\{R_i > f(B)\}$ só se $f(B) \le R_-$, em que $R_\pm$ são os níveis vizinhos do anterior.
3. **BOLA-BASIC** (Spiteri, Urgaonkar e Sitaraman, 2016), parametrizado como no dash.js: $u_m = \ln(R_m/R_1) + 1$, $B_{\min} = \min(10, B_{\max}/2)$, $\gamma p = (u_M - 1)/(B_{\max}/B_{\min} - 1)$, $V = B_{\min}/\gamma p$ e $m^\star = \arg\max_m (V(u_m + \gamma p) - B)/R_m$.

## QoE

QoE linear de Yin et al. (2015): $\sum q(R_k) - \lambda \sum |q(R_{k+1}) - q(R_k)| - \mu T_{\mathrm{rb}} - \mu_s T_{\mathrm{st}}$, com $q(R)$ em Mbit/s, $\lambda = 1$ e $\mu = \mu_s$ igual ao maior bitrate da escada em Mbit/s, como em Mao et al. (2017). (Sem `mu`, a função do núcleo usa o maior bitrate escolhido na sessão.) O app mostra também a média por segmento.

## Trilhas de rede (modelo do aplicativo)

- **Constante:** valor de referência $\bar{c}$.
- **Queda:** $2\bar{c}$ até 60 s, $0{,}4\bar{c}$ até 140 s, depois $2\bar{c}$.
- **Oscilante:** $1{,}6\bar{c}$ e $0{,}4\bar{c}$ alternados a cada 12 s.
- **Móvel:** processo AR(1) em log ($\rho = 0{,}9$) com quedas de 5 s a 15 % do valor (probabilidade 0,8 % por segundo), normalizado para média $\bar{c}$ e piso de 50 kbit/s; semente Mulberry32. É sintético, não uma medição real.

## Domínio, limites e erros

- $\bar{c} \in [0{,}3; 20]$ Mbit/s (`MEAN`); trilha (`TRACE`); escada (`LADDER`); $\tau \in \{2, 4, 6\}$ (`SEGMENT`); $B_{\max} \in [8, 120]$ s e $\ge 2\tau$ (`BUFFER`); $D$ inteiro em $[60, 600]$ s (`DURATION`); semente inteira em $[1, 2^{31} - 1]$ (`SEED`). Os erros são `RangeError` com a propriedade `code`.
- Parâmetros fixos de BBA e BOLA; sem regras híbridas (MPC) ou aprendidas (Pensieve).

## Referências gerais

- Huang, T.-Y. et al. "A buffer-based approach to rate adaptation: evidence from a large video streaming service", *ACM SIGCOMM*, 2014.
- Spiteri, K.; Urgaonkar, R.; Sitaraman, R. K. "BOLA: near-optimal bitrate adaptation for online videos", *IEEE INFOCOM*, 2016.
- Yin, X. et al. "A control-theoretic approach for dynamic adaptive video streaming over HTTP", *ACM SIGCOMM*, 2015.
- Mao, H.; Netravali, R.; Alizadeh, M. "Neural adaptive video streaming with Pensieve", *ACM SIGCOMM*, 2017.
- ISO/IEC 23009-1, *Dynamic adaptive streaming over HTTP (DASH)*.

## English

Segment-level simulation of a DASH/HLS player over piecewise-constant throughput traces, comparing a harmonic-mean throughput rule, BBA-0 (with the paper's hysteresis) and BOLA-BASIC (dash.js parameters), with the linear QoE of Yin et al. Playback starts after one segment; stalls last until the next segment arrives; the player idles to keep the buffer below its maximum. Traces are synthetic. Shared algorithms live in `assets/js/core/adaptive-streaming.js`.

## Español

Simulación por segmentos de un reproductor DASH/HLS sobre trazas de caudal constantes por tramos, comparando una regla por caudal con media armónica, BBA-0 (con la histéresis del artículo) y BOLA-BASIC (parámetros de dash.js), con el QoE lineal de Yin et al. Las trazas son sintéticas.
