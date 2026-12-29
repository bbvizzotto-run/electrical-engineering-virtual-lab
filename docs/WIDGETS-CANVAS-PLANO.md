# Plano — widgets no Canvas comum (FastSim e EEVL Spice)

**Estado: proposta, nada implementado.** Este documento só planeja. Ele detalha a etapa 6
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
- Sem compatibilidade com arquivos `.evlm` antigos (decisão do autor): o formato novo
  não carrega código de legado.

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
- Formato: subir `FORMAT_VERSION` do documento e **não** escrever migração (decisão do autor).

### 3.3 FastSim

- **Sink** (display, gauge, LED, barra, mini-scope): lê sinais do buffer ao vivo
  (`live-buffer.js`) e, no fim da execução, do resultado gravado. Atualização limitada a um
  `requestAnimationFrame`; reduz pontos como o scope ao vivo já faz. Funciona em execução
  normal, ao vivo e contínua.
- **Source** (botão, slider, chave, knob, numérico, seletor): precisa de **canal de entrada em
  execução**:
  - protocolo novo no Worker: `{type:'input', id, value, t?}`; o motor guarda o último valor
    por id e o bloco de entrada correspondente o lê **no início de cada passo** (determinístico:
    o valor só muda entre passos);
  - sem execução em andamento (ou fora do modo ao vivo/contínuo) o source devolve o **valor
    inicial** do Inspector, então o modelo simula igual a um `constant`;
  - em execução normal (não ao vivo) o widget fica desabilitado visualmente, com dica,
    porque não haveria como o usuário agir; o resultado é reproduzível;
  - **Reprodutibilidade:** os comandos do usuário podem ser registrados como uma tabela
    `(t, id, valor)` e ligados a um cenário (ver `scenario-panel.js`), para repetir a
    simulação e validar. Sem isso o resultado ao vivo não seria um registro científico.
- **Distinção visual:** a conexão de sinal de comando segue o padrão de cor/espessura de
  UI-CONVENTIONS.md; o valor comandado é mostrado separado do valor do Inspector.

### 3.4 EEVL Spice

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
- Conflito de gestos no Canvas: no modo de edição, arrastar move o widget; no modo de
  execução, arrastar **age sobre o controle**. Proposta: o estado de execução liga o "modo
  de uso", como o Presenter, e mostra isso na barra. Decisão aberta (ver §7).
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
| **W0** | Contrato, registro e símbolos de 2 sinks (`display`, `led`), testes puros; sem motor. | nenhuma |
| **W1** | Sinks no FastSim: leitura de resultado final + ao vivo, atualização por rAF, Inspector, i18n, exportação SVG. | W0 |
| **W2** | Sinks no Spice: OP/transiente por probe, nome compartilhado com medidores. | W0 |
| **W3** | Canal de entrada no Worker do FastSim (`input`), bloco de entrada, valor inicial, testes de determinismo. | W1 |
| **W4** | Sources no FastSim: `slider`, `switch`, `button`, `numeric`; registro opcional de comandos num cenário. | W3 |
| **W5** | Source no Spice como fonte independente explícita; round-trip de texto. | W0 |
| **W6** | Demais widgets (`knob`, `gauge`, `bar`, `selector`, `xy`), ajuda de componente, exemplos, tour. | W4/W2 |
| **W7** | Presenter Mode, EEVL Lecture e AI Connection (se houver ferramenta relevante e não redundante). | W6 |

W1 e W2 podem andar em paralelo; W0 é o único bloqueio inicial.

## 5. Testes e validação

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

## 7. Decisões abertas (para o Lucas)

1. A leitura de "widgets" (comando e visualização no Canvas) está correta?
2. Modo de uso × modo de edição: alternância explícita (como o Presenter) ou widgets sempre
   ativos durante a execução?
3. Os comandos do usuário em execução ao vivo devem ser **gravados num cenário** por padrão?
4. No Spice, aceitar a primeira versão **sem** comando ao vivo (só re-análise)?
5. Qual o conjunto mínimo de widgets da primeira entrega? Sugestão: `display`, `led`,
   `slider`, `switch`, `button`.
6. Mini-scope e XY como widgets de Canvas ou continuam só na janela de gráficos?

## 8. Fora de escopo

Supervisório em página separada, HMI com várias telas, comunicação com hardware (Modbus,
OPC UA etc.) e animações de processo. Podem voltar como outro plano, reutilizando este contrato.
