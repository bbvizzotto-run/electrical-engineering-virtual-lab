# Plano — widgets no Canvas comum (FastSim e EEVL Spice)

**Estado: etapas W0 a W7 concluídas; as PRs de cada uma estão no §10.** As seções 2 a 9 descrevem
a auditoria e as decisões iniciais, não a situação atual do código. Este documento detalha a etapa 6
("compartilhar instrumentos e widgets progressivamente") de
[SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#8-direção-de-implementação) e não substitui as
regras de [ARCHITECTURE.md](../ARCHITECTURE.md) nem de
[UI-CONVENTIONS.md](UI-CONVENTIONS.md). O que já funciona está em
[FAST-SIM.md](FAST-SIM.md), [VISUAL-EDITOR.md](VISUAL-EDITOR.md) e [API.md](API.md).

> Leitura adotada de "widgets": elementos interativos colocados **no próprio Canvas do
> diagrama**, de dois tipos: **comando** (botão, slider, knob, chave, entrada numérica,
> seletor) e **visualização** (display numérico, gauge, LED, barra, mini-scope). Se o
> pedido era outra coisa, as seções 3 a 6 mudam, mas a 2 e a 7 continuam valendo.

## 1. O que já está decidido (não rediscutir)

- Widgets pertencem ao mesmo Canvas do modelo; **não há Canvas supervisório separado**
  (ARCHITECTURE.md, UI-CONVENTIONS.md, SHARED-COMPONENTS.md §3.5).
- Widget de comando é **source** de sinal; widget de visualização é **sink**.
- No FastSim o comando alimenta portas de sinal. No Spice o widget **não** externaliza
  parâmetros por conta própria: age por um **adaptador elétrico explícito e inspecionável**
  (por exemplo, uma fonte de tensão); a visualização observa grandezas via probe.
- Mesma identidade, símbolo e interação nos dois workspaces; adaptadores diferentes
  (SHARED-COMPONENTS.md §1 e §4).
- A representação gráfica nunca altera a matemática; widgets saem como vetor na exportação SVG.
- Sem compatibilidade com arquivos `.evlm` antigos (decisão do autor), sem código de legado.
  Isso vale para a linguagem `.evlm`, **não** para o `FORMAT_VERSION` do documento (§3.2).

## 2. Lacuna encontrada (o que falta de fato)

1. **Não há tipo de componente "widget".** O que existe são o scope `probe` do FastSim
   (grava o sinal, não desenha nada no Canvas), a Sonda de fio (`experiments/fast-sim/probe-layer.js`,
   camada SVG fora do documento), os medidores `voltmeter`/`ammeter` com saída de sinal e
   o desenho livre/notas (`canvas-drawing.js`, `canvas-note.js`).
2. **A simulação não aceita entrada do usuário durante a execução.** O Worker do FastSim
   só entende `run`, `pause`, `resume`, `sweep`, `script`, etc. (`assets/js/fastsim/sim-worker.js`);
   o modo ao vivo e a simulação contínua só **emitem** fatias (`onChunk`). No Spice a
   análise transiente roda em lote e devolve o resultado inteiro
   (`assets/js/circuits/workspace-worker.js`), sem fatias.
3. **Não há um contrato de widget** (portas, tipo de saída, estado, persistência, i18n,
   acessibilidade) nem rota de valor "comandado × valor do Inspector".

A conclusão que molda o plano: **widgets de visualização são baratos e podem vir primeiro;
widgets de comando só fazem sentido pleno com um canal de entrada em tempo de execução**,
que hoje não existe em nenhum dos dois motores.

## 3. Arquitetura proposta

### 3.1 Módulos compartilhados (sem DOM e sem dependência dos apps)

Seguindo a separação de AGENTS.md (infraestrutura compartilhada × funcionalidade específica):

| Módulo (novo) | Responsabilidade |
|---|---|
| `assets/js/editor/widgets/contract.js` | Registro de tipos de widget: id, papel (`source`/`sink`), tipo de sinal (`real`, `int`, `bool`), parâmetros do Inspector, tamanho, portas. Puro, testável em Node. |
| `assets/js/editor/widgets/symbols.js` | Geometria e desenho SVG (vetorial) de cada widget, estados normal/foco/desabilitado; também usado pela exportação SVG. |
| `assets/js/editor/widgets/state.js` | Estado de execução de um widget (valor comandado, última leitura), separado do documento salvo. |
| `assets/js/editor/widgets/interaction.js` | Ponteiro, teclado e toque; não acopla ao motor, só emite `onCommand(id, valor)`. |
| `assets/js/editor/widgets/adapters/fastsim.js` | Source → sinal de entrada do FastSim; sink ← sinal gravado/ao vivo. |
| `assets/js/editor/widgets/adapters/spice.js` | Source → fonte elétrica explícita; sink ← probe de V/I. |

Os dois domínios (`domains/fastsim.js`, `domains/analog.js`) só **registram** os tipos de widget
com o adaptador correspondente, como já fazem com os blocos Math/Logic.

### 3.2 Modelo no documento

- Um widget é um componente comum do editor (`document.js`): posição, rotação, id estável,
  parâmetros no Inspector. Isso reaproveita seleção, undo/redo, copiar/colar, alinhamento,
  snap, exportação e Presenter Mode sem código novo.
- **No documento vai só a configuração** (faixa, passo, unidade, rótulo, valor inicial,
  estilo). O **valor em execução não é salvo** no `.evlm`; o valor inicial é o do Inspector.
- Portas: source tem uma saída de sinal; sink tem uma entrada. Widget de comando no FastSim
  usa `portKind` de sinal; no Spice, ver 3.4.
- **Versão do documento × linguagem `.evlm`.** São coisas distintas. `FORMAT_VERSION` (hoje 6, em
  `assets/js/editor/document.js`) é do documento **compartilhado** dos dois domínios, e `fromJSON`
  rejeita qualquer outra versão com `unsupported-version`. A decisão do autor de não manter legado
  `.evlm` não autoriza, por si só, invalidar documentos v6 sem widgets. Regra: **manter a versão 6**
  se o esquema permitir, o que é o caso esperado, pois widgets são componentes comuns com
  parâmetros e a ausência deles não muda o formato. Só se a verificação mostrar quebra necessária,
  explicitar o alcance (qual domínio, quais documentos) e testar separadamente: (a) abertura de um
  documento v6 **sem widgets** em cada domínio, (b) abertura de um `.evlm`.

### 3.3 FastSim

- **Sink** (display, gauge, LED, barra, mini-scope): lê sinais do buffer ao vivo
  (`live-buffer.js`) e, no fim da execução, do resultado gravado. Atualização limitada a um
  `requestAnimationFrame`; reduz pontos como o scope ao vivo já faz. Funciona em execução
  normal, ao vivo e contínua.
- **Source** (botão, slider, chave, knob, numérico, seletor): precisa de **canal de entrada em
  execução**:
  - protocolo novo no Worker: `{type:'input', id, kind, value, seq}`. O Worker recebe mensagens
    entre fatias (`yieldMs: 30`), então várias podem chegar antes da próxima leitura. Por isso
    há **dois canais por tipo de widget**: *nível* (slider, numérico, chave, seletor), em que só
    o último valor por id importa e é lido **no início de cada passo**; e *evento discreto*
    (botão momentâneo: pressionar e soltar), em que cada borda entra numa **fila ordenada por
    `seq`** e **nenhuma é descartada**. Regra: o motor aplica no máximo uma borda por id a cada
    passo, na ordem de chegada; pressionar e soltar na mesma fatia viram dois passos
    consecutivos, de modo que o pulso mínimo dura **um passo** (nunca zero). O motor devolve, para
    cada comando, o **instante e o passo efetivamente aplicados**;
  - sem execução em andamento (ou fora do modo ao vivo/contínuo) o source devolve o **valor
    inicial** do Inspector, então o modelo simula igual a um `constant`;
  - em execução normal (não ao vivo) o widget fica desabilitado visualmente, com dica
    (decisão §7.3); só a seleção explícita de um cenário reproduz comandos registrados;
  - **Registro obrigatório** (não opcional): toda mudança aplicada vira uma linha
    `(seq, t efetivo, passo, id, kind, valor)`, na ordem e no instante que o **motor** aplicou,
    não os do clique. É esse registro que `simulate()` reproduz sem Canvas, inclusive o pulso do
    botão. Sem ele o resultado ao vivo não seria um registro científico. **Onde persistir:** num cenário do
    `.evlm` (decisão §7.2).
- **Distinção visual:** a conexão de sinal de comando segue o padrão de cor/espessura de
  UI-CONVENTIONS.md; o valor comandado é mostrado separado do valor do Inspector.

### 3.4 EEVL Spice (etapa futura, W6)

- **Sink:** probe/adaptador de V e I existente (`meter-signals.js`, medidores com nome).
  Mostra resultados de OP e, no transiente, o último ponto ou o ponto sob o cursor/tempo
  selecionado. **Não** é ao vivo na primeira versão, pois o transiente do Spice roda em lote.
- **Source:** adaptador elétrico explícito, sem criar portas de controle de parâmetro em
  componentes alheios. Candidato: o widget **é** uma fonte de tensão DC de comando
  (`V<id> out 0 DC <valor>`), que aparece na netlist como qualquer fonte, com o valor do
  Inspector. Mudar o widget entre execuções muda o `DC` e dispara nova análise (OP, varredura
  ou transiente). Botão/chave viram degrau/nível, também como fonte independente.
- **Sem comando ao vivo no Spice** na primeira fase. Avaliar depois, só se o solver de transiente
  ganhar execução incremental (hoje não há); fica como item de pesquisa, não de compromisso.
- Round-trip: o cartão da netlist é a fonte de verdade, com um comentário `* @kind <id> widget …`
  como os medidores; sem o comentário o cartão continua sendo uma fonte comum (sem inferência).

### 3.5 Interação, acessibilidade e toque

- Alvo de toque ≥ 44 px, foco visível, operação por teclado (setas, Home/End, Enter/Espaço),
  `aria-live` educado para displays, nomes traduzidos (pt-BR, en, es).
- Conflito de gestos no Canvas: o botão **Editar/Interagir** da infraestrutura geral do Canvas
  alterna os modos (§7.1). Em Editar, arrastar move o widget; em Interagir, arrastar age sobre o
  controle. O modo é do Canvas e independe do motor.
- Cores e tema: apenas tokens de tema; legível em claro/escuro e em monocromia.

### 3.6 Exportação e incorporação

- Widgets são vetoriais em SVG/PDF; o valor exportado é o inicial ou o do instante pedido.
- Preservar a incorporação em EEVL Lecture: o widget é independente do shell da página e só
  depende do contrato e do adaptador (ARCHITECTURE.md, "Composição e incorporação").
- Presenter Mode: widgets continuam utilizáveis durante a apresentação; verificar conflito
  com Pointer/Pen.

## 4. Fases e PRs sugeridos (cada um pequeno e revisável)

| PR | Conteúdo | Dependências |
|---|---|---|
| **W0** | Contrato, registro, símbolos e interação (mouse, toque, teclado), botão Editar/Interagir e fila de comandos discretos (pura) do primeiro conjunto do ROADMAP: comandos `slider`, `numeric`, `switch`, `button` e visualização `display`, `led`, `scope`. Página de ensaio no Canvas com **dados de teste, sem motor**; validação de limites e rejeição de conexão incompatível. | nenhuma |
| **W1** | Visualização no FastSim: `display`, `led` e `scope` leem sinais pelo buffer ao vivo e pela aquisição do `probe` existente, sem alterar o passo do solver; atualização por rAF; Inspector, i18n, exportação SVG. | W0 |
| **W2** | Canal de entrada no Worker do FastSim (`input`), bloco de entrada, valor inicial, registro `(t, id, valor)` com o instante efetivo; testes de determinismo. | W1 |
| **W3** | Comandos no FastSim: `slider`, `numeric`, `switch`, `button` (estado mantido × eventos pressionar/soltar), ligação a porta de **Controle externo**; persistência no `.evlm`; repetição da sequência por `simulate()` sem Canvas; comportamento ao pausar, reiniciar e abrir modelo anterior. | W2 |
| **W4** | **Ensaio de aceitação** do ROADMAP automatizado (seção 5), com os casos de chave, LED, toque, teclado, limites e conexão incompatível. | W3 |
| **W5** | Expansão após validar o primeiro conjunto: `knob`, `selector`, `xy`, `gauge`, `bar`, `xyscope`; ajuda de componente, exemplos, tour. | W4 |
| **W5a** | **Osciloscópio interativo completo** (seção 4.1): janelas de visualização, aquisição e salvamento separadas; buffer circular de amostras brutas; trigger; captura estável; congelar, cursores, CSV; configuração no modelo. Antes de levar a funcionalidade ao Spice; não bloqueia W0 a W4. | W4 |
| **W6** | EEVL Spice (**futuro**, depois do FastSim e da W5a): sinks por probe e source como fonte elétrica explícita; round-trip de texto. | W4, W5a |
| **W7** | Presenter Mode, EEVL Lecture e AI Connection (se houver ferramenta relevante e não redundante). | W5 |

W1 e a primeira parte de W2 podem andar em paralelo depois de W0. O FastSim é o primeiro
consumidor, como no ROADMAP; o Spice só entra em W6.

### 4.1 W5a: osciloscópio interativo completo (complemento de 29/12/2026)

Objetivo confirmado por Lucas: **simulação ao vivo interativa**, não necessariamente sincronizada com o relógio real (não confundir
relógio real com tempo simulado), e uso de **buffer circular** para as amostras. Esta seção só planeja; nada disto entra nas PRs de W0 a W4.

- **Três coisas separadas:** a janela de visualização (`time/div` ou duração), a janela de aquisição e armazenamento (duração configurável)
  e o passo de salvamento, independente do passo do solver. A decimação gráfica nunca substitui a amostra guardada.
- **Buffer circular** limitado por tempo, número de amostras e memória, com os instantes efetivos do motor e todos os canais; serve à execução
  contínua indefinida. Cheio, substitui as amostras mais antigas e mantém a ordem cronológica na leitura e na exportação. Não guarda só traços decimados para a tela.
- **Trigger:** fonte (canal ou entrada externa opcional), nível, borda de subida ou descida, posição / % de pré-trigger e holdoff; modos
  Free Run, Auto, Normal e Single. O cruzamento é detectado antes da decimação gráfica e, de preferência, antes da decimação de salvamento, com os instantes efetivos
  do motor. Single congela o **instrumento**, não a simulação.
- **Captura estável:** o buffer circular fornece o pré-trigger e o pós-trigger se completa; a captura fica separada da aquisição, que continua.
  Vários canais e sua base temporal, inclusive sinais discretos, sem exigir mudança na integração.
- **Análise e saída:** congelar, zoom e cursores, salvar captura ou resultado, exportar CSV das amostras armazenadas. A configuração do instrumento
  é persistida no modelo; a **captura salva** é distinta do **cenário de comandos reproduzível** (§7).
- **Memória:** capacidade padrão e limites concretos ficam para a implementação; a política de memória aparece no Inspector.
- **Testes:** wrap-around, capacidade e memória limitada, ordem depois do wrap, trigger perto do wrap e entre fatias, PWM, pré e pós-trigger,
  vários canais, pausa e Single, execução prolongada, e igualdade numérica dos resultados com e sem aquisição.
- **Base já existente:** o `scope` da W1 usa o buffer ao vivo e a decimação min/max (`live-buffer.js`, `trace.js`); a W5a o substitui, para o instrumento completo,
  por aquisição própria, sem alterar o passo do solver.

## 5. Testes e validação

- **Ensaio de aceitação (ROADMAP.md, PR #968):** controle deslizante → ganho 2 → mostrador e
  escopo; mudar a entrada de 1 para 3 e conferir a saída de 2 para 6 **no instante registrado**;
  reabrir o arquivo e reproduzir a sequência por `simulate()`; comparar os sinais **com e sem**
  visualização (devem ser idênticos); testar também chave e LED, toque, teclado, limites
  inválidos e rejeição de conexão incompatível.
- **Botão momentâneo:** pressionar e soltar na mesma fatia (mensagens `input` consecutivas antes
  da próxima leitura) produz pulso de um passo, e o pulso observado ao vivo é idêntico ao
  reproduzido por `simulate()` a partir do registro; duas bordas no mesmo passo seguem a regra da
  fila (§3.3).
- **Compatibilidade do documento:** documento v6 sem widgets abre igual em FastSim e Spice
  depois de W0; um `.evlm` abre separadamente.
- **Contrato:** registro, validação de parâmetros, portas, símbolo dentro do `bbox`, pinos na
  grade de 10 px nas 8 orientações (padrão dos medidores).
- **Determinismo (W3/W4):** mesma sequência de comandos `(t, valor)` gera resultado idêntico
  bit a bit; comando entre passos nunca altera o passo corrente; sem comando o resultado é
  igual ao do `constant` equivalente.
- **Spice:** a netlist gerada pelo widget é exatamente a fonte `V` esperada; simular com e sem
  o widget dá o mesmo resultado para o mesmo valor; round-trip diagrama → texto → diagrama
  idempotente.
- **Interface:** teclado, toque, foco, `aria-live`, tema claro/escuro, 390×844 e desktop,
  com capturas no navegador (`scripts/check-*-browser.mjs`).
- **Desempenho:** custo de atualizar N sinks por quadro em modelos grandes (ex.: 50 displays),
  com mediana e p95, sem degradar o laço da simulação.
- `npm test` completo, e checagem do catálogo/documentação ao mudar contratos.

## 6. Riscos

- **Entrada em tempo de execução** altera o contrato do motor e pode afetar desempenho e
  reprodutibilidade; mitigado por valor aplicado só entre passos e registro em cenário.
- **Spice sem execução incremental:** a promessa de "widget interativo" no Spice fica
  restrita a re-análise ao mudar o valor. É preciso dizer isso na interface e na ajuda.
- **Gestos conflitantes** entre editar e usar o widget (seção 3.5).
- **Proliferação de widgets** contra a regra de paleta enxuta: manter poucos tipos com
  variantes no Inspector (por exemplo, `slider` com orientação e `knob` como estilo).
- **Pessoas lendo o resultado ao vivo como resultado científico:** o rótulo e a exportação
  devem distinguir execução interativa de execução reproduzível.

## 7. Decisões do Lucas (29/12/2026)

Todas as decisões abertas foram respondidas e valem como regra deste plano:

1. **Editar × Interagir:** um botão **Editar/Interagir** alterna os dois modos. Ele pertence à
   **infraestrutura geral do Canvas**, não a um motor. Em *Editar*, arrastar move o widget; em
   *Interagir*, arrastar opera o controle. O modo vale para os dois workspaces.
2. **Onde guardar os comandos registrados:** num **cenário do `.evlm`**, que vai junto com o modelo.
   A **reprodução é opcional e exige a seleção explícita de um cenário**; nada é reproduzido por padrão.
3. **Execução normal (não ao vivo):** os widgets de comando ficam **desabilitados**, com dica. A
   sequência registrada só é aplicada quando o cenário é escolhido explicitamente (item 2).
4. **Pausar e reiniciar:** pausar **congela** o valor; reiniciar **volta ao valor inicial**.
5. **Valores iniciais do Inspector:** são preservados **independentemente** dos valores comandados
   durante a execução. Comandar nunca reescreve o Inspector nem o documento; o valor comandado
   vive só no estado de execução (§3.2) e no registro.
6. **Ordem:** visualização antes dos comandos (W1 antes de W2/W3), como no plano.
7. **Leitura de "widgets":** confirmada (comando e visualização no próprio Canvas).

Modelo sem widgets abre como hoje; um documento antigo com widgets abre com os valores iniciais
do Inspector.

## 8. Fora de escopo

Supervisório em página separada, HMI com várias telas, comunicação com hardware (Modbus,
OPC UA etc.) e animações de processo. Podem voltar como outro plano, reutilizando este contrato.

## 9. Alinhamento com o ROADMAP (PR #968)

A PR #968 propõe a seção "Widgets do Canvas compartilhado" (P1, horizonte curto). Comparação:

| Tema | ROADMAP | Este plano |
|---|---|---|
| Escopo | Infraestrutura geral; adaptador por aplicativo; FastSim primeiro, Spice depois | Igual (W0 a W5 FastSim, W6 Spice) |
| Critério de reutilização | Exercitar controle e mostrador com dados de teste, sem motor | W0 com página de ensaio sem motor |
| Primeiro conjunto | Slider, numérico, chave, botão; display, LED, escopo | Igual (antes o escopo estava em aberto) |
| Ordem | Comandos, depois visualização, depois interação/reprodução, depois expansão | Visualização antes dos comandos (W1 antes de W2/W3), porque comando exige o canal de entrada que não existe; mesma lista de itens |
| Reprodução | Registrar com o instante efetivo, salvar no `.evlm`, repetir por `simulate()` | W2 e W3 |
| Aceitação | Slider → ganho 2 → mostrador e escopo, 1 para 3, 2 para 6, com e sem visualização | W4 e seção 5 |

**Divergência que importa:** só a ordem (visualização primeiro). Ela não muda nenhuma decisão
do Lucas, apenas o PR em que os comandos chegam (W3). Se preferir seguir a ordem do ROADMAP
literalmente, os comandos poderiam vir primeiro com um mostrador provisório de teste, ao custo
de testar o canal de entrada sem um leitor real; não recomendo.

## 10. Andamento

| Etapa | Estado |
|---|---|
| Decisões do §7 | Respondidas e incorporadas |
| W0 | Concluída: PR #970 mesclada |
| W1 | Concluída: PR #971 mesclada |
| W2 | Concluída: PR #972 mesclada |
| W3a | Concluída: PR #973 mesclada (comandos ao vivo) |
| W3b | Concluída: PR #976 mesclada (comandos num cenário do `.evlm`, reprodução só com o cenário escolhido) |
| W4 | Concluída: PR #978 mesclada (ensaio de aceitação no navegador e sem página; `simulate(arquivo, 'scenario', nome)` abre um cenário com os comandos gravados) |
| W5 | Concluída, em três partes; exemplos ao vivo (`buck-live`, `inverter-motor-live`, `pv-generator-live`): PR #990, mesclada; vetor espacial (`widgets-xy`) e passo do tour: PR #994, levada para a `main` pela PR #1000, mesclada. Parte 1, `gauge` e `bar`: PR #980, mesclada. Parte 2, `knob` e `selector`: PR #981, mesclada. Parte 3, `xy`: PR #982, mesclada. O `xyscope` vai junto com a W5a: precisa de pares de amostras do mesmo instante, que o buffer ao vivo atual não garante |
| W5a | Concluída; inclui o `xyscope`. Partes: (1) núcleo puro de aquisição, com buffer circular, trigger e captura: PR #984, mesclada; (2) aquisição a cada passo no Worker do FastSim: PR #985, mesclada; (3) instrumento no Canvas e configuração no modelo: PR #988, mesclada; (4) amostras em figura, com zoom e cursores, e em CSV, também depois de Parar: PR #989, mesclada; (5) `xyscope`, e widgets legíveis em qualquer posição: PR #993, mesclada |
| W6 | Concluída. Parte 1, visualizações (mostrador, LED, ponteiro e barra) como voltímetros aterrados, com a leitura do ponto de operação e do fim do transiente: PR #997, mesclada; parte 2, comandos (controle deslizante, botão giratório, entrada, chave e seletor) como fontes DC, que executam de novo a análise: PR #999, mesclada. Sem botão de pulso nem XY, porque a análise roda em lote. |
| W7 | Concluída: PR #1001, mesclada. Aula: widgets operáveis num slide, que roda como o professor salvou. Modo Apresentador: o espelho já levava os widgets, sem código novo; agora há teste. Conexão com IA: sem ferramenta nova, porque `evlm.simulate` com `parameters: {scenario: nome}` repete os comandos gravados. |
| Depois do plano | Exemplos com comandos rodam ao vivo só com ▶: PR #1005, em revisão. |
