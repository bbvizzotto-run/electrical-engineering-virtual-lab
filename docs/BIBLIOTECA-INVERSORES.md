# Biblioteca de inversores (`eevl.inversores`)

Arquivo: [assets/libraries/inversores.evlib](../assets/libraries/inversores.evlib). Família de inversores da etapa B2+ do plano de componentes personalizados
(PR #665), no mesmo padrão da [biblioteca CC-CC](BIBLIOTECA-CC-CC.md). Testes: `tests/library-inversores.test.mjs`. Instale pela janela **Bibliotecas** do FastSim,
em **Catálogo de bibliotecas…** ([EVLIB.md](EVLIB.md), seção 6).

O inversor monofásico em ponte completa já está na CC-CC (`h_bridge`). Esta biblioteca traz os trifásicos. As demais famílias (DAB, controle com rede, LCC e MMC)
ficam fora do escopo (decisão do autor: só a família de inversores).

Dois componentes, cada um com o parâmetro `level` (`variants`): `switched` (chaveado, o padrão) e `average` (médio).

| Componente | Pinos | Entradas | Saídas |
| --- | --- | --- | --- |
| `inverter_2l` | `p`, `n` (barramento CC), `a`, `b`, `c` | `ma`, `mb`, `mc`, índices de modulação, limitados a [−1, 1] | `ia`, `ib`, `ic`, correntes que saem pelas fases |
| `inverter_npc` | `p`, `o`, `n` (barramento CC, com o ponto médio `o`), `a`, `b`, `c` | `ma`, `mb`, `mc`, limitados a [−1, 1] | `ia`, `ib`, `ic` |

As cargas ficam fora, nas fases. Não há filtro nem fonte CC dentro: o barramento é ligado por fora (no NPC, as duas metades `p`–`o` e `o`–`n`).
Os três índices são independentes, de modo que injeção de terceiro harmônico, SVPWM e controle em dq entram pelo circuito externo.

## Dois níveis (`inverter_2l`)

- **Chaveado:** seis chaves (`Ron`), cada uma com diodo em antiparalelo, e um `pwm` de portadora triangular de −1 a 1 na frequência `fsw`, com os três braços
  na mesma portadora. `deadTime` (padrão 0) dá o tempo morto do `pwm`.
- **Médio:** em relação a `n`, $v_k = \tfrac{1+m_k}{2}V_{cc}$, e a entrada drena $\sum_k \tfrac{1+m_k}{2}\,i_k$. Sem perdas, sem tempo morto e sem ondulação.

Com $m_k = M\cos(\omega t - \varphi_k)$, a tensão de fase fundamental tem pico $M\,V_{cc}/2$ (sem terceiro harmônico, $M \le 1$).

## NPC de três níveis (`inverter_npc`)

- **Chaveado:** quatro chaves por braço (`Ron`) com diodos em antiparalelo e dois diodos de grampeamento ligados a `o`. Duas portadoras triangulares em fase,
  de 0 a 1 e de −1 a 0, comandam o braço: com $m>0$ ele alterna entre `p` e `o`, e com $m<0$, entre `o` e `n`. Sem tempo morto.
- **Médio:** com $V_{po}$ e $V_{on}$ as tensões das duas metades do barramento,
  $v_k = \max(m_k,0)\,V_{po} + \min(m_k,0)\,V_{on}$ (em relação a `o`). As correntes drenadas dos terminais são
  $i_p = \sum_k \max(m_k,0)\,i_k$ e $i_n = \sum_k \max(-m_k,0)\,i_k$, e o ponto `o` fecha o restante. A corrente em `o` carrega e descarrega as duas metades
  do barramento: equilibrá-las é papel do circuito externo (por exemplo, um barramento de duas fontes ou capacitores com controle).

## Hipóteses e limitações

- **Médio:** sem perdas na chave e no diodo (`Ron` não entra), sem tempo morto e sem ondulação de chaveamento.
- **Chaveado:** erro de primeira ordem no passo, como na CC-CC; escolha `dt` em dezenas de passos por período de chaveamento.
- **Carga:** com neutro flutuante, o circuito externo precisa de um caminho ao terra (por exemplo, `rpar` nos indutores); a ondulação da corrente depende de haver
  indutância na carga.
- Sem modulação de terceiro harmônico, SVPWM, balanceamento do ponto neutro e tipo T: não estão na biblioteca.

## Testes

Carga RL série em estrela de neutro flutuante, $V_{cc} = 600$ V, 50 Hz, em regime (últimos dois ciclos):

- **Fundamental:** com índices senoidais $M = 0{,}8$, a corrente RMS da fundamental (por projeção em seno e cosseno) é $M\,V_{cc}/(2\sqrt{2}\,|Z|)$: o médio fica a 0,2 %, e o chaveado, a 1 %, nos dois inversores.
- **Níveis:** a tensão do braço tem dois valores (0 e $V_{cc}$) no de dois níveis e três ($-V_{cc}/2$, 0 e $+V_{cc}/2$) no NPC.
- **`Ron`:** passar de 1 mΩ a 1 Ω muda a corrente do chaveado nos dois inversores.
- **Balanço de potência**, com modulações assimétricas e deslocadas: no de dois níveis, $P_{cc} = V_{cc}\,i_p = \sum_k v_k i_k$ (médio a 0,1 %, chaveado a 1 %). No NPC, com $V_{po} \neq V_{on}$, a KCL fecha em `p`, `n` e `o` (correntes positivas entrando no conversor) e
  $P_{cc} = V_{po}\,i_p - V_{on}\,i_n = \sum_k v_k i_k$ (médio a 0,1 %, chaveado a 1,5 %).
