# Validação — Streaming adaptativo de vídeo (ABR)

- **Versão do modelo:** `1.0.0`
- **Ambiente de execução dos testes:** Node.js `v22+` (`node --test tests/adaptive-streaming.test.mjs`)
- **Escopo:** verificação analítica e por propriedades da simulação e das regras em `assets/js/core/adaptive-streaming.js` e do experimento em `simulators/digital-communications/adaptive-streaming/model.js`. Não houve comparação com execuções do dash.js ou com trilhas de rede medidas.

## Casos verificados

| Caso | Critério / referência | Resultado |
|---|---|---|
| Tempo de download | Integração exata em trilhas constantes por partes, inclusive início no meio de um passo e após o fim da trilha | Aprovado |
| Média harmônica e seleção | Valores analíticos; margem de 90 % na regra por vazão | Aprovado |
| BBA-0 | Mapa $f(B)$ na reserva, no colchão e acima dele; histerese de subida, permanência e descida conforme Huang et al. (2014) | Aprovado |
| BOLA | Parâmetros $u_m$, $\gamma p$ e $V$ como no dash.js; escolha não decrescente com o buffer; extremos (buffer vazio → menor nível, perto do alvo → maior) | Aprovado |
| Rede rápida | Sem travamento, primeiro segmento no menor nível e depois o maior; atraso inicial $R_1\tau/c$ | Aprovado |
| Rede lenta (analítico) | $c = 200$ kbit/s, $R = 300$ kbit/s, $\tau = 4$ s: $d = 6$ s, travamento $(N-1)\cdot 2$ s em $N-1$ eventos, fim do download em $6N$ s | Aprovado |
| Limite do buffer | O buffer nunca passa de $B_{\max}$; esperas registradas; conservação do tempo de reprodução | Aprovado |
| QoE linear | Componentes e média por segmento recalculados à mão | Aprovado |
| Trilhas | Determinismo, positividade, formas documentadas e média da trilha móvel (tolerância 2 %) | Aprovado |
| Contabilidade | Para todas as experiências e regras: N registros, bitrates da escada, soma dos intervalos de travamento igual ao tempo total | Aprovado |
| Resultados didáticos | Rede oscilante: regra por vazão troca mais que BBA; escada com lacunas: regra por vazão fica em 0,4 Mbit/s; buffer de 60 s nunca trava mais que o de 10 s | Aprovado |
| Entradas inválidas | Códigos `TRACE`, `MEAN`, `LADDER`, `SEGMENT`, `BUFFER`, `DURATION`, `SEED`; escada não crescente e índice inválido | Aprovado |
| Traduções | Mesmas chaves e marcadores em PT-BR, EN e ES; delimitadores `$` balanceados | Aprovado |

## Referências

- Huang et al. (2014), Spiteri, Urgaonkar e Sitaraman (2016) e Yin et al. (2015), conforme [ADAPTIVE-STREAMING.md](../ADAPTIVE-STREAMING.md).
