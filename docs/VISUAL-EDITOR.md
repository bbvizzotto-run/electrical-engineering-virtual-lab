# Editor visual genérico — arquitetura

Os transistores NPN e PNP têm o campo **Modelo do transistor**, usando o mesmo
seletor nativo do inspetor usado para escolher o tipo de fonte de tensão.
**Ebers–Moll** é o padrão; **Gummel–Poon** habilita os parâmetros `VAF`, `VAR`,
`IKF`, `IKR` e os campos transitórios de junção (`CJE`, `CJC`, `TF`, `TR`) para
ponto de operação, varredura DC e transiente. O inspetor mostra os campos do modelo selecionado e conserva
os valores inativos ao alternar, salvar e reabrir o circuito. A seleção também
é preservada quando todos os efeitos adicionais estão desabilitados.
Equações, domínio e limites estão em [GUMMEL-POON.md](GUMMEL-POON.md).

> **Estado em 10/12/2026: editor analógico experimental parcialmente implementado.** A página `experiments/circuit-editor/` já tem vista SVG, pacote analógico, sincronização com netlist editável, solver e análises de ponto de operação, varredura DC, AC e transiente para os modelos suportados. A página ainda não está no catálogo; a cobertura dos modelos e a validação continuam limitadas. Não promete compatibilidade SPICE integral. Referências: [API](API.md), [plano analógico](ANALOG-SPICE-PLAN.md), [diagramas](SCHEMATIC.md) e [validação](VALIDATION.md).

## 1. Objetivo

Um núcleo de edição visual compartilhado, usado primeiro pelo editor analógico experimental em `experiments/circuit-editor/`. O FastSim também já reutiliza partes do modelo e da vista; a convergência completa de Canvas e ferramentas e a expansão para eletrônica de potência, sistemas de potência e diagramas de blocos continuam em evolução.

- Visual e shell semelhantes ao EEVL Scripts: mesma identidade, arquivos/pastas, diagnósticos, figuras, idiomas e apresentador.
- Possibilidade de scripts sobre o diagrama, na linguagem do EEVL Scripts, executados em Worker. Nunca `eval` nem `Function`; vale a política de [execução segura](SCRIPT-STUDIO.md).
- Hospedagem estática, caminhos relativos, UTF-8, sem backend nem compilação em execução.
- Não promete DAE universal nem compatibilidade SPICE integral.

## 2. Camadas

Segue a regra de [ARCHITECTURE.md](../ARCHITECTURE.md): o genérico fica em infraestrutura compartilhada; o que depende de um domínio fica em seu pacote.

### 2.1 Núcleo de edição agnóstico

Sem conhecimento de elétrica. Responsabilidades:

- documento = grafo de componentes com portas tipadas e conexões;
- seleção, marquee, mover, rotacionar, espelhar, inserir, excluir;
- grade e snap, hit-testing, zoom/pan por `viewBox` SVG;
- pilha de comandos com undo/redo, menu de contexto;
- inspetor de parâmetros gerado a partir de esquema declarativo.

### 2.2 Pacotes de domínio

Cada domínio fornece biblioteca de símbolos, esquema de parâmetros (unidades e limites), regras de conexão, serializador/analisador texto↔grafo e adaptador de solver. O primeiro é o pacote analógico; os demais entram por contrato, sem alterar o núcleo.

A identidade e a apresentação dos componentes reutilizados entre EEVL Spice e FastSim
seguem [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md). O núcleo continua sem conhecer a
semântica elétrica ou de sinais; os adaptadores de domínio definem portas, validação e solver.

### 2.3 Motores

- **MNA** para domínios elétricos acausais, reutilizando `assets/js/circuits/*`.
- **Motor causal** futuro para blocos, sem impor MNA (item 8 do plano analógico): ordenação de dependências, laços algébricos locais, tarefas discretas.
- O editor só conhece o adaptador; trocar de motor não muda o documento.

### 2.4 Shell estilo EEVL Scripts

CodeMirror, arquivos/pastas, diagnósticos, figuras, execução em Worker com cancelamento, i18n pt-BR/en/es e modo apresentador. Reutilizar os componentes existentes; extrair o que for genérico somente com regressão do EEVL Scripts e do SISO.

## 3. Contratos propostos

Esboços em estilo JSDoc para discussão; não são código a entregar.

```js
/** @typedef {{id:string, kind:'electrical'|'signal-in'|'signal-out'|'mechanical'|string,
 *             domain:string, label?:string, side?:'l'|'r'|'t'|'b', offset?:{x:number,y:number}}} PortDescriptor */

/** @typedef {{id:string, type:string, params:Record<string,string|number>,
 *             pos:{x:number,y:number}, rot:0|90|180|270, mirror:boolean,
 *             comment?:string}} ComponentInstance */

/** @typedef {{id:string, name?:string, ends:Array<{component:string, port:string}>,
 *             route?:Array<{x:number,y:number}>}} Connection  // Connection = net */

/** @typedef {{version:number, domain:string, components:ComponentInstance[],
 *             connections:Connection[], meta?:object}} Document */

/** @typedef {{id:string,
 *   symbols:Record<string,{ports:PortDescriptor[], draw:string /* recurso de imagem/SVG sanitizado */}>,
 *   parameterSchema:Record<string,Record<string,{unit?:string,min?:number,max?:number,default?:any}>>,
 *   connectionRules:(a:PortDescriptor,b:PortDescriptor)=>{ok:boolean,reason?:string},
 *   serialize:(doc:Document)=>string,
 *   parse:(text:string, prev?:Document)=>{doc:Document, diagnostics:Diagnostic[]},
 *   solverAdapter?:{build:(doc:Document)=>object, run:(model:object, opts:object)=>Promise<object>}}} DomainPackage */

/** @typedef {{label:string, do:(doc:Document)=>Document, undo:(doc:Document)=>Document,
 *             mergeKey?:string}} Command */
```

Princípios: comandos são a única via de mutação; o documento é serializável e versionado; a geometria de roteamento é opcional (recalculável).

## 4. Sincronização netlist↔diagrama

- O **modelo de grafo é a fonte única**. Texto e desenho são duas vistas dele.
- **Texto → grafo:** análise incremental, com diagnósticos por linha. Texto inválido nunca destrói o diagrama: o último grafo válido permanece e os erros são exibidos; o desenho volta a refletir o texto quando este voltar a ser válido.
- **Grafo → texto:** geração canônica que preserva comentários e a ordem das linhas existentes; novos elementos entram ao final do bloco correspondente.
- **Posições** em comentários estruturados, por exemplo `* @pos R1 120 80 r90`. A netlist continua válida para qualquer SPICE e para validação externa com ngspice (executada fora do aplicativo, como referência).
- **Conflitos:** edição simultânea em texto e desenho é serializada por comandos; ao divergir, vale a última ação confirmada e a anterior fica no undo. Posições de componentes removidos no texto são descartadas; componentes sem `@pos` recebem layout automático.
- Separar netlist e layout, preservando conectividade nas edições (item 5 do plano analógico).
- **Estado (modelo pronto, sem UI):** `buildNetlist(doc,{layout:true})`, `analogDomain.parse` e `applyNetlistText` implementam esta política: comentários `@pos/@label/@ground/@display/@params/@junction/@wire`, diagnósticos por linha, texto inválido não altera o documento, diff-apply numa única entrada de undo, reconstrução de conectividade (fios curtos, rótulos de rede acima de 200 px, terras por pino). Contrato e decisões em [API.md](API.md). O painel editável do texto existe em `experiments/circuit-editor/` (ver [API.md](API.md#painel-de-netlist-editável-experimental-experimentscircuit-editor)): edição com aplicação após pausa, diagnósticos por linha, aviso quando o diagrama muda com texto não aplicado e `keepNodeNames` para `in`/`out`.

## 5. Reuso

| Fonte | Uso proposto |
|---|---|
| `assets/js/schematic/{geometry,layout,routing,connectivity,render}.js` | base de geometria, roteamento MST/A*, índice de redes e SVG; hoje só elétrico e de duas portas |
| `assets/vendor/spice-ts/schematic` (types, layout, symbols, symbol-styles) | somente por adaptador: assumem CircuitIR de SPICE com pinos por rede |
| símbolos tscircuit | como recursos de imagem; nunca markup inline não sanitizado |
| `assets/js/circuits/*` | solvers e Worker de [LINEAR-SPICE.md](LINEAR-SPICE.md) |

Auditoria do spice-ts `packages/ui` (commit 21159f75): nada novo a incorporar para o editor. Não há edição, roteamento, undo, menu de contexto nem sincronização com netlist. Renderizadores react/*, Canvas e d3 ficam de fora.

Pendências: auditoria do pipeline de roteamento do tscircuit e de símbolos adicionais (em andamento); benchmark gráfico conforme o protocolo do [plano analógico](ANALOG-SPICE-PLAN.md). Nenhuma substituição de código antes dessas evidências.

## 6. Domínios mistos

- Portas tipadas desde o início (`kind`, `domain`) permitem, no futuro, co-simulação de conversor e controle: sinais saem do circuito (sensores) e entram nele (comando PWM).
- Regras de compatibilidade: `electrical`↔`electrical` do mesmo domínio; `signal-out`→`signal-in` (um driver por entrada, fan-out permitido); conexões elétrica↔sinal só por componentes de## 7. Estado e entregas incrementais

O plano inicial previa a implementação do núcleo, do pacote analógico e da página de edição em etapas separadas. O estado atual já ultrapassou esse primeiro corte:

- **Implementado experimentalmente:** modelo de documento e pilha de comandos em `assets/js/editor/`, pacotes de domínio analógico e FastSim, vista SVG em `assets/js/editor/view/` e página `experiments/circuit-editor/index.html` (fora do catálogo).
- **Sincronização netlist↔diagrama:** modelo e painel de texto editável já estão integrados; texto inválido não substitui o circuito, e edições válidas são aplicadas como uma única operação desfazível.
- **Editor e análise:** seleção, inserção, movimento, giro/espelhamento, fios, junções, inspetor, menu de contexto, desfazer/refazer, desenhos e notas, abrir/salvar, exportação SVG e análises de ponto de operação, varredura DC, AC e transitório estão disponíveis nos limites documentados para o EEVL Spice.
- **Em evolução:** cobertura de modelos e análises, integração e validação dos fluxos completos, acessibilidade, ensaios em dispositivos e expansão para outros workspaces. A página experimental não equivale a um simulador SPICE completo nem está publicada no catálogo.

Os contratos e limites estão em [API.md](API.md), [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md) e nos documentos específicos dos motores. As verificações de navegador usam `scripts/check-circuit-editor-browser.mjs`.

## 8. Riscos e questões abertas

- **Terra:** nó `0` do SPICE versus símbolo `gnd`; múltiplos símbolos de terra devem mapear para o mesmo nó.
- **Nomes reservados:** prefixo `R__` e similares usados internamente não podem colidir com nomes de usuário.
- **Subcircuitos e hierarquia:** símbolos com portas arbitrárias, escopo de nomes, navegação entre níveis e `.SUBCKT` (etapa 6 do plano).
- **Desempenho:** roteamento A* em diagramas grandes; recalcular incrementalmente e fora da thread principal.
- **Acessibilidade:** operação completa por teclado, toque (alvos, gestos de pan/zoom), foco visível e alternativa textual do diagrama.
- **Contraste e temas:** símbolos e fios legíveis em todos os temas.
- **Persistência:** versão do formato e migrações antes de compartilhar arquivos.
- **Scripts sobre o diagrama:** contrato de API mínima e limites de recursos a definir.
- **Roteamento manual versus automático:** decidido no modelo atual do editor (formato v4): a geometria do fio é do usuário e autoritativa; não há reroteamento global. Mover componentes ajusta só os segmentos das extremidades (fio elástico ortogonal); `routeOrthogonal` serve apenas à pré-visualização/criação e `orthogonalizeTrace` converte traço livre em polilinha ortogonal. Ligar a qualquer ponto de um fio divide-o e cria junção (ponto visível com 3+ extremidades); cruzamento sem junção não conecta. *Interações implementadas na vista:* arrastar segmentos e vértices de fio, traço livre, conectar a um ponto do fio com divisão/junção e ocultar pinos conectados via `doc.connectedPorts()`. Não há reroteamento global; a geometria do usuário permanece autoritativa.

## Entrega integrada: modelo v3 e vista

Modelo: giro/espelho horizontal/espelho vertical pelo centro (`pivot`), rótulos de rede, `setDisplay`, regras de renomeação com códigos, direção de porta (`dir`), terminais mais longos em R/V/I/terra com migração v2→v3 (ver docs/API.md).
Vista: espelho vertical (botão, Shift+M, menu), fantasma de colocação que gira/espelha pelo centro (`placementAfter` + `positionForPivot`), ícone de giro com duas setas num círculo (`rotate-arrows`) e `flip-vertical`, rótulo de rede como caixa pentagonal estilo PSIM/KiCad (pino no meio do lado reto, nome dentro, texto sempre legível), inspetor com Nome (renomear), "Mostrar nome/valor" e mensagens traduzidas num único undo, diagnósticos de rótulos no painel da netlist, e roteamento ortogonal livre (como todo símbolo já tem um terminal de comprimento mínimo, a vista não força mais o fio a sair/entrar pelo eixo do pino; `routeOrthogonal({startDir, endDir})` continua disponível na biblioteca).

## Entrega integrada: ligação automática e toque

- **Pino sobre fio:** `stack.joinPortsToWires(ids)` divide o fio no pino quando um pino de `ids` cai no interior de um fio (a junção coincide com o pino e o liga, sem fio extra). Ignora pinos já ligados, pontas de fio e fios do próprio componente (sem curto-circuito). Quando dois pinos do mesmo componente, do mesmo domínio e classe de rede, caem no mesmo fio (R, L, C, fonte, amperímetro no EEVL Spice e no FastSim; ganho, função de transferência e demais blocos numa linha de sinal; medidor de torque num eixo; resistor térmico numa linha térmica), o trecho reto do fio entre eles, que ficaria embaixo do componente e o curto-circuitaria, é removido e os pedaços de fora terminam nos pinos: a corrente, o sinal ou o fluxo passa pelo componente. Pinos de classes diferentes (o eixo e a saída de sinal de um sensor de velocidade) não removem nada. O voltímetro (descritor `across: true`, sem corrente entre os pinos) mantém o fio. A inserção usa uma transação (um desfazer) e o fim de um arraste junta-se à mesma entrada do movimento; mover com as setas do teclado não liga pinos a fios.
- **Toque:** com uma peça armada, o fantasma acompanha o dedo 64 px acima dele (o dedo não cobre o símbolo), arrasta-se para posicionar e solta-se para colocar; o raio de captura dos pinos no toque é 20 px; com um componente selecionado aparece o bloco de ajuste fino (quatro setas, alvos de 44 px, uma casa da grade por toque, `view.nudge(dx, dy)`).

## Entrega integrada: borracha, texto, simulação e janelas

- **Um componente por vez no celular:** tocar numa peça da paleta arma a inserção só para uma colocação (`setTool('insert', {keep:false})`); no computador a inserção continua repetindo até Esc. No celular não há lixeira: a **borracha** (`setTool('erase')`, tecla E, mesmo ícone `eraser` do modo apresentação) apaga o componente ou o fio tocado, também ao arrastar por cima de vários; cada item é uma entrada de undo e a ferramenta continua ativa.
- **Texto (ferramenta T):** o toque abre um campo no próprio desenho (Enter conclui, Shift+Enter quebra a linha, Esc cancela; ao concluir o texto vira o componente `note`). Tocar num texto existente com a ferramenta, ou dar duplo clique no modo Selecionar, edita no lugar; texto vazio remove a nota. O tamanho (8–96, padrão 16) e a posição seguem os parâmetros do componente (menu *Editar parâmetros*). `note` é uma *anotação* (`descriptor.annotation`): sem pinos, sem modelo, fora da paleta e da netlist (`buildNetlist` a ignora e não gera diagnóstico), movida, girada, copiada e desfeita como qualquer componente. Na netlist com layout vira `* @note <id> <x> <y> r<rot> <tamanho> <texto>`, com o texto em um só token (percent-encoding, espaço como `_`, `_` literal como `%5F`; `encodeNoteText`/`decodeNoteText`). Editar o texto da netlist preserva as notas; apagar a linha `@note` apaga a nota; uma netlist sem comentários de layout mantém as notas do diagrama.
- **Simulação na barra superior:** `#sim-config` mostra o ícone da análise selecionada e abre *Configurar simulação*. Na janela, quatro botões com ícones escolhem ponto de operação, varredura DC, AC ou transitório; os campos de cada tipo conservam seus valores ao alternar. A janela tem apenas Fechar no rodapé. Executar (`#run-op`) e Parar (`#stop-sim`, durante a execução) ficam na barra; os campos válidos são guardados no circuito como cartões de análise.
- **Disposição = a do EEVL Scripts e do FastSim (entradas à esquerda, saídas à direita):** a coluna da esquerda reúne tudo o que a pessoa escreve ou escolhe, em três abas *Componentes | Pasta | Netlist*; o canvas fica no meio; a coluna da direita é *Workspace e figuras*: o **Workspace** em cima (tabela Nome | Valor | Tamanho | Classe com as variáveis do script inicial e os resultados da última simulação: `V(nó)`, `Vd(D)`/`Id(D)` do ponto de operação, uma coluna de valor por passo de `.step`; **transitória, AC e DC** listam cada sinal medido como uma variável (`t`/`x`/`f` e um vetor `N×1` por sinal; `N×k` com `.step`), com o nome do sinal como nas Figuras; `src: experiments/circuit-editor/workspace-view.js`) e as **Figuras** embaixo (painel de figuras do EEVL Scripts, `createFigurePanel`). Qualquer edição apaga os resultados (as variáveis do script ficam). As duas colunas laterais **recolhem para a borda** (botão `‹`/`›` no cabeçalho; `.left-collapsed`/`.right-collapsed`) para o canvas ocupar quase a tela toda; tamanhos e recolhimento ficam salvos (`eevl-circuit-editor-layout-v3`, `initDockShell`). No celular a barra de baixo mostra uma coluna por vez: *Esquema*, *Componentes* e *Netlist* (as duas abrem a coluna da esquerda na aba correspondente), *Simular* (Workspace sobre Figuras) e *Mensagens*.
- **Painel inferior Avisos / Saída (igual ao do FastSim):** sob o esquema, minimizado por padrão (só a barra de abas), é o módulo compartilhado `assets/js/ui/console-panel.js` (`mountConsolePanel`). Duas abas: **Avisos** (erros e avisos; contador na aba, sem abrir o painel sozinho) e **Saída** (histórico da execução). Ampliar/restaurar pelo botão da direita, arrastar a borda superior, Copiar e Limpar valem para a aba ativa. Os **Atalhos e gestos** e o **Controlador de conversor de potência** ficaram na aba Avisos, abaixo das mensagens (recolhidos numa linha enquanto há mensagens, abertos quando não há), e não ocupam mais espaço sob o esquema. As linhas de status do Workspace (`#op-result`) e da análise (`#an-status`) continuam mostrando o último resultado; o painel guarda o histórico. Mapa: **Avisos** = ponto de operação sem netlist, nó sem caminho CC, não convergência, erros de solução/análise (`ce-err`), avisos de análise (`ce-warn`: nada medido, eixos de `.step` diferentes), medidas `.meas` que falharam, erros e avisos de abrir/salvar arquivo (inclusive os da importação `.asc`), falha de script; **Saída** = convergência do ponto de operação, análise concluída, valores de `.meas`, saída dos scripts inicial e final, arquivo aberto/salvo. Gancho: `initSimulation({onMessage})`, `mountScriptsPanel({onLog})`.
- **Propriedades em janela:** o inspetor deixou o dock: é uma janela flutuante não modal (`dialog.ce-insp-win`) com barra de título arrastável (`R1 · Resistor`), botão fechar, campos em linhas (rótulo à esquerda, valor à direita) e Aplicar/Fechar no rodapé. Abre sobre a borda direita do esquema, lembra o lugar onde a pessoa a deixou, fecha com Esc e devolve o foco ao desenho; no celular vira uma folha sobre a barra de abas. A janela tem 540 px de largura (redimensionável pela borda inferior direita, mínimo 360 px) e a coluna de rótulos tem 236 px, para que nomes como "Resistência do enrolamento 1" fiquem em uma linha; a unidade é acrescentada automaticamente ao rótulo, então os textos não a repetem. Os checkboxes (mostrar sinal de polaridade, inverter polaridade) ocupam a largura toda. No transformador, `Lm` é sempre referida ao enrolamento 1 (ver a seção do transformador).
- **Escolhas aplicam na hora (Spice e FastSim):** no inspetor, ícones de símbolo/tipo, listas, caixas (inclusive "mostrar nome/valor/parâmetro"), posição dos rótulos, giro/espelho dos indutores acoplados e o − / + dos inteiros aplicam ao clicar (`applyChoices` em `assets/js/editor/view/inspector.js`), um passo de desfazer por clique, validando só o campo alterado e o que a regra `derive` do tipo preenche junto (por exemplo, o ícone de símbolo do voltímetro leva a saída junto, o layout *ângulo com pausa* do integrador troca os limites por `-pi`/`pi`). Campos digitados (números, expressões, nome, texto no símbolo, scripts) continuam esperando OK/Aplicar, e o que foi digitado e ainda não aplicado sobrevive à reconstrução do formulário. O foco volta ao mesmo controle (os ícones e os botões − / + têm `data-field`). Uma escolha recusada (`check` do tipo ou `EditorError`) volta ao valor guardado e mostra o motivo; o − / + recusado (por exemplo, mais uma entrada de um somador sem o sinal correspondente) deixa o valor no campo com o motivo, para completar e aplicar. Trocar para um layout com menos pinos remove na hora os fios dos pinos que somem (desfazer os traz de volta), como nas variantes do bloco de não linearidade. Ficam de fora, por ora, os campos do grupo de indutores acoplados (a forma/modo), o modelo da pasta (diodo/BJT/MOSFET: escolher o arquivo continua pedindo OK) e o botão Aplicar, que continua para o que foi digitado.
- **Colocação confirmada no celular:** ao tocar numa peça da paleta o fantasma aparece no alto e centralizado da vista (30% da altura), em destaque (moldura tracejada azul, brilho e traço mais grosso), e espera. Arrastar o dedo o reposiciona (64 px acima do dedo) sem colocar; a barra de colocação (`#placebar`) traz Girar, Espelhar, ✓ Colocar e ✕ Cancelar, e o bloco de setas move o fantasma uma célula. API da vista: `setTool('insert', {type, keep:false, confirm:true})`, `isConfirming()`, `confirmInsert()`, `cancelInsert()`; `rotate()`, `mirror()` e `nudge()` valem para o fantasma enquanto ele espera. No computador nada muda (clique coloca, inserção repete até Esc).
- **Fonte de tensão aterrada e medidores:** `vgnd` (fonte de tensão aterrada, 1 pino; figura `style` = `tee` padrão ou `circle`, a última escolhida vale para os próximos), `voltmeter` (um único voltímetro, com `symbolStyle` = círculo (em relação à terra, padrão), círculo diferencial, amplificador diferencial, nome ou sinais; portas `p`, `n`, `out`; ver [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#voltímetro-compartilhado-implementado)) e `ammeter` (um único amperímetro, com `symbolStyle` = círculo, seta e nome, ou sensor Hall; portas `p`, `n`, `out`; ver [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#amperímetro-compartilhado-implementado)). No netlist são cartões SPICE comuns: `V<n> N 0 DC 12`, `RVM.. a b 1t` (1 TΩ; `RVM.. N 0 1t` em relação à terra), `E<id>_o <sinal> 0 a b 1` para a saída de sinal ou o nome, `VAM.. p n DC 0` (corrente positiva entrando em `p`) e, com saída ou nome, `H<id>_o <sinal> 0 VAM.. 1` (1 V por A). Os medidores com nome (voltímetro `name`/`signs`, amperímetro `arrow` e `hall` com nome) agem como rótulos de rede automáticos: um rótulo com o mesmo nome (sem distinguir maiúsculas) liga outro componente ao nó do sinal, e ao gerar o diagrama a partir do texto os outros cartões nesse nó recebem rótulos com o nome; colisões (dois medidores, id de componente, rótulo de outro nome, terra, os próprios terminais) são erro `duplicate-signal` (ver [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#amperímetro-compartilhado-implementado)). O tipo vai no layout: `* @kind <id> vgnd|voltmeter|ammeter [style=..] [output=1] [name=..]` (os medidores são sempre escritos `voltmeter`/`ammeter`, sem os padrões: opção ausente = padrão); sem esse comentário, ou se o cartão não combina com o tipo (aviso `bad-layout`), o cartão volta a ser um componente comum. A leitura aparece ao lado do símbolo no ponto de operação e, em AC/transiente, as figuras trazem só os sinais dos medidores (tensões e correntes em figuras separadas); sem medidores, todas as tensões de nó. Funções puras em `assets/js/circuits/meter-signals.js`. Padrões novos: fonte de tensão 12 V, capacitor 10 µF (R 1 kΩ, L 1 mH).
- **Varredura DC (`.dc`):** quarto tipo na janela de simulação (ícone da curva). Cartão `.dc <fonte> <início> <fim> <passo>` guardado em `meta.analysis.dc` (aparece no texto do netlist e volta dele); a lista de fontes vem das fontes V/I do circuito (inclui a fonte de tensão aterrada). Motor: `assets/js/circuits/dc-sweep.js` (`solveDCSweep`, `dcSweepValues`), rodando no Worker como `kind: 'dc'`; cada ponto é o ponto de operação com a fonte reescrita como `DC <valor>`; pontos que não convergem são repetidos com gmin/source stepping e, se ainda falharem, ficam em branco no gráfico (aviso). Passo nulo ou de sinal errado e mais de 10001 pontos são recusados. A figura mostra as tensões dos nós (ou o que os medidores leem) contra o valor da fonte varrida.

## Arquivos: abrir, salvar e exportar

A barra de ferramentas tem três botões antes de "Exemplo":

- **Salvar netlist** baixa o texto da aba Netlist (com os comentários `* @…` de layout) como `.cir`; abrir o arquivo depois restaura o desenho.
- **Abrir netlist** lê um `.cir/.sp/.spice/.net/.txt` (até 512 KB) e o aplica como **uma única** alteração desfazível; com erro de sintaxe o circuito não muda e a linha do erro aparece na barra de estado. Netlists sem comentários de layout abrem com posicionamento automático.
- **Exportar figura** baixa o esquema como SVG autônomo (cores claras, fundo branco, sem grade, pinos nem seleção).

Nada é enviado a servidor: são downloads e seletor de arquivo do navegador.

## Portas dependentes de parâmetros (`ports` como função, `aliases`)

Alguns blocos têm um número variável de portas (soma com N entradas, mux, script com N entradas e M saídas). Em vez de um tipo por contagem, o descritor pode declarar
`ports` como **função pura dos parâmetros**: `ports: (params) => [{id, kind, domain, offset, …}]`. O descritor normalizado mantém `ports` = lista para os parâmetros
*padrão* (paleta, miniaturas, consumidores antigos), marca `dynamicPorts: true` e expõe `portsFor(params)`; `descriptorPorts(d, params)` e `componentPorts(registry, c)` dão as
portas de um componente (com cache por objeto `params`, que é imutável). Descritores com `ports` em array não mudam: nada no domínio analógico foi alterado.

- **Contrato.** A função recebe os parâmetros já validados e pode lançar `Error` para valores sem portas válidas (o texto de `signs`, por exemplo): vira `invalid-param`
  em `setParam` e em `validateState`/`fromJSON`. Ids de porta devem ser estáveis entre contagens (`u1..un`): uma porta que existe nas duas listas mantém os fios.
- **Núcleo.** `portsOf`, `computeNets`, `normalizeEndpoint` (`unknown-port` para a 4ª entrada de um `n = 3`), `checkConnection`, `endpointPosition`, `joinPortsToWires` e a
  validação do estado usam as portas do componente. A vista usa `doc.ports(id)` (a posição já vem da lista dinâmica) e o desenhista de símbolos recebe o componente, então o
  bloco cresce com as portas (`getSpec(type, params)` no domínio `fastsim`).
- **Barra (`tie: true`).** Todos os pinos do componente são um mesmo nó: `computeNets` os une em uma rede, como faz com rótulos de mesmo nome. Exige pinos do mesmo tipo e domínio. O componente não tem equação
  (`busbar` do FastSim).
- **Comando.** `setParam` de um parâmetro que muda as portas, num único passo de desfazer: os fios ligados às portas que **somem** são removidos (junções tidied, como em
  `convertComponentType`), os demais acompanham as portas que se moveram (rubber band). Desfazer devolve o estado exato anterior. O inspetor não precisa de código
  próprio: aplicar o campo (`n`, `signs`, `nin`, `nout`) chama `setParam` e a vista é redesenhada.
- **Aliases de pacote.** `pkg.aliases = {nomeAntigo: {type, params?}}` registra nomes de tipos que deixaram de existir como tal (ocultos: `hasType` é falso, não entram em
  `typeNames` nem na paleta; `registry.resolveAlias(nome)` os resolve). `fromJSON` (`migrateAliases`) troca o tipo pelo tipo base e sobrepõe `params` aos salvos; os ids de
  porta devem ser iguais, de modo que os fios não são reescritos. Parâmetros novos de um tipo existente devem usar `since: true` para que arquivos antigos recebam o padrão.
- Usado por `fastsim` (`sum`, `product`, `mux`, `demux`, `script`; `docs/FAST-SIM.md`, seção 4). Testes: `tests/editor-dynamic-ports.test.mjs`, `tests/fastsim-count-params.test.mjs`.

## Fontes controladas por sinal

Só dois tipos na paleta, com o mesmo desenho do FastSim (`assets/js/editor/controlled-source-symbols.js`, desenhado
pelo `meter-render.js` nos dois aplicativos): **fonte de tensão controlada** (`vcontrolled`, ganho em V/V ou, com
controle por corrente, V/A) e **fonte de corrente controlada** (`icontrolled`, ganho em A/V ou A/A). Losango com os
pinos `p` (+) e `n`, + e − dentro (tensão) ou seta aberta (corrente); a fonte de corrente empurra `ganho · sinal` de `p`
para `n` por dentro (convenção do `G` do SPICE).
O sinal de controle é sempre uma tensão de nó referida ao terra e entra de um de dois jeitos (`symbolStyle`):

- **com pino** (`pin`, padrão): pino de sinal `u` no topo (quadrado cheio); o controle é a tensão do nó ligado a ele.
- **sinal escrito** (`name`): sem pino; o parâmetro `signal` é escrito por fora, acima do losango: o nome de um medidor
  nomeado ou de um rótulo de rede (`vin`, `ia`) ou a medida de um componente com a medida ativada (`I(R1)`, `V(C1)`).
  Quando o ganho não é 1 ele vem antes do sinal, separado só por espaço (`2.5 i_L2`, `5·10³ I(R2)`; sem os prefixos k, m e M), e o rótulo de valor
  some; com pino, o valor mostra só o número do ganho. O Inspector sugere os sinais existentes (`controlSignalChoices`).

Netlist: tensão → `E<id> p n <nó> 0 ganho`, corrente → `G<id> p n <nó> 0 ganho`. **Controle por corrente detectado
automaticamente:** quando o nó de controle é a saída de um amperímetro (`currentMeterOf`), ou o sinal é `I(X)`, o
cartão sai como `H`/`F` direto sobre o `VAM` do amperímetro ou sobre a fonte sensora `VIP_X` do componente, sem passar por
corrente → tensão → corrente; o resultado numérico é o mesmo. O nome do cartão é o id quando a letra coincide e a letra
mais o id quando não (`E1` controlado por corrente vira `HE1`). O layout guarda `* @kind <id> vcontrolled|icontrolled
[style=name signal=<sinal>]`. Erros da netlist: `missing-control`, `unknown-signal`, `invalid-control` (por exemplo
`I(R1)` sem a medida de corrente de R1 ativada) e `duplicate-card`.

Ao ler texto: um `E`/`G` de quatro nós com o controle referido ao terra vira a fonte com pino `u`; com `* @kind` vale o
estilo gravado. Um `F`/`H` sobre um amperímetro nomeado ou sobre `VIP_X` vira a fonte com o sinal escrito (`ia`, `I(X)`);
sobre um amperímetro com saída ligada, a fonte com pino no nó da saída. Os demais (`E` com controle diferencial, `F`/`H`
sobre uma fonte comum) não têm símbolo e dão `unsupported-control`. `E out 0 inp inn ganho` sem `@kind` continua
sendo o amp-op ideal. As antigas VCVS/VCCS/CCVS/CCCS de quatro pinos foram removidas, sem compatibilidade.

**Formas de onda das fontes V e I.** O modo da fonte escolhe o desenho dentro do círculo (CC mantém o símbolo de sempre): senoide, **CA (varredura)** (só a senoide), quadrada, triangular, dente de serra, pulso, degrau, escada e PWL (o desenho do PWL acompanha os pontos reais); degrau e dente de serra que descem aparecem espelhados. A tensão ganha um `+` ao lado do terminal positivo e a corrente leva uma seta de duas casas da grade ao lado do círculo. O desenho interno fica sempre em pé, mesmo com o componente girado ou espelhado (como o A e o V dos medidores). A **fonte de tensão aterrada** tem os mesmos modos: em CC mantém o círculo pequeno (padrão) ou o T; nos outros, um círculo do tamanho da fonte comum, com o mesmo desenho. Quadrada, triangular e dente de serra têm parâmetros próprios (offset, amplitude, frequência, atraso; quadrada também ciclo de trabalho) e viram um cartão `PULSE`; **Degraus** tem nível inicial, pares (instante em que a transição começa, novo nível) e *tempo de transição* e vira um `PWL`. **Ruído aleatório** tem média, desvio padrão σ, passo da amostra `ts`, duração `dur` e semente `seed` (mesma semente, mesmo ruído; no máximo 2000 amostras): vira um `PWL` gaussiano com linhas de continuação `+`, e depois de `dur` a fonte segura o último valor. Não há cartão SPICE novo: o layout guarda `* @wave <id> steps trans=<t>` ou `* @wave <id> square duty=<d>|triangle|sawtooth`, ou `* @wave <id> noise vo=.. sigma=.. ts=.. dur=.. seed=..`, e o modo só volta se o cartão ainda tem exatamente aquela forma (editou o `PWL`/`PULSE` à mão, vira PWL/PULSE comum, sem erro). Funções puras em `analog.js` (`waveShape`, `stepsToPoints`, `periodicToPulse` e inversas). Arquivos salvos antes desses parâmetros abrem normalmente (`since` no esquema: o padrão preenche o que falta).

**O que aparece nos gráficos (medição).** Nos gráficos de tempo, AC e varredura DC entra só o que foi marcado; o ponto de operação continua mostrando todas as tensões. Nas propriedades de **R, C e L** há três caixas, todas desmarcadas: *Medir tensão* (gráfico `V(R1)`), *Medir corrente* (`I(R1)`) e *Mostrar polaridade*; diodo e fontes têm as duas primeiras. O 1º terminal é o positivo de `V(R1)` e por ele entra a corrente de `I(R1)`; o ponto de polaridade (pequeno círculo ao lado desse terminal) aparece ao passar o mouse, quando o componente está selecionado ou sempre, com *Mostrar polaridade*. Um **nó** é medido pelo seu rótulo de rede: botão direito num fio → *Nome e medição do nó…* cria o rótulo (N1, N2…) ou abre o que já existe; ali se muda o nome e se marca *Medir tensão* (`V(N1)`). Os medidores do circuito continuam entrando. Sem nada marcado, a simulação não roda e o editor explica como marcar. No netlist simulado a corrente é lida numa fonte de 0 V em série (`VIP_<id> a ip_<id> DC 0`), só na simulação: o texto do netlist não muda. Os flags ficam no layout (`* @probe <id> v i p`; não é um cartão SPICE) e arquivos antigos abrem com tudo desligado. `meters` e `buildNetlist(doc, {probes:true})` entregam a lista; `meter-signals.js` aceita `source` (ramo cuja corrente é lida).

**Rótulos ao redor do componente.** Nome, valor e os parâmetros marcados para exibição formam um bloco de linhas. Componente **vertical**: uma informação por linha, empilhadas ao lado (à direita, depois à esquerda). Componente **horizontal**: as informações dividem a linha enquanto ela não passar da largura do componente mais uma casa da grade de cada lado; a seguinte vai para uma nova linha, abaixo (depois acima, à direita, à esquerda). Os checkboxes de *mostrar nome* e *mostrar valor* ficam ao lado do campo Nome e do parâmetro principal (valor de R/C/L, nível CC das fontes, gm, ganho…); o campo **Posição dos rótulos** (`auto`, `right`, `left`, `top`, `bottom`) fixa o lado, e vira `* @display <id> pos=right` no layout. Arrastar o rótulo ainda não existe. Funções puras: `layoutLabelLines` e `chooseLabelPlacement` em `view/interaction.js`.

**Nomes dos indutores acoplados** (padrão de todo o editor): indutâncias próprias `L1`, `L2`…; indutância mútua `M` (= k·√(L1·L2)), mostrada junto das indutâncias próprias e de k na forma «indutâncias e acoplamento» (editar M recalcula k, e editar k, L1 ou L2 recalcula M); a magnetizante `Lm` fica na forma «dispersão e magnetização»; dispersão `Ld1`, `Ld2`…; magnetizante `Lm`. Os identificadores internos (`ll1`, `lm`…) não mudaram, só os rótulos do inspetor, do desenho e das mensagens.

**Transformador (K).** De **2 a 6 enrolamentos**, escolhidos no menu de tipos do inspetor: cada contagem é um tipo irmão (`transformer`, `transformer3` … `transformer6`; só o de 2 aparece na paleta) e a lista converte o componente mantendo id, posição, giro, os parâmetros em comum e os fios das portas que continuam existindo (a porta de mesmo índice; fios de portas que somem são removidos; uma única entrada de desfazer). Divisão primário/secundário: 2 e 3 enrolamentos têm 1 primário (esquerda); 4 e 5 têm 2; 6 tem 3; os demais ficam à direita. Portas: `p1 p2 s1 s2` com 2 enrolamentos e `w<j>a w<j>b` nos outros; as bolinhas marcam o primeiro terminal (`a`) de cada enrolamento. Duas formas de configurar (lista *Modo*): **Indutâncias e acoplamento** (`l1…lN` e um único `k` para todos os pares) e **Dispersão e magnetização**, como no PSIM: `r<j>` (resistência), `ll<j>` (dispersão) e `n<j>` (espiras, que só dão a relação de transformação) por enrolamento, mais `lm` referida ao enrolamento 1. O motor só vê indutores acoplados: `L_j = ll_j + lm·(n_j/n_1)²` e `M_ij = lm·n_i·n_j/n_1²` (um cartão `K` por par, `k_ij = M_ij/√(L_i·L_j)`), com `r_j` em série. As bolinhas de polaridade aparecem por padrão e o checkbox **Mostrar sinal de polaridade (pontos)** do inspetor as oculta (`dots=0` na linha `@xfmr`). Com 2 enrolamentos há o checkbox **Inverter polaridade** (o secundário é ligado ao contrário, a bolinha vai para o outro terminal; no netlist são os terminais do `L2_<id>` trocados). Netlist: `K<id> L1_<id> L2_<id> k` (pares seguintes `K<id>_13`, `K<id>_23` …), `L<j>_<id> a b l` e, se `r_j > 0`, `R<j>_<id>` em série com nó interno `<id>_i<j>`. O que os cartões não dizem vai numa linha de layout `* @xfmr <id> windings=N [mode=leakage r1=.. ll1=.. n1=.. .. lm=..] [invert=1] [dots=0]`: só é lida de volta enquanto os cartões ainda têm exatamente aquele formato (com 2 enrolamentos, uma edição à mão faz o transformador voltar ao modo acoplado com aviso; com mais, é recusada com `unsupported-coupling`, porque o símbolo não representaria o circuito). Sem a linha `@xfmr`, dois indutores usados só por um K viram o símbolo de 2 enrolamentos (casos não editáveis: `unsupported-coupling`). Funções puras: `transformerNetwork` em `analog.js`; `transformerLayout` e `transformerSymbolGeometry` (desenho e posição dos pinos, também usados pelo FastSim) em `assets/js/editor/transformer-symbol.js`; comando `convertComponentType`. **Campos ligados:** na forma *indutâncias próprias e acoplamento* o campo **M** (indutância magnetizante vista do enrolamento 1, `M = k·L1`, com `0 < M ≤ L1`) e o acoplamento `k` se atualizam um ao outro enquanto se digita (o descritor expõe `derive(params, alterado)`, chamado ao vivo pelo inspetor e por `setParam`, no mesmo passo de desfazer; `M > L1` é recusado). Ao trocar de forma, os campos da outra forma já vêm preenchidos pela equivalência (`M = k·L1`, `Ll_j = (1−k)·L_j`, `n_j = √(L_j/L_1)` e o caminho inverso `L_j = Ll_j + M·n_j²`; com mais de 2 enrolamentos a volta usa a média dos `k` dos pares). **Rótulos por lugar:** com a posição *automática* o rótulo do transformador não é um bloco único: a informação de cada enrolamento (L, R, Ll, n1) fica ao lado do seu enrolamento, `k`, `M` e as relações `n_j/n1` ficam em cima, na altura das barras, e o nome embaixo (`labelSlots` do renderizador; seguem rotação e espelhamento); escolher uma posição explícita volta ao bloco único. **Choke de modo comum:** o transformador de 2 enrolamentos tem o parâmetro *Símbolo do núcleo* (`core`): *duas barras* (padrão) ou **Z**. Girado 90° (tecla R) os enrolamentos ficam horizontais, com os pontos à direita, e o Z é desenhado com a rotação inversa da colocação, de modo que fica sempre em pé, como nos esquemas de filtro de EMI; o comentário de layout é `* @xfmr K1 windings=2 core=z`. **Indutores acoplados separados (`cinductor`):** um enrolamento vertical com a barra do núcleo colada nas espiras e o ponto de polaridade logo acima da barra; cada um é um componente independente (posição, giro e espelhamento próprios). O campo *Acoplado com* recebe o nome do outro e `k` o coeficiente; o par sai como dois cartões `L` e um `K<a>_<b> <a> <b> k`, mais `* @kind <id> cinductor` no layout (é isso que impede o editor de fundir os dois no símbolo de transformador). Se os dois declaram o par, vale uma vez só; cada indutor guarda um parceiro (três indutores com acoplamento mútuo entre todos não cabem). A linha tracejada entre as barras, com o `k`, é desenhada pela vista (descritor `link`) e uma caixa do inspetor (*Mostrar a linha de acoplamento*) a esconde. O campo *Acoplado com* aceita **vários nomes** (separados por espaço): o `k` do indutor vale para todos os seus parceiros, e cada par sai uma vez só. No menu de tipos há também **2, 3 e 4 indutores acoplados**: `splitIntoSeparate(id, n)` troca o transformador por *n* indutores acoplados lado a lado, com as indutâncias do transformador (forma por dispersão é convertida), o mesmo `k` entre todos os pares e os fios de cada enrolamento levados aos pinos do indutor correspondente (enrolamentos sem correspondente perdem o fio); um passo de desfazer. Os indutores criados assim nascem só com as linhas entre vizinhos (sem os arcos que cruzam); a caixa *Mostrar também os arcos para os demais indutores* (`showFar`) traz os arcos de volta, e *Mostrar a linha de acoplamento* (`showLink`) esconde todas as linhas daquele indutor. **Choke com espiras separadas:** a linha *Choke de modo comum (Z)* do mesmo menu troca o transformador por dois indutores acoplados deitados (girados 90°, o segundo espelhado), com o parâmetro *Desenho do acoplamento* (`linkStyle`) em **Z**: o Z fica em pé entre as barras de núcleo, o traço de cima sobre uma barra e o de baixo sobre a outra, e acompanha a espira que você mover. Uma espira do choke movida sozinha só desliza no sentido perpendicular ao seu eixo (continua paralela à outra); movidas juntas, ou com o desenho em linha, ficam livres. Os campos de exibição (`showDots`, `showLink`, `showFar`, `linkStyle`) vão no layout em `* @params`. **Menu único de tipos.** O inspetor do transformador e o de qualquer indutor de um grupo acoplado mostram o mesmo menu suspenso, com miniatura e nome em cada linha: *Transformador* (2 a 6 enrolamentos), *Indutores acoplados (separados)* (2, 3 e 4) e *Filtro EMI* (choke de modo comum, Z). Escolher uma linha converte tudo de uma vez, em um passo de desfazer, e o inspetor acompanha o resultado: de transformador para indutores é `splitIntoSeparate`; de indutores para transformador é `joinSeparate(id)` (o grupo ligado por *Acoplado com*, `linkedGroup`, vira um único componente do tipo `link.group.typeFor(n)`, na posição do primeiro indutor; os dois pinos do indutor *j* vão para as portas 2j−1 e 2j, os fios acompanham e as indutâncias, o `k` e a forma vêm junto; um choke volta com o núcleo Z). **Campos do grupo.** Com indutores acoplados o inspetor mostra os mesmos campos do transformador de mesmo número de enrolamentos, com as duas formas e a conversão automática ao vivo (*Modo*: indutâncias e acoplamento, ou dispersão e magnetização): `L_j` e o `k` único são o que fica guardado em cada indutor (a forma escolhida em `form`, que vai no layout em `* @params`); `M`, `Ll_j` e `n_j` são calculados a partir deles pelas mesmas fórmulas do transformador (`link.group.toVirtual` / `fromVirtual`), sem as resistências em série (indutores separados não têm `r_j`). Ao trocar de forma sem digitar nada, o `L` e o `k` guardados não mudam; só o que você digita é reconvertido. Abaixo dos campos há uma linha por indutor (*Indutor 1, 2…*) com **giro** (0°, 90°, 180°, 270°) e **espelhar**, aplicados no mesmo passo de desfazer.

**Chave controlada por tensão (S).** Símbolo de 4 pinos (`n+ n-` nos traços, `c+ c-` do controle à esquerda). Cartão `S<n> n+ n- c+ c- <n>_m` e `.model <n>_m SW(VT= VH= RON= ROFF=)` (padrão 0 V, 0, 1 Ω, 1 MΩ). A condutância vai de 1/ROFF a 1/RON por interpolação logarítmica suave, `s = (1+tanh((vc−VT)/w))/2`, com `w = VH` (mínimo 1 mV): o modelo não tem memória, então VH é lido como meia-largura da transição, não como histerese SPICE. É diferenciável, por isso entra nos três solvers não lineares (ponto de operação, transitório com Newton, AC pequeno-sinal; módulo `assets/js/circuits/switch-model.js`). Limitação: um nó flutuante só com chave aberta e diodo sem capacitância pode oscilar sem amortecimento no transitório; dê CJO ao diodo (o exemplo do conversor buck usa 50 pF).

**`.model` de fabricante e `.subckt`.** Parâmetros desconhecidos de `.model` (RS, VAF, XTI…) são ignorados com aviso `ignored-model-param` (não são reescritos), e `LEVEL` diferente de 1 gera `model-level-approximated`. `.subckt nome pinos… [PARAMS:] p=v… / .ends` e instâncias `X<n> nós… nome [p=v…]` são expandidos antes da leitura (nós internos e elementos recebem o sufixo/prefixo da instância); o diagrama mostra o circuito já achatado. O pré-processador é compartilhado com o motor (`assets/js/circuits/netlist-expand.js`) e aceita: parâmetros com valor padrão (os padrões enxergam as sobrescritas da instância), `.param` global ou dentro do subcircuito, expressões `{…}` ou `'…'` (sufixos SPICE, `+ - * / ^ **`, `pi`, `abs sqrt exp ln log log10 sin cos tan asin acos atan atan2 sinh cosh tanh min max pow floor ceil int sgn`; sem `eval`), definições aninhadas (visíveis só dentro da externa), `.global`, `.include "arq"` e `.lib "arq" seção` / `.lib seção … .endl`. Os arquivos de biblioteca vêm de um mapa `{nome: texto}` (`files`, procurado pelo nome-base; sem sistema de arquivos nem rede); sem o arquivo, o erro é explícito (`include-unavailable`/`include-not-found`/`lib-section-not-found`). Não suportado (sempre relatado): expressões B fora do subconjunto abaixo, `.if`, `.control`, expressões condicionais, parâmetro de subcircuito sem padrão. `runCircuitAnalysis({kind, netlist, files})` aplica a mesma expansão antes de qualquer análise.

**Funções `.func`.** O subconjunto de netlist aceita definições globais e locais, chamadas aninhadas e argumentos com tensões; nomes livres usam os parâmetros do local da chamada. Funções locais não são herdadas por subcircuitos globais independentes. Sondas diretas no corpo, recursão, operadores incompatíveis de fontes B e funções não suportadas são recusados. Em `LAPLACE`, chamadas na função de transferência `H(s)` são expandidas antes da análise racional; a entrada da fonte continua limitada a `V(a[,b])`. O diagrama recebe a expressão expandida; os limites e testes estão em [API.md](API.md).

**Tabelas comportamentais.** `TABLE` aceita ordenadas variáveis com abscissas constantes e crescentes. Um aviso informa a aproximação em DC/transiente e a ausência de contribuição AC das ordenadas, conforme [NONLINEAR-DC.md](NONLINEAR-DC.md).

**Fontes E/G LTspice.** Fontes G aceitam `Rpar` e `Cpar` positivos, que são desenhados como elementos paralelos. A importação aceita `VALUE {expressão}` sem `=` e a normaliza para `VALUE={...}`; `IF` segue a regra de verdade do LTspice nessa forma. Expressões e operadores ainda não suportados são recusados. Elas também aceitam sondas `I(Vnome)` e `I(Rnome)` nas condições e com os avisos descritos para fontes B. Para `C*DDT(V(a,b))` com `C` constante e positivo, o editor importa um capacitor equivalente quando os terminais coincidem ou uma realização com buffer e fonte controlada quando diferem. Nesta segunda forma, o transiente com UIC ainda é recusado. O nome e a corrente originais da fonte não são preservados; coeficientes variáveis e outros usos de `DDT` continuam recusados.

**Limites suaves.** `UPLIM(x,y,z)` e `DNLIM(x,y,z)` aceitam largura positiva com transição exponencial e largura zero constante como limite duro. Largura negativa e largura zero dependente de tensão são recusadas; AC no ponto não diferenciável pode ser recusada. Equações, derivadas e limites: [NONLINEAR-DC.md](NONLINEAR-DC.md).

**Fontes comportamentais B.** Cartões LTspice `B... n+ n- V=expressão` e `I=expressão` são convertidos em fontes E/G, no topo ou em subcircuitos. Aceitam o subconjunto de expressões comportamentais já suportado (parâmetros e tensões); nomes gerados recebem `E_eevl_`/`G_eevl_`, com colisões recusadas. Em fontes de corrente, `Rpar=valor` e `Cpar=valor` acrescentam um resistor e um capacitor em paralelo entre os mesmos terminais, com valores finitos e positivos em ohms e farads, respectivamente; aceitam expressões de parâmetros no escopo da instância e podem aparecer em qualquer ordem. A corrente total da fonte B original não é apresentada como uma única corrente: suas contribuições ficam na fonte G e nos elementos paralelos. O editor importa a fonte G como um bloco de corrente `i=f(v)`, com terminais de saída e referência independentes; a corrente positiva entra no terminal `out` e sai por `ref`. O resistor e o capacitor paralelos são componentes separados. O exportador para LTspice converte `G VALUE` em fonte B de corrente, com diagnósticos para colisões e referências ao nome anterior: veja [SPICE-DIALECTS.md](SPICE-DIALECTS.md). Em fontes B, `IF(x,a,b)` usa o ramo `a` quando `x >= 0,5`, inclusive em funções `.func`; fontes E/G mantêm a regra `x != 0`. No limiar, AC pode ser recusada como não diferenciável. Os operadores `^`, `&`, `|`, `!` são recusados porque têm semântica diferente no LTspice; `**` permanece disponível para potência e `!=` para comparação. Fontes B aceitam `I(Vnome)` apenas para fontes independentes de tensão no mesmo escopo, inclusive em subcircuitos; a corrente é positiva do terminal positivo ao negativo. Cada fonte referenciada gera uma sonda H de 1 Ω e um nó auxiliar, com limite de 128 fontes distintas. A API retorna nós e ramos auxiliares; as listas padrão do editor ocultam os nós. A referência `I(Rnome)` aceita resistor linear simples de valor positivo finito: DC e transiente usam corrente instantânea, uma aproximação do comportamento quase estático do LTspice; em AC a corrente fica no valor de operação e só sua derivada é anulada. Uma fonte de 0 V em série preserva a varredura do resistor. O diagnóstico `behavioral-b-resistor-approximation` informa a limitação; resistores com modelo ou atributos adicionais e correntes de outros tipos de dispositivo são recusados. `EEVL_IR` marca essa semântica internamente e não é SPICE portátil. `TIME`, outros atributos e funções não implementadas são recusados. Referências ao nome original da fonte B não são traduzidas. Testes em `tests/netlist-expand.test.mjs` e `tests/editor-b-current-source.test.mjs`.

**Coluna de pastas (aba Pasta, à esquerda).** Ao lado de Componentes há a aba Pasta, com o mesmo fluxo do EEVL Scripts (File System Access, só Chromium): Abrir pasta, handle guardado no IndexedDB e "Reabrir <nome>" após recarregar (o `requestPermission` precisa de um clique), atualização ao voltar o foco e botão Atualizar. Todos os arquivos de netlist/biblioteca da pasta (`.cir .sp .spice .net .ckt .txt` e `.lib .inc .mod .sub .subckt .lb`, até 6 níveis, 400 arquivos, 256 KB cada e 8 MB no total) são lidos para um mapa `{caminho: texto}` que vira o `files` de `.include`/`.lib`, tanto ao digitar na netlist quanto ao abrir um arquivo. Clique num circuito abre no editor (um passo de desfazer); clique numa biblioteca lista os subcircuitos que ela define (os aninhados não, pois só existem dentro do pai); clique num subcircuito insere `.include "<arquivo>"` (uma vez) e `X<n> X<n>_<pino>… <nome>` antes do `.end`, tudo num único passo de desfazer, e o diagrama passa a mostrar o subcircuito achatado com os pinos nomeados `X<n>_<pino>` para ligar. Nomes-base repetidos em pastas diferentes são avisados (vale o primeiro). Sem pasta aberta, um `.include` é erro explícito, nunca ignorado. Com a pasta aberta, **Salvar na pasta** grava a netlist (com os comentários de layout, igual ao Salvar da barra) sobre o arquivo aberto a partir da pasta ou, se não houver, pede um nome (pode citar subpasta, ex.: `filtros/emi.cir`; sem extensão vira `.cir`); **Salvar na pasta como…** sempre pede o nome. Um nome que já existe pede confirmação para substituir e nomes inválidos são recusados. Nada sai do navegador.

**`.step`, `.meas`, `.ic` e `.nodeset`.** Cartões de execução (`assets/js/circuits/netlist-directives.js` e `measure.js`), digitados na netlist, guardados como escritos em `meta.analysis.directives` (voltam na netlist, na ordem, e fazem ida e volta) e entregues a toda análise. `runCircuitAnalysis` os trata antes dos solvers: `.step [lin|dec|oct] [param] <nome> <ini> <fim> <passo|pontos>` ou `.step <nome> list v1 v2…` varre um `.param` (reexpandindo a netlist a cada valor, e `.param` dependentes acompanham) ou o valor de um elemento R/C/L/V/I (`.step R2 1k 3k 1k`; em V/I vale o DC; fonte só de forma de onda é erro). O diagrama do editor guarda números, então lá se varre o elemento; `.step param` exige `.param` na netlist e dá erro claro se não houver. Um só `.step`, até 200 valores. A resposta traz `steps` (`runs: [{value, result, measures}]`), e o editor desenha uma curva por valor (`<sinal> [<nome>=<valor>]`), mostra uma coluna por valor no ponto de operação e uma tabela de medidas lado a lado. `.meas <tran|dc|ac> <nome> <MAX|MIN|PP|AVG|RMS|INTEG> <sinal> [FROM=][TO=]`, `FIND <sinal> AT=<x>`, `WHEN <sinal>=<valor> [RISE|FALL|CROSS=n]` e `TRIG … TARG …` (atraso); sinais `v(n)`, `v(a,b)`, `i(fonte)` em tran/dc e `vdb(n)`, `vm(n)`, `vp(n)` em ac; AVG/RMS/INTEG exatos para sinais lineares por partes; sem aritmética entre sinais. Uma medida que falha mostra o motivo, sem inventar valor. `.ic v(nó)=V` segura o nó em V no ponto de operação de t = 0 do transitório (uma fonte ideal só nesse ponto; com `UIC` ou `IC=` de capacitor no mesmo nó há conflito, dito com clareza: use um ou outro). `.nodeset v(nó)=V` só dá o palpite inicial do Newton do ponto de operação e da varredura DC (nunca é restrição; nó desconhecido é ignorado). Código: `experiments/circuit-editor/folder-panel.js` (DOM) e `folder-core.js` (puro, testado em `tests/circuit-editor-folder.test.mjs`).

**Mostrar na tela.** Cada parâmetro tem uma caixa ao lado do campo (como a coluna *Display* do PSIM): marcada, o rótulo do símbolo mostra `parâmetro=valor`. Fica em `display.params` no documento e em `* @display <id> show=<param>,<param>` no texto. As caixas *Mostrar nome/valor* continuam valendo para as fontes; o nome do modo (SIN, PULSE...) não é mais impresso, pois o símbolo já mostra a forma de onda.

## Blocos Math functions e Logic (EEVL Spice)

Implementado (ver [SHARED-COMPONENTS.md §3.2, §3.3 e §8](SHARED-COMPONENTS.md#8-direção-de-implementação)). Duas categorias novas na paleta, com cabeçalho próprio (`cat.math`, `cat.logic`), depois dos componentes elétricos:

- **Math functions:** `math_gain` (K), `math_sum` (N entradas e um sinal `+`/`-` por entrada, `signs`), `math_product`, `math_divide` (entradas fixas N e D; política de zero `error` ou `clamp` com `eps`), `math_min`, `math_max` (N de 2 a 16 no Inspector), `math_function` (`fn` entre as funções de `MATH_FUNCTIONS`; a aridade da função dá o número de entradas), `math_limiter` (`lo < hi`) e `math_table` (pares `x y`, 2 a 64, x estritamente crescente, interpolação linear com saturação nas pontas).
- **Logic:** `logic_comparator` (símbolo de amp-op com `+` e `-`; `high`, `low`, `threshold`), `logic_and`, `logic_nand`, `logic_or`, `logic_nor`, `logic_xor`, `logic_xnor` (N de 2 a 16) e `logic_not`. Níveis `high`/`low` e limiar `vth` opcional (vazio = ponto médio). Suavização `vs` (V, ≥ 0, padrão 0 = degrau ideal, cartão idêntico ao de antes e `vs` omitido em `@block`): com `vs > 0` cada entrada passa por ½(1 + tanh((v − vth)/vs)) e a saída é low + (high − low)·g, com g = produto (AND), 1 − Π(1 − x) (OR), 1 − x (NOT), paridade (XOR) e as inversas; no Comparator, v = v(p) − v(n). A derivada no limiar é (high − low)/(2·vs), então o AC passa a ser definido; o Inspector mostra a dica `inspector.logicVsHint` e recusa valores fora de 0 ou [1e-12, 1e9] V (`block.err.vs`). Contrato completo em [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#suavização-vs).
- **Dinâmicos (Math functions):** `math_integrator` (H(s) = 1/s; parâmetro `y0`, saída inicial em V no instante t = 0 do transitório, padrão 0, de −1e9 a 1e9, sufixos SPICE aceitos, erro `block.err.y0` se não for número), `math_derivative` (derivador **filtrado** H(s) = s/(1+s/ωf), ωf = 2π·`ff`, `ff` em Hz no Inspector, padrão 100 kHz, de 1e-6 a 1e12; nunca H = s pura) `math_delay` (Delay, ver abaixo) e `math_transfer_function` (SISO, `num` e `den` como coeficientes em potências decrescentes de s, separados por espaço ou vírgula, sufixos SPICE aceitos; própria, ordem até 8). O Transfer Function tem também o **nome** interno `name` (padrão `G`): o símbolo mostra `<name>(s)` em itálico, com a fonte reduzida para caber no corpo de 60 px. O usuário digita só o nome (`G_1`, `H`, `F`); um `(s)` final é removido; o nome começa com letra e tem letras, dígitos ou `_`, até 12 caracteres. Nome vazio ou inválido recusa o Apply (`block.err.name`). É só apresentação: não muda H(s), o cartão, a netlist de cálculo nem a simulação. No `* @block` aparece `name=…` só quando difere de `G`, e a ida e volta é idempotente. Cada um é um cartão `E<nome> <saída> 0 LAPLACE {v(<entrada>)} = {H(s)}`, simulado em ponto de operação, varredura DC, AC (H(jω) exata) e transitório pela fonte dinâmica descrita em [LINEAR-SPICE.md](LINEAR-SPICE.md#fonte-dinâmica-laplace). O integrador (e toda H com polo na origem) em malha aberta não tem ponto de operação: o `.op` dá o erro `LAPLACE_DC_SINGULAR`, e o transitório precisa de `UIC` (estados nulos) ou `.ic` nos nós de estado. Com `y0` ≠ 0 o Integrator escreve, depois dos cartões, `.ic V(__eevl_lap_<nome>_x1)=<y0>` (na realização de 1/s a saída é o próprio estado, x1 = y0; dedução em [LINEAR-SPICE.md](LINEAR-SPICE.md#fonte-dinâmica-laplace)): o transitório parte de y(0) = y0 com ou sem `UIC` (sem UIC o `.ic` fixa o estado no ponto de operação de t = 0; com UIC vira o `IC=` do capacitor de estado), e o `.op` continua `LAPLACE_DC_SINGULAR`. No `* @block` aparece `y0=…` só quando ≠ 0, então documentos antigos e blocos com y0 = 0 geram a mesma netlist byte a byte. Na importação, uma entrada `.ic V(__eevl_lap_<nome>_x1)=<v>` com v ≠ 0 (escrita pelo bloco ou à mão, com ou sem `@block`) **é o y0 do bloco**: sai das diretivas e o bloco a regenera (as demais entradas da mesma linha `.ic` continuam diretiva); se o `@block` declara outro y0, o texto vence com aviso `block-mismatch`; `@block` com y0 sem a linha `.ic` dá `block-mismatch` e y0 = 0 (o texto simula sem condição inicial); `.ic …=0` não é adotado e continua diretiva (também segura o ponto de operação de t = 0 do integrador em malha aberta). A primeira importação pode mudar o texto de um documento (move o `.ic` para dentro do bloco); a partir da segunda a ida e volta é idempotente. Os nós internos `__eevl_lap_<nome>_x<i>` e `_y` ficam no resultado do motor (`runCircuitAnalysis`, API, `.meas`, `.ic`), mas **não aparecem** nas listas do editor (tabela do ponto de operação e sinais padrão das figuras de AC, transitório e varreduras): o filtro de apresentação é `assets/js/circuits/internal-nodes.js` (`isInternalNode`, `visibleNodes`), sem opção para exibi-los. Ida e volta: o cartão mais `* @block <id> <tipo> …` volta como aquele bloco quando H(s) e a entrada (simples, referida ao terra) coincidem com os parâmetros. Um cartão `E<n> <saída> 0 LAPLACE {v(a)} = {H(s)}` sem `@block` (ou cujo `@block` não coincide, com o aviso `block-mismatch`) é importado a partir do próprio H(s) (`inferLaplaceBlock`): Integrator se o texto de H for exatamente `1/s`; Derivative se for exatamente o texto que o bloco escreve, `s/(1+s/<2π·ff>)` (ff com o menor número de algarismos que reescreve o mesmo texto, dentro de 1e-6 a 1e12 Hz); senão Transfer Function com `num`/`den` = polinômios de H(s) como escritos (`parseLaplaceRational`: D não normalizado, fator comum exato s^k cancelado; `1/(1+s/1k)` → `num=1`, `den=0.001 1`), ou o modelo normalizado (D mônico) quando algum coeficiente não sobrevive à leitura de números SPICE. A netlist regenerada reescreve H(s) como `(N)/(D)` com o `@block`; o modelo racional é o mesmo bit a bit (mesma realização, mesma simulação) e a segunda ida e volta é idempotente. Não é importado, com o erro `unsupported-laplace` e o motivo (nunca descartado nem convertido em fonte genérica): entrada diferencial `V(a,b)` com b ≠ 0 e saída não referida ao terra. H(s) inválida (imprópria, ordem > 8, funções, `V()`, `TEMP`) continua sendo erro de leitura do cartão (`laplace-improper`, `laplace-order`, `laplace-transform`).

**Netlist.** Cada bloco é um único cartão `E<nome> <saída> 0 VALUE={<expressão em v(nó)>}`, compilado por `compileBlock` (`assets/js/circuits/block-expressions.js`): a saída é uma tensão referida ao terra e as entradas só são lidas pela expressão (sem carga). O mesmo cartão roda no ponto de operação, na varredura DC, no transitório e na análise AC de pequeno sinal, que lineariza a expressão no ponto de operação (`nonlinear-ac.js`; contrato em [NONLINEAR-DC.md](NONLINEAR-DC.md#ac-de-fontes-comportamentais)); todos os descritores, inclusive `behavioral_source`, declaram `solver.analyses = ['dc','ac','tran']`. Fora de um limiar o ganho é a derivada do ramo selecionado (Comparator e portas: 0; Limiter saturado: 0). Se o ponto de operação cai exatamente num limiar ou ponto não diferenciável (Comparator/portas no limiar, Limiter num limite, Min/Max empatados, breakpoint de Table com mudança de inclinação, `abs`/`sgn` em 0), a análise AC é recusada com `AC_BEHAVIORAL_NONDIFFERENTIABLE` e o painel mostra a mensagem traduzida `anAcNondiff` (fonte, linha, a fronteira e as tensões sensadas, vindas dos `details` que o Worker repassa) em vez de um número. O cartão `E … VALUE` usa `if`, `&`, `|` e `TABLE`, que o ngspice não aceita: para levar a netlist a outro simulador use o exportador por dialeto (`assets/js/circuits/netlist-dialect.js`; ainda sem opção na interface), descrito com a auditoria de compatibilidade em [SPICE-DIALECTS.md](SPICE-DIALECTS.md).

**Ida e volta (texto → diagrama).** O layout grava `* @block <id> <tipo> chave=valor …` (números com `String()`, `expr` com `encodeURIComponent`, `xy` com vírgulas). A fonte de verdade é o par cartão + comentário:

- Com `@block`, o bloco só é reconhecido se o cartão for **exatamente** a expressão compilada para aqueles parâmetros (espaços e maiúsculas à parte). A ordem das entradas sai do alinhamento das referências `v(…)` do cartão com as do modelo compilado (entradas repetidas e entradas no terra são aceitas). Texto → diagrama → texto é idempotente.
- Se o cartão foi editado à mão e não corresponde mais (ex.: `@block E1 math_gain gainK=2.5` com `VALUE={3*v(a)}`), ele **não é descartado nem reinterpretado**: vira uma fonte comportamental genérica (`behavioral_source`) com a expressão como escrita, e o aviso `block-mismatch` explica o motivo. Sem `@block`, o cartão `E … VALUE={…}` é importado da mesma forma, sem aviso. Um `@block` sem cartão dá `orphan-layout`.
- `behavioral_source` (oculto na paleta): portas `out`, `ref` e `in1..inN` (N de 0 a 32); os nós lidos são renomeados para `in1..inN` na ordem da primeira aparição (`renameVoltageNodes`, que mantém o resto do texto). Seu cartão é `E<nome> <out> <ref> VALUE={…}`, então um `E` com saída que não é referida ao terra também é preservado.
- `G … VALUE={…}` é importado como `behavioral_current_source`, com as mesmas portas e validação de expressão da fonte genérica, cartão G e símbolo `i=f(v)`; esse tipo permanece fora da paleta. A corrente é positiva de `out` para `ref`, e `@block` nunca o reclassifica como bloco de tensão.

**Portas e símbolos.** As portas são função dos parâmetros (seção «Portas dependentes de parâmetros»): ids estáveis `in1..inN` (Divide: `n`, `d`; Comparator: `inp`, `inn`), então mudar N no Inspector mantém os fios das entradas que continuam e remove os das que somem, num passo de desfazer (`signs` acompanha N por `derive`). Os símbolos vêm do módulo compartilhado sem DOM `assets/js/editor/block-symbols.js` (`blockSymbol`, `blockInputOffsets`, `blockHeight`): corpo de 60 px, entradas à esquerda no passo de 20 px, saída à direita em (60, 0), formas IEEE nas portas lógicas (bolinha nas invertidas) e textos sempre em pé. As cores vêm dos tokens do tema (traço `currentColor`). **Sentido do sinal:** os blocos de corpo retangular ou quadrado (Sum com Σ, Gain quadrado, Product, Divide, Min, Max, Math Function, Limiter, Table, Integrator, Derivative, Transfer Function e a fonte comportamental) têm ponta de seta preenchida (`currentColor`) no fim de cada entrada, encostando no corpo, e uma na saída, saindo do corpo e sem cobrir o pino em x = 60 (`blockHasArrows`); o triângulo do Gain, o Comparator, o NOT e as portas lógicas IEEE já são direcionais e ficam sem setas; a junção circular tem setas nas entradas e na saída.

**Variantes gráficas (`symbolStyle`).** Como o resistor (zigue-zague ou retangular), Gain e Sum têm duas representações do mesmo componente, escolhidas no Inspector (lista com miniatura); a paleta continua com um item só. **Gain:** triângulo (padrão) ou quadrado com o `K` dentro; mesmas portas nas mesmas posições. **Sum:** bloco com Σ (padrão) ou **junção somadora circular, sem Σ**: círculo com a saída à direita, cada entrada chega por uma seta que encosta no círculo, com o sinal (+/−) ao lado — `in1` pela esquerda (0, 0), `in2` por baixo (30, 30), `in3` por cima (30, −30); a ordem e os sinais continuam os de `inputs` e `signs`. A junção circular aceita **no máximo 3 entradas**: escolhê-la com 4 ou mais é recusado com mensagem traduzida (`block.err.circleInputs`, regra `check` do descritor e `derive`); aumentar `inputs` (ou o texto de `signs`) acima de 3 com o círculo ativo volta o símbolo para o bloco com Σ no mesmo passo de desfazer, e o Inspector mostra essa regra numa dica. Os ids das portas não mudam; ao trocar o estilo os fios continuam nas mesmas portas e são re-roteados até a nova posição (um passo de desfazer). O estilo é só layout: vai em `* @params <id> symbolStyle=…` (só quando difere do padrão), não entra no cartão `E … VALUE` nem em `* @block`, não muda a expressão, o reconhecimento nem a simulação; netlists antigas abrem com o padrão. Um arquivo editado à mão com `symbolStyle=circle` e 4+ entradas abre com o padrão e um aviso `bad-layout`. O FastSim ainda não usa `block-symbols.js` (tem seus próprios desenhos de `gain`/`sum`), então essas variantes não existem lá; ver [FAST-SIM.md](FAST-SIM.md).

**Inspector.** Unidades, limites, inteiros e opções vêm do esquema; as regras entre campos (`check` do descritor: um sinal por entrada, `lo < hi`, tabela válida, entradas usadas pela expressão genérica) rodam antes de aplicar e mostram a mensagem traduzida (`block.err.*` em `experiments/circuit-editor/locales.json`, pt-BR/en/es). As opções de enum usam `opt.<parâmetro>.<valor>` quando existe (nomes das funções em `opt.fn.*`).

**Limitações conhecidas.**

- Expressões indefinidas em 0 V na partida do Newton (`sqrt(v(x))`, `N/D` com D = 0 nesse ponto, `ln`, `atan2(0,0)`) são tratadas pelo motor com uma semente automática em estágios no ponto de operação, na varredura DC e no t = 0 do transitório ([NONLINEAR-DC.md](NONLINEAR-DC.md#partida-com-expressões-fora-do-domínio-em-0-v)); `.nodeset` continua aceito e tem precedência. Só falham, com diagnóstico (bloco, linha, função e tensão do nó), pontos em que a expressão é indefinida na própria solução, como `sqrt` de tensão negativa permanente ou D = 0 de fato; para esse caso, no Divide, `zeroPolicy = clamp`.
- Com `vs = 0`, Comparator e portas lógicas são degraus (derivada só do ramo ativo); perto do limiar o Newton pode oscilar. Com `vs > 0` a expressão é suave, mas laços com realimentação positiva (latches) têm vários pontos de operação: o Newton precisa de `.nodeset` (ou `.ic`) para escolher um estado; sem ele o `.op` não converge ou cai no ponto metaestável (ver «Latches e flip-flops por portas suavizadas»).
- Editar um número do cartão à mão tira a identidade do bloco (vira `behavioral_source` com aviso); edite pelo Inspector ou ajuste também a linha `@block`.
- AC de pequeno sinal dos blocos `VALUE` só fora dos limiares (com `vs = 0`) ou com `vs > 0`; Divide e Table têm equivalentes FastSim próprios (`divide`, `lut`), descritos em [FAST-SIM.md](FAST-SIM.md).

**Correção geral do importador.** Um rótulo de rede criado pelo leiaute automático nunca é colocado com o pino sobre a porta de outro componente (portas coincidentes unem redes e o nó seria curto-circuitado com outra rede); antes isso só era verificado com `keepNodeNames`.

**Eixos (domínio mecânico rotacional) no leiaute automático compartilhado.** O fio de eixo não faz curva (desenhando à mão, o editor recusa o traçado torto com `status.shaftBend`, salvo quando uma ponta está num `gearbox`; mover um componente de modo que o eixo entorte é desfeito, ver *Regras por domínio nas edições*; o eixo já torto de um arquivo antigo aparece em vermelho tracejado) e nunca vira rótulo de rede, salvo nome dado pela pessoa (`namedNets`). `autoLayout` alinha os componentes ligados por redes mecânicas de dois pinos (giro/espelho quando `orient` está ligado, deslocamento ao longo do eixo) e só vira o eixo com o `gearbox` de 90°; o que não puder ser alinhado não tem desenho válido e é recusado (ver *Diagnósticos*). `stats.pinsOnWire` conta pinos sobre fios de outra rede (parte da pontuação que escolhe entre o leiaute com e sem orientação). Detalhes em [FAST-SIM.md](FAST-SIM.md) (mecânica rotacional).

Testes: `tests/editor-blocks.test.mjs`, `tests/block-expressions.test.mjs`, `tests/behavioral-math-functions.test.mjs`, `tests/logic-smooth.test.mjs`, `tests/editor-delay-block.test.mjs`, `tests/logic-latches.test.mjs`, `tests/logic-latch-flipflop-blocks.test.mjs`.

### Bloco Delay (`math_delay`)

Aproximação racional de e^{-sT} em *Math functions*, com o mesmo cartão `E<nome> <saída> 0 LAPLACE {v(<entrada>)} = {H(s)}` e a mesma realização do Transfer Function (DC = 1, AC = H(jω) exata, condição inicial pelo ponto de operação; exportação por `translateLaplaceCard`). Parâmetros: `T` (s, de 1e-15 a 1e6, padrão 1 µs; erro `block.err.delayT`) e `form`:

| `form` | H(s) | Degrau (medido no EEVL, T = 1 ms) |
| --- | --- | --- |
| `lag1` (padrão) | 1/(1 + sT/ln 2) | monótono; cruza 50 % em 0,99999657 ms (T = tpd) |
| `pade1` | (1 − sT/2)/(1 + sT/2) | y = −0,999998 1 ns depois da borda (analítico y(0+) = −1) |
| `pade2` | (1 − sT/2 + s²T²/12)/(1 + sT/2 + s²T²/12) | y(0+) ≈ +0,991 na 1.ª amostra, mínimo −0,39891 (analítico −0,398715 em t = πT/(6√3)), cruza 0,5 três vezes |

Com Padé o Inspector mostra o aviso `inspector.delayPadeHint` (pulsos espúrios que cruzam limiares; usar só com sinais suaves, nunca como atraso de porta); com `lag1`, `inspector.delayLagHint` (τ = T/ln 2). Símbolo: retângulo com `e⁻ˢᵀ` (um único texto em pé, para não desalinhar com rotação) e setas de entrada/saída; o rótulo mostra `T=…` e o prefixo `Padé 1`/`Padé 2`. `* @block <id> math_delay T=… form=…` reconhece o cartão; sem `@block`, o mesmo cartão é importado como Transfer Function (H(s) idêntica). No FastSim o equivalente é `tf` (mapeamento `math_delay → tf`), não o `delay` discreto de lá. Nenhuma forma é um atraso de transporte exato.

### Desabilitar um componente

Nos dois simuladores (EEVL Spice e FastSim), o botão direito sobre a seleção mostra **Desabilitar na simulação** quando ela está no circuito e **Habilitar na simulação** quando está
fora; com uma seleção mista aparecem as duas. O componente desabilitado continua no desenho, com fios e parâmetros, com 25 % de opacidade (também na figura exportada), e a simulação
o trata como se tivesse sido **retirado**: os terminais ficam em aberto, sem curto no lugar. Um nó que perde o único caminho para a terra é avisado como sempre. É um passo de desfazer,
vale na cópia e vai no arquivo.

- **Modelo:** campo opcional `disabled: true` do componente no documento (`document.js`, `canDisable`; comando `setDisabled`). Não vale para terra, rótulo de rede, desenho, texto, região,
  barra, feixe e porta de submodelo. As portas de um componente desabilitado não contam na regra da rede: outra fonte de sinal pode ocupar o lugar, e habilitar de novo é recusado enquanto
  houver dois sinais na mesma rede.
- **EEVL Spice:** no texto do editor, os cartões dele viram comentários, `* @off R3 N002 0 1`. Qualquer SPICE os ignora; o editor lê de volta. Apagar o prefixo no texto habilita. Os outros nós
  mantêm os nomes. O acoplamento de um indutor desabilitado sai junto. Uma fonte que lê V ou I de um componente desabilitado dá erro com o motivo. Versões antigas do EEVL ignoram a linha.
- **FastSim:** `disabled=true` na linha do componente no `.evlm`, que a linguagem já reservava. `toNetlist` devolve o componente marcado, para escrever e comparar; com `live: true`, que é o que
  o motor usa, ele fica de fora. Uma instância de submodelo sai com tudo o que tem dentro. Uma instância de `for` só pelo texto, porque a linha vale para todas.
- **Testes:** `tests/disabled-components.test.mjs` e `scripts/check-disabled-components-browser.mjs`.

### Passar direto (bypass)

No FastSim, o botão direito sobre um bloco de **uma entrada e uma saída de sinal** mostra **Passar direto (saída = entrada)**; sobre um bloco que já passa direto, **Deixar de passar
direto**. O bloco continua no desenho, com fios e parâmetros, com 40 % de opacidade e uma linha da entrada até a saída por cima; na simulação a saída é a entrada, como se um fio ligasse
as duas (um filtro ou um controlador tirado do caminho sem apagar nada). É um passo de desfazer, vale na cópia e vai no arquivo.

- **Modelo:** campo opcional `bypass: true` do componente (`document.js`, `bypassPins` e `canBypass`; comando `setBypass`). Só vale para um bloco com exatamente uma porta de entrada e uma
  de saída de sinal: um somador de duas entradas é recusado, porque nada diz qual entrada passaria. Mudar um parâmetro que dá outras portas ao bloco tira a marca.
- **FastSim:** `bypass=true` na linha do bloco no `.evlm` (erro **E125** num bloco de outras portas). `toNetlist` devolve o bloco marcado, para escrever e comparar; com `live: true`, ele
  vira um ganho 1 da entrada para a saída. Com uma das duas portas solta, sai da simulação como um desabilitado; desabilitado e passando direto, vale desabilitado. Uma instância de
  submodelo de uma entrada e uma saída passa direto com tudo o que tem dentro. Uma instância de `for` só pelo texto.
- **Testes:** `tests/bypass-components.test.mjs`.

### Latches e flip-flops por portas suavizadas

Os exemplos **SR latch (NOR)** (`logic-sr-latch`) e **Master-slave D flip-flop** (`logic-d-flipflop`) montam memória com portas suavizadas (`vs = 0.1` V, níveis 0/5 V, limiar 2,5 V) e um Delay `lag1` com T = 1 µs na saída de cada porta (tpd = 1 µs por porta). O estado inicial vem de `.nodeset` (SR: `V(q)=0 V(qb)=5`; flip-flop: nós `qm`, `qmb`, `q`, `qb` e as saídas das portas antes dos atrasos). O latch SR tem leiaute desenhado à mão e rótulos `q`, `qb`, `r`, `s` com sondas; o flip-flop usa o leiaute automático e sondas de tensão `RVP1`/`RVP2` (1 TΩ) em `qm` e `q`. Medido em `tests/logic-latches.test.mjs` (transitório do EEVL, `reltol` padrão):

- SR: set em 10,05 µs → Q̄ cai em 11,0495 µs (1 tpd), Q sobe em 12,0523 µs (2 tpd); reset em 35,05 µs → Q cai em 36,0495 µs, Q̄ sobe em 37,0523 µs; S = R = 1 (60–70 µs) força Q = Q̄ = 0 (a entrada proibida do latch NOR); na liberação simultânea (70,05 µs) vence a saída com o maior resíduo do estado anterior (Q̄ sobe em 71,13 µs, ≈ 1,08 tpd depois). Num circuito exatamente simétrico (S e R altos desde t = 0 e liberados juntos, no teste) Q e Q̄ ficam no ponto metaestável 2,5 V e o empate é decidido por arredondamento numérico: o vencedor **não é previsível** e não deve ser usado como resultado.
- Latch D (só no teste: NOT + 2 AND de direcionamento + latch SR NOR, cada porta com Delay): transparente com EN alto (Q segue D com ≈ 3 tpd: 33,08, 43,05 e 53,08 µs para D em 30,05, 40,05 e 50,05 µs), opaco com EN baixo.
- Flip-flop D mestre-escravo: Q muda só na borda de subida do clock (63,0533 µs para a borda em 60,05 µs; 182,0506 µs para a borda em 180,05 µs); o mestre `qm` segue D com o clock baixo.

Comparação com o ngspice-41 (mesmas netlists exportadas): instantes concordam em ≤ 0,02 tpd (SR) e ≤ 0,011 tpd (flip-flop). **Limitações:** é uma aproximação analógica de lógica, não simulação digital: não há eventos, setup/hold não foram caracterizados, a sobreposição de ~1 tpd do clock invertido (NOT com atraso) cria janelas em que mestre e escravo ficam ambos transparentes, `tstep` grande desloca os instantes (1 µs: ≈ 4,5 % de tpd) e `reltol = 1e-2` falha com passo pequeno demais (~71,8 µs, na liberação S = R). Com `vs = 0` (degraus) o transitório também roda, com instantes a 0,5 % de tpd. Lógica por eventos/híbrida continua no [ROADMAP](../ROADMAP.md).

### Blocos Latch e Flip-flop

A paleta Logic tem dois itens sequenciais, **Latch** (`logic_latch`: SR ou D) e **Flip-flop** (`logic_flipflop`: D, JK ou T; borda de subida ou descida; PRE/CLR assíncronos opcionais, ativos em nível baixo). Portas, parâmetros, funções de transição, realização interna e limitações estão em [SHARED-COMPONENTS.md, seção 3.3](SHARED-COMPONENTS.md#latch-e-flip-flop-eevl-spice); aqui ficam os pontos do editor.

- **Inspector.** O tipo (`kind`) é um seletor (rótulo «Tipo»/«Type»/«Tipo», chave `param.<tipo>.kind`, porque `param.kind` já é «Forma» dos desenhos), com a função de transição do tipo escolhido e uma nota sobre a aproximação analógica na dica. Mudar `kind`, `preset`, `clear` ou `qn` recalcula as portas: as que mantêm o id mantêm os fios, as que somem perdem os fios, num único passo de desfazer (`commands.setParam`, portas dinâmicas genéricas). Erros de validação: `block.err.vs`, `block.err.tpd`, `block.err.seqLevels` (high ≤ low), `block.err.seqVth` (vth fora de (low, high)).
- **Símbolo** (`sequentialSymbol` em `block-symbols.js`): retângulo IEEE com os rótulos internos (S, R, D, EN, J, K, T, CLK, Q, Q̄, PRE, CLR), triângulo de borda no CLK, bolha no CLK de borda de descida e em PRE/CLR, setas de entrada/saída como nos outros blocos e cores dos tokens do tema. A altura cresce com o número de entradas (linhas de 20 px); todos os pinos ficam na grade de 10 px em qualquer rotação e espelhamento (teste em `tests/editor-blocks.test.mjs`). O rótulo mostra `tpd=…` e `↓` na borda de descida.
- **Netlist.** Uma linha `X<nome> <nós> EEVL_<TIPO>_<hash>` e o `.subckt` gerado (escrito uma vez por conjunto de parâmetros, mesmo com vários blocos iguais), mais `* @block <nome> logic_latch|logic_flipflop k=v …` sem os valores padrão. `q0` vira `.nodeset` dentro do subcircuito. Texto → diagrama → texto é idempotente (teste).
- **Importação.** O bloco é reconhecido quando a instância nomeia o subcircuito gerado para os parâmetros da linha `@block` e a definição é, cartão a cartão, o texto gerado (espaços e maiúsculas à parte; comentários não são comparados). Se só o `.nodeset` de `q0` difere, o texto vence: o bloco adota o `q0` da definição, com aviso (como o `.ic` do Integrator). Uma instância sem `@block`, com subcircuito editado à mão ou com número de nós errado continua simulável e é importada achatada (cartões `E<k>_<X>`, nós internos `<X>_<nó>`, aviso `subckt-flattened`), com diagnóstico `block-mismatch` quando havia `@block`.
- **Resultados.** Os nós internos `<X>_eevl_*` ficam ocultos nas listas e figuras (`assets/js/circuits/internal-nodes.js`, padrão centralizado com o dos nós `__eevl_lap_*`).
- **Exemplos.** *SR latch block* (`logic-latch-block`) e *Flip-flop block* (`logic-flipflop-block`) usam os blocos com os mesmos estímulos e parâmetros (5 V, `vs = 0,1` V, tpd = 1 µs) dos exemplos por portas, que continuam como a vista «por dentro».
- **AI Connection.** Avaliado: nenhuma ferramenta nova. O catálogo de AI Connection não tem ferramenta do EEVL Spice e os blocos não trazem cálculo especializado novo (são portas e atrasos já existentes num `.subckt`); quando houver uma ferramenta de netlist do EEVL Spice, eles entram por ela, sem ferramenta própria.

Medido em `tests/logic-latch-flipflop-blocks.test.mjs` (transitório do EEVL, tpd = 1 µs, 5 V, `vs = 0,1` V): os blocos SR e flip-flop D dão os mesmos instantes de cruzamento de 50 % dos exemplos por portas (diferença < 10⁻¹² s; flip-flop: Q em 63,05334 µs e 182,05056 µs). Latch D: Q em 33,081, 43,048 e 53,075 µs. Flip-flop D de borda de descida: Q em 44,055 e 123,053 µs. JK: Q em 103,052, 142,051, 183,052, 222,051, 263,052 e 302,051 µs. T alterna a cada borda ativa com T alto. PRE: Q sobe em 33,053 µs (com PRE e CLR juntos há um estágio OR extra, que leva PRE a 4·tpd e CLR a 3·tpd; PRE = CLR = 0 dá Q = Q̄ = alto, como o 74x74; ngspice-41: diferenças ≤ 1,05 % de tpd nesse caso). Os instantes ficam a no máximo 3,1 % de tpd da contagem de estágios à mão. No ngspice-41 (teste opcional, variável `NGSPICE`, sete casos: SR, latch D, flip-flop D de subida e de descida, JK, T, PRE/CLR) todos os sentidos de cruzamento e estados finais coincidem; as diferenças de instante são ≤ 1,02 % de tpd, exceto a corrida depois da liberação simultânea de S = R = 1 (1,68 % de tpd). AC (`vs = 1` V, 5 V): ponto de operação q = 0,03814554853796448 V (`q0 = low`) ou 4,930679306928232 V (`q0 = high`), ganho igual à diferença finita a 10⁻⁵ relativo. O AC agora usa o `.nodeset` no ponto de operação (`analysis-core.js`).

O editor importa uma fonte B com `I(Vnome)` como a fonte comportamental e uma fonte H de 1 Ω explícita, controlada pela medida de corrente da fonte independente. A importação ativa essa medida; a netlist gerada acrescenta uma fonte ideal de 0 V em série para medi-la, sem substituir a fonte original. O fio entre a saída H e a entrada comportamental preserva a dependência no diagrama e na reabertura. Se a medida for desativada ou a fonte de controle for removida ou renomeada, a geração da netlist informa `invalid-control`; restaure a medida ou atualize o sinal de controle. Testes de ida e volta, edição, OP, AC e transiente: `tests/editor-b-current-probe.test.mjs` e `tests/editor-b-current-source.test.mjs`.

## Biblioteca de exemplos

O seletor **Exemplos…** da barra de ferramentas (oculto em telas estreitas, onde fica só o botão de exemplo simples) abre circuitos prontos: filtro RC (AC), divisor com medidores, retificador de meia onda, RLC com degrau, TBJ com polarização fixa, amplificador inversor com amp-op, fontes dependentes quatro amplificadores baseados nos presets dos laboratórios TBJ/FET (TBJ NPN e PNP, MOSFET de enriquecimento e depleção) os dois circuitos lógicos de «Latches e flip-flops por portas suavizadas» e os dois exemplos com os blocos Latch e Flip-flop («Blocos Latch e Flip-flop», com leiaute desenhado à mão). Os exemplos de laboratório preservam topologias, valores e modelos de transistor representativos dos presets indicados; foram adaptados como netlists SPICE independentes para o simulador. São abertos com posicionamento automático como **uma** alteração desfazível; o tipo de análise do exemplo já fica selecionado. `tests/editor-examples.test.mjs` confere que todos leem sem erro, rodam e batem com o cálculo à mão nos casos de referência.

## Barra de edição compartilhada

EEVL Spice e FastSim compartilham os controles de edição e seus atalhos. Desfazer e refazer ficam no menu de opções em todas as larguras. Os controles de giro e espelhamento na barra aparecem durante o posicionamento de um componente; as ações para objetos selecionados permanecem no menu de contexto. A lixeira não aparece na barra. No computador, o menu de contexto da área vazia reúne afastar, aproximar e ajustar à janela; no celular, o zoom usa a pinça e ajustar à janela também tem um botão na barra.

No computador, o resumo junto ao botão de simulação mostra o tempo final em transitório, as frequências inicial e final em AC ou o parâmetro/fonte e os limites da varredura DC. O Spice inclui a unidade da fonte quando é conhecida; o FastSim não atribui unidades aos parâmetros genéricos. Número e unidade ficam separados, com o prefixo junto da unidade (por exemplo, `10 ms` e `1 MHz`). No modo contínuo, o resumo do tempo indica duração ilimitada. O texto é atualizado ao editar as configurações e não ocupa espaço na barra do celular.

Nos campos numéricos do Spice, `M` significa mega, `m` significa mili e `u` significa micro, apresentado como `μ`. A netlist mantém a convenção SPICE: `Meg`/`meg` significa mega e tanto `M` quanto `m` significam mili. Ao salvar valores numéricos da interface na netlist, o serializador usa `meg` para mega e `m` para mili; netlists abertas continuam interpretadas conforme SPICE.

O Canvas informa quais ações estão disponíveis. Girar e espelhar atuam sobre componentes selecionados ou sobre o componente em processo de inserção. Excluir também atua sobre fios selecionados. O histórico é atualizado após concluir uma operação composta, como colar ou conectar uma porta a um fio. As regras de conexão continuam no adaptador de cada domínio.

## Desenho no Canvas


### Controlador de conversor de potência

A paleta **Eletrônica de potência** tem um item, **Controlador de conversor de potência** (`power_controller`): o
controlador e as chaves de um conversor, num modelo médio no ciclo de chaveamento. O tipo é escolhido no inspetor
(`kind`: buck, boost, boost PFC, flyback ou flyback PFC), e os pinos mudam com ele; a dica do inspetor diz o que ligar em cada pino, e o painel
de ajuda do EEVL Spice («Controlador de conversor de potência») explica o modelo. Não há nomes de CIs de fabricantes no
componente, na interface nem na ajuda.

- **Ligações.** Buck: VIN na alimentação, indutor de SW à saída, capacitor de saída, divisor da saída até FB. Boost: IN na
  alimentação, indutor de IN a SW, capacitor em OUT, divisor de OUT até FB. Boost PFC: ponte retificadora até LIN, indutor
  de LIN a SW, capacitor em OUT, divisor de OUT até FB, resistor da linha retificada até VSENSE e, de preferência,
  compensação externa lenta em COMP. Flyback e flyback PFC: só a indutância de magnetização de IN (ou LIN) a SW; o
  transformador fica no bloco (Nps), a saída isolada sai entre OUT e RET (RET precisa de caminho DC para o terra) e AUX dá
  o patamar do enrolamento auxiliar, Naux·(Vout + Vfo), para o divisor de FB (regulação pelo primário). Saída =
  Vref·(1 + Rcima/Rbaixo) (no flyback regulado pelo AUX, menos Vfo).
- **Opções.** `comp`: interna (Rc, Cc) ou externa (pino COMP). `aux`: nenhum ou o conjunto de pinos de CI (EN, OVP, VREF,
  VCC, VREG, GATE, CS, ZCD), usado pelos circuitos importados do LTspice. Os parâmetros numéricos aparecem só quando o
  tipo e as opções os usam.
- **Netlist.** Como os blocos Latch e Flip-flop: uma instância `X<nome> <nós> EEVL_PWRCTRL_<TIPO>_<hash>`, o `.subckt`
  gerado e a linha `* @block <nome> power_controller k=v …` (padrões omitidos). Texto → diagrama reconhece o bloco só
  quando a definição é, linha a linha, a gerada; senão o `.subckt` é expandido, com aviso. Modelo e limitações em
  [API.md](API.md#controlador-de-conversor-de-potência-power-controller-modeljs).

### Workspace compartilhado

**Navegação no Canvas (FastSim e Spice):** com o Canvas focado, as setas deslocam a vista em passos de um décimo da largura/altura visível quando não há componentes selecionados; com componentes selecionados, as setas continuam movendo-os na grade. Shift+setas deslocam apenas a vista em qualquer seleção. Durante um gesto de ponteiro, não iniciar deslocamento por teclado. Também é possível mover a vista arrastando com o botão do meio ou mantendo Espaço pressionado e arrastando. A navegação preserva o zoom, o documento, a seleção e o histórico de desfazer/refazer.

Os dois aplicativos consomem `assets/js/ui/canvas-workspace.js`, `assets/js/ui/doc-tabs.js` e os controles em `assets/js/editor/view/`. Na barra do Canvas, **…** e Salvar antecedem Selecionar; o menu textual mostra o nome da aba e reúne Novo, Abrir, Salvar, Salvar como, Renomear, Duplicar, **Exportar figura** e Fechar aba. A exportação de seleção fica desabilitada quando não há seleção. Duplicar cria uma aba independente sem vínculo com o arquivo de origem; Renomear altera o nome da aba e desvincula o arquivo anterior, sem renomeá-lo no disco. Salvar e Salvar como usam o seletor de arquivos quando disponível; caso contrário, iniciam um download, com escolha de nome em Salvar como. Edições feitas enquanto um salvamento está em andamento continuam marcadas como não salvas. Idioma e tema ficam no menu de configurações do cabeçalho, junto ao seletor de exemplos. Cada aba guarda o documento, o histórico, a seleção e a vista do Canvas, e também **o estado de simulação**: resultados, linhas do Workspace, figuras (`figures.exportState/importState`), ponto de operação e, no FastSim, estatísticas da última execução. Trocar de aba ou abrir um exemplo (que sempre abre em nova aba, ou reaproveita uma aba vazia) não apaga a simulação das outras abas; uma aba nova começa sem resultados e duplicar copia o estado. Trocar de aba durante uma execução a cancela. No FastSim, editar o modelo mantém os resultados da aba ativa e os marca como anteriores à edição (título das figuras); no Spice a edição limpa os resultados e marca as figuras. O estado fica só em memória (não vai para o arquivo salvo nem sobrevive a recarregar a página) e é registrado por `projectTabs.registerState(nome, {capture, restore, clone, size, budget, onEvict})` em `assets/js/ui/doc-tabs.js`; com `size`/`budget` (estimativa de `assets/js/ui/state-size.js`), o estado das abas menos usadas é descartado quando o total passa do limite. Ao fechar uma aba modificada, o diálogo oferece Salvar, Descartar e Cancelar.

O menu de contexto de cada aba usa o componente compartilhado também usado no Scripts: botão direito, Shift+F10, tecla de menu ou toque longo abrem as ações de mover, salvar, salvar como, renomear, duplicar, fechar e fechar outras. As abas podem ser reordenadas por arrasto com mouse ou Ctrl+Shift+setas; o botão do meio fecha a aba. Fechar outras verifica cada aba modificada e interrompe a operação se o usuário cancelar ou o salvamento não for concluído.

O botão de nova aba fica logo após a última aba enquanto elas cabem na faixa. Quando não cabem, a faixa rola horizontalmente sem exibir uma barra de rolagem, o botão de nova aba permanece acessível e o botão de lista mostra todas as abas, com a aba ativa e as modificadas identificadas. Escolher uma aba pela lista a coloca à vista; a lista desaparece quando todas voltam a caber.

No menu de contexto do fundo do Canvas, **Mostrar régua** alterna réguas em milímetros e limites cinza pontilhados; **Adicionar área de desenho** oferece IEEE de uma coluna (88,9 × 216 mm), IEEE de duas colunas (182 × 216 mm) ou tamanho personalizado (de 1 a 2000 mm), configurado em janela móvel. Cada área é criada na posição escolhida e pode ser movida pela alça ou pelas setas do teclado, e excluída pelo menu de contexto da alça ou pela tecla Delete quando ela tem foco. Excluir uma área não altera os componentes. Sua origem se alinha à grade, preservando as medidas exatas; a origem das réguas acompanha a área selecionada. A escala visual é de 96 unidades do Canvas por polegada (25,4 mm); não depende do tamanho físico do monitor. Cada aba mantém suas próprias guias enquanto está aberta; elas não são gravadas no arquivo do projeto e não aparecem na exportação. O limite de altura é uma referência configurável; as regras do periódico e o espaço para a legenda devem ser considerados. O menu de contexto dos objetos selecionados também oferece exportação da seleção em SVG ou PNG.

O menu de contexto da alça exporta a área em SVG ou PNG. O conteúdo é limitado ao retângulo e o espaço transparente externo é aparado nos dois eixos; os componentes originais não são alterados. O SVG mantém conteúdo vetorial e registra as dimensões finais em milímetros. No PNG, a janela móvel permite 300, 600 ou 1200 DPI, calculando os pixels a partir das dimensões físicas e registrando a resolução no arquivo; imagens acima de 8192 pixels por eixo ou 32 milhões de pixels são recusadas. Para calcular o recorte, uma renderização transparente é amostrada em até 2 pixels por unidade, limitada a 4096 pixels por eixo e 12 milhões no total; portanto as bordas do recorte têm precisão de um pixel dessa amostragem. Uma área sem conteúdo visível não gera arquivo. Fontes usadas em textos dependem das fontes disponíveis no programa que abrir o SVG.

Após a exportação, uma mensagem informa quando a amostragem detecta conteúdo visível atravessando os limites da área.

O menu de desenho inclui Texto e Imagem. Abaixo das ferramentas, controles visuais alteram o objeto selecionado ou os padrões da ferramenta ativa. Cores usam a paleta básica do Apresentador. Fonte é apresentada na própria família, tamanho usa lista com botões +/− e estilos de linha mostram amostras. As escolhas de cada ferramenta persistem localmente quando o navegador permite. O menu de contexto de uma nota também abre o seletor de fonte.

Cor do traço, preenchimento, estilo e espessura têm submenus visuais recolhidos, abertos por clique; cada linha mostra uma amostra da escolha atual. Após desenhar, alterar uma propriedade também atualiza o objeto selecionado da ferramenta ativa e conserva o padrão para o próximo desenho desse tipo.

Caixas e círculos têm um submenu de opacidade com amostras de 25%, 50%, 75% e 100% (padrão). A opacidade afeta o objeto inteiro, incluindo traço e preenchimento.
O submenu **Contorno** de caixas e círculos também permite ocultar a linha; o preenchimento permanece independente.

A lista começa por Texto, Linha, Seta, Caixa e Círculo; Caneta, Marca-texto e Imagem aparecem depois. Clicar novamente no botão de desenho fecha o menu. Setas têm estilos independentes no início e no fim: sem ponta, aberta, fechada ou bolinha preenchida. Pontas fechadas e bolinhas usam a cor do traço. Nos desenhos, Ctrl ativa o encaixe à grade ao desenhar, mover ou redimensionar; sem Ctrl o ajuste é livre em unidades do Canvas. Shift trava linhas e setas em múltiplos de 45° e mantém caixas quadradas, durante criação ou redimensionamento. Caixas possuem arredondamento configurável, com raio padrão de 8 unidades do Canvas, limitado à metade do lado menor.

Ao escolher uma ferramenta de desenho que usa esses modificadores, uma dica traduzida mostra os atalhos aplicáveis por três segundos.

Objetos selecionados mostram alças de redimensionamento. Linhas e setas têm alças nas extremidades, notas têm alças de largura e imagens preservam a proporção por padrão. Shift permite ajustar os eixos da imagem independentemente. Um arraste corresponde a uma entrada de histórico; Esc cancela. Notas preservam a fonte e o tamanho durante o ajuste da largura.

Imagens PNG, JPEG, WebP e GIF locais são incorporadas ao projeto como dados, com limite de 10 MB por imagem. A exportação incorpora esses dados e os símbolos locais. O PNG usa o mesmo enquadramento do SVG, limitado a 8192 pixels por eixo e 32 milhões de pixels para controlar memória.

Com o canvas focado, Ctrl+V cola uma imagem raster da área de transferência no centro da vista, selecionada e com uma entrada de desfazer. Se não houver imagem, cola os componentes copiados no próprio editor; campos de texto conservam sua colagem normal. Se outra aba estiver ativa ao término da leitura, a inserção é cancelada.

No EEVL Spice e no FastSim, **Texto** insere uma nota na posição escolhida. O menu **Ferramentas de desenho** tem **Caneta**, **Marca-texto**, **Linha**, **Seta**, **Caixa** e **Círculo**. Pressione e arraste para desenhar com mouse ou toque. Use o Ponteiro para selecionar, mover ou excluir. Cada desenho entra no histórico de edição e acompanha o projeto ao salvar e reabrir. Caixas podem demarcar regiões atrás do circuito ou diagrama.

Para caixas e círculos, o menu apresenta contorno, espessura, cor do traço, cantos (somente caixas), preenchimento e transparência nessa ordem. As escolhas de espessura são 1, 2, 4 e 6; a espessura inicial de novos traços é 2 e a do marca-texto é 6, respeitando preferências já salvas. Os quatro ícones de transparência aplicam opacidades de 13%, 25%, 50% e 100%. As pontas inicial e final são propriedades de setas. Valores diferentes salvos em desenhos anteriores permanecem intactos.

Um duplo clique com o botão esquerdo em uma área livre do Canvas também abre a edição de texto. No menu de desenho, quando Texto está ativo ou uma nota está selecionada, botões com ícones configuram negrito, itálico, sublinhado e alinhamento à esquerda, centralizado, à direita ou justificado. A justificação distribui os espaços em linhas intermediárias quebradas pela largura da caixa; a última linha de cada parágrafo conserva o alinhamento à esquerda. A cor aparece como **Cor do texto**.

Selecione dois ou mais objetos gráficos e use **Agrupar desenhos** no menu de contexto. Selecionar um membro seleciona o grupo inteiro para mover, copiar ou excluir. **Desagrupar desenhos** e as opções de levar para frente ou para trás também ficam no menu de contexto e têm ícones. O grupo pode incluir texto e imagens; componentes do modelo não são agrupados. Agrupar, desagrupar e mudar a ordem podem ser desfeitos e são preservados no projeto.

Notas aceitam texto e trechos LaTeX delimitados por `$`. Por exemplo, `Divisor: $\\frac{1}{2}$` mostra a palavra e a fração na mesma nota. Ao editar, a caixa se expande para mostrar o texto fonte, sem modificar a largura da nota; conteúdo maior que a área disponível pode ser percorrido. Uma fórmula inválida continua legível como código. A exportação SVG do EEVL Spice inclui os desenhos e as fórmulas vetoriais.

Notas também aceitam links no formato do Markdown, `[texto](https://…)`, para documentar o desenho (um datasheet, uma norma, uma página de
aula). O canvas mostra só o texto, sublinhado; um clique sem arrastar abre o endereço numa aba nova, sem acesso de volta à página (`noopener`).
Só endereços `http://` e `https://` viram link; qualquer outro trecho entre colchetes continua como texto. O link fica no próprio texto da
nota, então o `.evlm`, o JSON e a netlist o guardam sem sintaxe nova, e a exportação SVG o mantém clicável.

## Copiar, colar, duplicar e recortar

Com os componentes selecionados: **Ctrl+C** copia, **Ctrl+V** cola, **Ctrl+D** duplica e **Ctrl+X** recorta (também no menu de contexto: Copiar, Duplicar e, no fundo da folha, Colar). A área de transferência é interna ao editor: leva exatamente a seleção: os componentes (tipo, posição, giro, espelho, parâmetros), os fios selecionados e os que ligam dois deles, com suas junções (a ponta de um fio ligada a algo não copiado vira ponta solta). O Ctrl+V sempre cola o **último** Ctrl+C; copiar sem nada selecionado esvazia a área de transferência do editor; as cópias ganham nomes novos, entram deslocadas duas casas da grade a mais a cada colagem e ficam selecionadas. Cada colagem é **uma** entrada de desfazer. Rótulos de rede mantêm o nome, então um rótulo colado continua ligado à rede de mesmo nome.

## Subcircuito SPICE (bloco caixa-preta)

O tipo `spice_subckt` (EEVL Spice; `assets/js/editor/domains/analog-subckt-block.js`) mostra um `.subckt` de um arquivo de biblioteca da pasta do projeto como **um bloco**, em vez de espalhá-lo em resistores e fontes soltos. Em "Buscar na pasta" (aba Componentes), escolher um subcircuito insere o bloco como **uma** entrada de desfazer; a lista da coluna da pasta continua inserindo a instância achatada.

- **Pinos:** vêm do cabeçalho do `.subckt`, na ordem dele; cada pino fica à esquerda, à direita ou embaixo (só um pino embaixo). O Inspetor tem uma tabela com um seletor de lado por pino, aplicado na hora. Os padrões vêm do nome (entradas e alimentação à esquerda, saídas à direita, `GND`/`VSS` embaixo) e podem ser mudados.
- **Netlist:** `X<nome> <nós na ordem dos pinos> <subckt> [K=V ...]` mais `.include "<arquivo>"`; a definição fica no arquivo da biblioteca (não é copiada). Os parâmetros da instância (`K=V`) são o campo "Parâmetros da instância".
- **Texto ↔ diagrama:** `* @block <X> spice_subckt subckt=<nome> pins=<a:l,b:r,...> [libraryFile=<URI>] [sparams=<URI>]`. Ao ler o texto, o cartão `X` vira o bloco só se houver a linha `@block` e o cartão concordar com ela (mesmo nome e mesmo número de nós); senão é uma instância comum, expandida, com o aviso `block-mismatch` quando havia `@block`.
- **FastSim:** sem equivalente (o FastSim não lê netlists SPICE; seus modelos de componente próprios são a contrapartida).
- Testes: `tests/spice-subckt-block.test.mjs` (pinos, cartão, ida e volta, divisor da biblioteca = Vin·k) e o passo "subcircuit picked in the dialog" de `scripts/check-circuit-editor-browser.mjs`.

## Diodo Zener (ruptura reversa)

O diodo ganhou os parâmetros de modelo **BV** (tensão de ruptura, V; 0 = sem ruptura) e **IBV** (corrente na ruptura, padrão 1 mA), escritos no cartão `.model D(IS= N= BV= IBV=)`. Com BV > 0 o símbolo ganha o traço dobrado do Zener e o valor mostra `BV …V`. O motor soma à corrente do diodo o termo `-IBV·exp(-(v+BV)/(n·Vt))` (contínuo, com a mesma continuação linear do expoente direto e limitação de passo de Newton espelhada), de modo que a corrente reversa em `v = -BV` é cerca de `-IBV`, como no SPICE. Vale em ponto de operação, varredura DC, AC (condutância no ponto de operação) e transitório; a capacitância de junção não inclui a ruptura. A conferência é contra a solução por bisseção da equação do circuito (`tests/zener-breakdown.test.mjs`); não houve comparação com ngspice. Como o Newton para com `reltol` 1e-3 na tensão, em grampeamentos muito íngremes (dezenas de mA) o erro é de décimos de milivolt.

O exemplo *Regulador Zener em derivação* está na biblioteca de exemplos. A correção de posicionamento automático que o exemplo revelou (um terra colocado sobre o pino de outro componente unia redes) vale para qualquer netlist aberto.

Atalhos dos arquivos: **Ctrl+S** salva o netlist, **Ctrl+O** abre um arquivo e **Ctrl+Shift+E** exporta o SVG (substituem os diálogos próprios do navegador).

**Importar LTspice `.asc`.** O seletor de arquivos também aceita esquemas LTspice desenhados com os símbolos genéricos (R, C, L, D, fontes V/I, E/G/F/H, chave, fontes B, BJT, MOSFET, JFET e o amp-op ideal), inclusive os gerados pelos laboratórios de amplificadores TBJ e FET e os arquivos UTF-16 do LTspice XVII/24. O conversor preserva fios, junções, pinos, rótulos e modelos; CIs da biblioteca da Analog Devices são recusados com explicação, porque seus modelos não acompanham o EEVL. A exceção são os CIs com modelo próprio simplificado do EEVL (amp-ops, LT1763, LT8610 e o controlador PFC LT8312, este como modelo médio por ciclo, sem chaveamento): basta pôr o `.asy` do símbolo, copiado da instalação do LTspice, na pasta do EEVL Spice, que também abre arquivos `.asc`. Diodos e MOSFETs cujo modelo o LTspice tira da própria biblioteca (1N4148, IPB65R420CFD…) recebem uma aproximação do EEVL ou um modelo genérico, com aviso. Diretivas só de saída (`.temp`, `.options`, `.save`…) são ignoradas com aviso. Para JFET nível 1 `B=1`, o canal quadrático usa o MOS1 existente (`KP=2·BETA`), enquanto duas junções de diodo representam fuga e capacitâncias de depleção porta-fonte/porta-dreno em CC, CA e transitório. Isso expande o componente gráfico em três elementos de netlist, com mudança do identificador `J` para `M`. `B≠1`, impacto de ionização, condições térmicas não padrão e outros efeitos fora do mapeamento são rejeitados ou avisados, conforme o parâmetro. Veja o contrato e limites em [API.md](API.md#importação-de-esquemas-ltspice-asc).


**Padrões e celular.** A simulação padrão é no tempo (transitório); o ícone do ponto de operação é uma parábola com o ponto destacado. No celular, tocar num componente (ou rótulo de rede) mostra embaixo o botão *Propriedades*, que abre o inspetor sem pressão longa. O ponto de polaridade de R, C e L é pequeno e sólido.

## Legibilidade dos fios no layout automático da importação Spice

A importação de netlist (`parseNetlistText` em `domains/analog-sync.js`) posiciona os componentes sem layout e traça os fios. Regras e medidas (módulo compartilhado `assets/js/editor/wire-quality.js`, sem dependência de domínio):

- **Corpo desenhado.** Um fio não passa pelo corpo desenhado de um componente nem a menos de 3 px dele (um fio rente à caixa de um capacitor parece ligado às placas). O trecho de saída do próprio pino é isento. `routeOrthogonal` recebe `bodies` (custo 450 por trecho) e `crossCost` (custo por cruzamento de fio existente, 130 na importação; uma curva custa 100).
- **Colocação.** O custo de cada candidato conta, além da distância ao pino vizinho, as curvas estimadas da ligação (direção dos terminais incluída), o terra que sai reto para baixo do pino, o corpo que bloqueia a ligação provável de outro par de pinos e o pino sobre a linha da ligação de outra rede. Quatro variantes de custo são tentadas (só quando há 3 a 24 componentes novos, ou seja, na abertura de um circuito, não na edição incremental) e vale a de menor `wireQualityScore`; empates próximos ficam com a primeira. O layout gravado (`* @pos`) não muda.
- **Rótulos e terras.** O rótulo escolhe o pino e o ponto cujo fio sai reto (curvas, comprimento, cruzamentos, pinos e corpos no caminho), e não o primeiro ponto livre; nem rótulo nem terra ficam sobre um fio já traçado.
- **Métricas** (`analyzeWires`): fio pelo corpo, fios em U, cruzamentos de redes diferentes (e os que ficam a até 20 px de um pino ou junção), pino sobre fio de outra rede, fios de redes diferentes sobrepostos, corpos sobrepostos, curvas e comprimento. `tests/editor-wire-quality.test.mjs` percorre todos os exemplos Spice e FastSim com tetos por exemplo que só diminuem.

- **Critérios obrigatórios** (sem teto nem tolerância nos exemplos Spice): nenhum fio pelo corpo, nenhum pino sobre fio de outra rede (folga de uma casa da grade), nenhuma sobreposição de fios e nenhum cruzamento (pulo) a até 20 px de um pino ou junção. Fios em U e cruzamentos longe de pinos são medidas *brandas*, com tetos por exemplo que só diminuem.
- **Espaçamento adaptativo.** Se o layout automático da abertura (sem `@wire` no texto, até 60 componentes) ainda viola um critério obrigatório, `parseNetlistText` refaz o layout com folga maior entre os corpos (`MARGIN_LADDER` = 60, 90, 130 e 170 px, com a variante de custo normal e a de distância simples) e fica com o primeiro que atende, ou com o de menos violações ao fim do orçamento de 15 s. Cada candidato passa pelo passe de folga (`wire-clearance.js`: refaz fios sobre pinos, perto de pinos e pelo corpo) e, se sobrar até 3 violações, por `reorientRepair`: espelha, vira ou desliza (rótulos e terras) os componentes cujos fios violam, reroteia seus fios e mantém só o que reduz as violações (a ordem dos pinos de uma porta decide se o fio de um pino cruza o terminal do vizinho). O FastSim (`GridRouter`) não usa nada disso.
- **Layout gravado.** O flip-flop D (26 componentes) leva o layout limpo gravado no texto (`* @pos`, `* @wire`…), gerado pelo próprio algoritmo (margem 130, variante de distância simples): abre sem recalcular e sem nenhum defeito. Sem o layout gravado o algoritmo sozinho atende os critérios obrigatórios, em cerca de 13 s (cai a 1 s quando o primeiro layout já atende, caso dos demais exemplos).

Exemplos Spice, antes → depois (PR #352 → esta alteração): fio pelo corpo 10 → 0, pino sobre fio 3 → 0, sobreposições 2 → 0, cruzamentos perto de pino 3 → 0, fios em U 9 → 5, cruzamentos 5 → 2, curvas 67 → 50, comprimento 10500 → 11410 px (o flip-flop ficou mais espaçado). Flip-flop D: 8, 3, 2, 3, 4, 2 → 0, 0, 0, 0, 0, 0 (fios pelo corpo, pinos sobre fio, sobreposições, pulos perto de pino, U, cruzamentos). Pendências: os roteadores do FastSim ainda deixam fios pelo corpo e pulos perto de pinos (tetos no teste), e os laboratórios TBJ/FET e o latch SR gravado ainda têm um ou dois fios em U.

## Acabamento dos exemplos (pontas soltas e rótulos de rede)

Auditoria (`assets/js/editor/wire-finish.js`) e candidato opcional de limpeza local (`assets/js/editor-tools/wire-cleanup.js`), com inventário dos exemplos FastSim e SPICE, capturas e pendências, em [EXAMPLES-FINISHING.md](EXAMPLES-FINISHING.md). O candidato nunca altera o documento recebido e só mantém uma mudança que preserva a partição dos pinos, não cria defeito obrigatório e, para rótulo trocado por fio, reduz a legibilidade ponderada. Testes: `tests/editor-wire-finish.test.mjs`.

## Auto-layout (`assets/js/editor/auto-layout.js`)

Módulo compartilhado e independente de domínio: `autoLayout({registry, netlist, previous, positions, options}) -> {document, stats, warnings}` gera (ou atualiza
incrementalmente) um `eevl-editor-document` a partir de uma netlist (`{components:[{id,type,params,ports:{porta:rede}}]}`) e de um registro com descritores. O
resultado é conferido com `computeNets`: a partição dos pinos tem de ser a da netlist (senão `Error`). Também exporta `GridRouter`, `layoutMetrics`
(fios, junções, comprimento, curvas, cruzamentos) e `bodyOverlaps`. O adaptador do FastSim é `assets/js/fastsim/netlist-diagram.js`
([FAST-SIM-TEXT.md](FAST-SIM-TEXT.md) seção 7).

**Método.** Colocação: camadas da esquerda para a direita; arestas = redes de sinal (driver → consumidores) e, em cada grupo físico, a árvore de busca em largura a partir de uma fonte. Ciclos são quebrados por DFS. Os componentes já posicionados e as redes inalteradas de `previous` são preservados. O roteador não altera o modelo físico para melhorar a geometria.

**Política de custos compartilhada (`routing-policy.js`).** A unidade é uma célula (10 px por padrão). A prioridade de roteamento é eixo mecânico, potência, térmico, sinal; empates são ordenados pelo vão. Para o FastSim, os pesos são multiplicados por 10 no GridRouter, cujo custo base por célula é 10. No Spice a mesma política classifica os nós apenas para o desenho: os terminais de controle continuam nós de tensão com `kind: electrical`. O importador Spice mantém as heurísticas de traçado dos fios de potência e compara o custo do fio e dos rótulos; usa os custos de curva/cruzamento da política no traçado dos sinais conhecidos. Nós mistos/desconhecidos ficam na classe potência, de forma conservadora.

| Custo por unidade | Mecânico | Potência | Térmico | Sinal | Interface física |
|---|---:|---:|---:|---:|---:|
| Comprimento | 1 | 1 | 1 | 1 | 1 |
| Curva de 90° | proibida | 4 | 3 | 2 | 2 |
| Retorno em U (avaliação global) | proibido | 12 | 8 | 5 | 5 |
| Proximidade de corpo/fio paralelo | 3 | 2 | 1 | 1 | 1 |
| Base de rede rotulada | proibida | 12 | 6 | 4 | 4 |
| Cada rótulo | proibido | 36 | 13 | 8 | 4 |

Cruzamentos: eixo com qualquer domínio e térmico com potência são proibidos; potência/potência = 12, potência/sinal = 8, térmico/térmico = 6, térmico/sinal = 5, sinal/sinal = 3. No GridRouter, a busca usa a classe dos segmentos já ocupados; eixos são reservados antes dos demais fios e não podem virar. O pós-processamento e a montagem final validam os novos fios; não modificam as redes manuais preservadas. Uma cadeia mecânica móvel que não couber na primeira disposição pode ser realocada em uma região livre; componentes explicitamente posicionados pelo usuário não são deslocados. Não se inserem engrenagens automaticamente. Só o eixo ligado a um componente de engrenagem (`gear: true` no descritor; no FastSim, o `gearbox`) pode ter curvas, o mínimo possível e só quando não há traçado reto; ele continua mecânico para o roteador e para a validação, e nenhum fio o cruza. Qualquer outro eixo é reto ou o desenho é recusado: três ou mais pinos numa rede sem engrenagem, por exemplo, pedem o segundo pino do mesmo eixo (`p2`) dos componentes que o têm, ou um `gearbox`.

**Fio versus rótulo:** compara o custo de uma árvore de fios e a base + custo por ocorrência + custo das ligações dos rótulos. O rótulo só vence quando a economia excede 10% do próprio custo, com margem mínima de três células. No GridRouter, os rótulos candidatos têm suas ligações roteadas em uma transação antes da escolha; tentativas rejeitadas são desfeitas. Redes publicadas por nome continuam exigindo seu nome, e GND não é um rótulo opcional. Sinais com um driver claro penalizam retrocesso horizontal em 0,5 por célula durante a busca. No Spice já se preservam segmentos próximos de um mesmo nó e rotulam-se somente clusters distantes; no FastSim, as variantes protegidas também tentam agrupar pinos próximos por distância Manhattan máxima de 120 px (potência) ou 160 px (sinais e térmico), com uma árvore local e um rótulo por grupo. O grupo do driver recebe Goto; os grupos de consumidores recebem From. Cada tentativa é transacional; se o agrupamento falhar, tenta-se novamente um rótulo por pino. Não há rótulos em eixos mecânicos.

**Orientação:** são comparados candidatos com e sem orientação geral, com custo por domínio, retornos em U e penalização dos rótulos; a orientação estritamente necessária para alinhar eixos tem prioridade mesmo sem a otimização geral. A busca automática possui limite de 20.000 expansões por ramo; alternativas/fallback são sujeitos à validação de cruzamento e alinhamento. `priority:false` preserva o comparador legado para benchmarks, não é o modo normal de uso. `layoutMetricsByClass` reporta comprimento, curvas, retornos em U, cruzamentos por par e rótulos por classe.

**Candidatos e reparo incremental de fios.** O FastSim compara um número fixo de candidatos determinísticos (`PROFILES` em `auto-layout.js`), todos sob a política por domínio: a ordem de roteamento, os cruzamentos proibidos, os eixos retos e sem rótulos valem em todos (o desenho que não consegue cumpri-las é recusado, ver *Diagnósticos*). `base` usa os custos da tabela acima. `guarded` (redes de até 32 componentes) reserva as células à frente de cada pino, não cruza perto de pinos e roteia primeiro as redes de saídas mais congestionadas. `legible`, `legibleWide` e `legibleWider` dão mais peso a curvas e cruzamentos em relação ao comprimento, rotulam cedo as redes de sinal que voltam ou passam de 420 px (525 px na potência) e afastam progressivamente os componentes (150/80, 180/100 e 240/140 px entre corpos); nas redes de potência, pinos próximos compartilham um rótulo quando o fio local não faz um U. Se nada há a posicionar, só `base` e `legible` são tentados. Acima de 32 componentes, só `base` e `legibleWider`, o perfil que vence nos exemplos grandes.

A escolha entre candidatos compara, nesta ordem, o que faz ler outro circuito (eixo aberto, pino sobre fio alheio, corpos sobrepostos, sobreposições e toques de fios, avisos) e, em empate, uma soma única (`LEGIBILITY`): fio através de corpo 500, cruzamento 300 (mais 150 perto de pino), retorno em U 200, curva 40, comprimento 2 por célula, rótulo 120 (potência), 100 (térmico) ou 80, e 300 por rede de três ou mais pinos cujo nome foi dado pelo usuário e ficaria sem rótulo (o nome se perderia ao gravar o texto). Os melhores (oito até 32 componentes, dois acima disso) passam pelo refinamento local, que não aceita aumento de nenhum defeito: até oito fios por rodada (duas rodadas), mantendo extremidades e junções, e até 16 rótulos/terras auxiliares de uma única ligação, deslocados ou girados, inclusive os que cruzam ou tocam outro fio. O fallback de pares evita pinos de outros terminais. Apenas fios e auxiliares novos podem ser reparados. O alinhamento de eixos também rejeita posições em que um corpo encosta no eixo. No Spice, quando o traçado quebra um critério obrigatório, as tentativas com maior espaçamento ligam por fio só os grupos a até `WIRE_MAX_DISTANCE`; o número de tentativas é fixo (oito até 30 componentes, quatro acima). Depois do reparo, fios que voltaram a correr juntos a partir de um pino recebem a junção onde se separam, e a partição dos pinos é conferida. Componentes com `@pos`, `@label` ou `@ground` no texto não são movidos nem girados.

**Série e paralelo (candidato opcional do roteador).** `findPassiveBranches` em `routing-topology.js` reconhece caminhos RLC maximais entre nós de fronteira usando a incidência de todos os terminais, sem inferir por nomes, posição ou ordem. Referências são fornecidas pelo adaptador; tomadas, dispositivos não RLC, passivos desabilitados ou em bypass interrompem uma série. Caminhos com os mesmos dois nós extremos são agrupados em paralelo. Anéis sem fronteira inequívoca e componentes com porta adicional declarada (conectada ou não) ficam fora da heurística. `passiveBranchSlots` calcula linhas horizontais com espaçamento entre pinos, compensando os offsets dos símbolos, e centraliza os ramos mais curtos. No roteador (`auto-layout.js`) isso é o perfil `branches`: cada grupo vai numa linha própria, um abaixo do outro, e o resto do circuito é posto em volta pela colocação incremental; o roteamento é o de sempre. O perfil é um candidato que compete com o desenho vencedor **só em desenho novo** (sem `previous`, sem posições, `orient` ligado, sem ponte de potência, até 100 componentes e dentro do orçamento de roteamento) e o substitui apenas se não acrescenta defeito e é estritamente melhor pelas mesmas medidas de qualidade (`stats.branchTrial` diz o que aconteceu). Posições do usuário, desenhos existentes, nomes, tetos e regras por domínio não mudam; a netlist e o solver também não. Há dois adaptadores, um por desenhista automático: o do FastSim (`auto-layout.js`, pinos `p/n`) e o do editor SPICE (`parseNetlistText` em `domains/analog-sync.js`, pinos `a/b`, nó `0` como referência), que semeia as mesmas linhas na colocação das peças sem posição e concorre com as variantes e com o candidato de pontes, só em desenho novo (sem `previousDoc`, sem linhas `@pos`/`@wire`/`@label`/`@ground`, até 60 peças, sem ponte; `branches: false` desliga). O candidato SPICE troca o desenho apenas se não quebra critério duro, não aumenta cruzamentos, curvas em U nem defeitos de ramificação e tem pontuação estritamente melhor. Nenhum dos dois altera a netlist, o texto ou o solver. No FastSim, em 60 circuitos gerados (fonte sobre 2 a 4 ramos de 1 a 3 peças) o candidato vence em 5, sem piorar nenhum (`scripts/compare-passive-branches.mjs`); no SPICE, nos mesmos 60 circuitos escritos como netlist, vence em 1 e não piora nenhum (a colocação já existente é muito boa nesses casos); nos 5, cruzamentos 2 → 1, curvas 36 → 25, rótulos 14 → 8, comprimento 8870 → 7690. Testes: `tests/editor-passive-branches.test.mjs` (reconhecimento e geometria), `tests/editor-passive-branch-layout.test.mjs` (FastSim: nunca pior, determinismo, posições explícitas, ida e volta, casos LC/LCL, tap, nomes e misto) e `tests/editor-spice-passive-branches.test.mjs` (SPICE: nunca pior, determinismo, ida e volta por `@pos`/`@wire`, `@pos` e `previousDoc` intocados, ramos em linhas próprias).

**Orçamento de busca.** O esforço é contado em células expandidas (`stats.expansions`), nunca em tempo: a mesma entrada dá sempre o mesmo desenho, byte a byte. Cada ramo expande até 20.000 células; depois de 4 milhões na chamada, até 2.000, e nenhum perfil novo é tentado. Um candidato sem defeitos, cruzamentos, retornos em U ou nomes de rede perdidos e com até quatro curvas encerra a busca. `node scripts/bench-auto-layout.mjs` mede p50/p95 com 20, 100 e 200 componentes; fica fora dos testes porque os tempos dependem da máquina.

**Nomes de rede e rótulos.** O nome lógico de uma rede e o seu desenho são separados. Um nome dado pelo usuário (`vin`, `vo`) fica no documento em `netNames: [{name, pin: 'C1.p'}]`, ancorado em um pino: a rede que tem o pino tem o nome (`computeNets` o devolve em `names`), com ou sem rótulo. O rótulo é só uma forma de mostrar o nome e o auto-layout o desenha onde ajuda a leitura (redes longas, que voltam ou cruzam); as demais redes mantêm o nome sem rótulo, sem ramificação e sem cruzamento a mais. Os nomes não têm limite de tamanho (qualquer identificador do texto) e a conversão entre o texto e o desenho nunca os perde: a netlist gerada do desenho usa `names` e os rótulos. Regras quando o documento muda (`settleNetNames`, a mesma para todo comando e para desfazer/refazer):
- renomear um componente leva as âncoras junto (`renameComponent`);
- apagar o componente ou o pino de uma âncora passa o nome para outro pino da mesma rede que continua em uma rede (o primeiro, na ordem das portas da rede); sem esse pino a rede acabou e o nome também, e a âncora é descartada, de modo que reusar o id depois não a traz de volta (`fromJSON` também descarta âncoras sem pino);
- um nome já ancorado em outro lugar não se repete; rede dividida: o nome fica com a parte que tem a âncora; redes unidas: a rede tem os dois nomes e o texto usa o da primeira âncora;
- cópias de componentes são componentes novos e não trazem nomes;
- editar só o nome no texto (com a mesma topologia e sem a seção `wires`) atualiza os nomes pelos pinos de cada rede, sem rotear de novo (`syncNetNames`): os rótulos da rede passam a ter o nome do texto e uma rede com nome automático fica sem nome. Com a seção `wires` ou topologia nova o desenho é refeito e o auto-layout só mantém um nome anterior se a netlist ainda o dá à rede daquele pino.

Métricas: `stats.namesLost` conta os nomes que nada no desenho guarda (perda de verdade; o aviso `net-names-lost` é o mesmo conjunto) e `stats.namesUnshown`, as redes nomeadas de três pinos ou mais sem rótulo (o nome está guardado, só não aparece; é o que a escolha do desenho pondera). Uma âncora cujo pino foi apagado não nomeia nada; uma rede sem fio não existe, então também não tem nome.

**Diagnósticos.** `autoLayout` devolve `diagnostics: [{code, severity, params}]`, e os avisos também aparecem como texto em `warnings`. A interface traduz pelo código (`layout.<code>` em `experiments/fast-sim/locales.json`).

| Código | Gravidade | Quando |
|---|---|---|
| `shaft-impossible` | erro | eixo sem engrenagem que não pode ser reto: pinos fora de alinhamento, ou três ou mais pinos |
| `domain-impossible` | erro | nenhum candidato respeita os cruzamentos proibidos (componentes fixos cercam um pino, por exemplo). Nos dois casos, `autoLayout` e `buildDiagram` devolvem, só para inspeção, o desenho com menos violações (`stats.domainViolations`, com redes e componentes); ele **nunca é instalado** |
| `layout-failed` | erro | `mergeTextIntoModel`: nenhum desenho pôde ser montado |
| `contact` | erro | `mergeTextIntoModel`: um componente movido pelo texto encostaria em pinos ou fios de outro e mudaria as ligações |
| `irregular-drawing` | aviso | o desenho já tinha um cruzamento proibido ou um eixo torto (arquivo antigo): fica como está, com as redes e os componentes listados |
| `net-names-lost` | informação | redes desenhadas nesta chamada cujo nome, dado pelo usuário, nem um rótulo nem `netNames` guardam. Uma netlist gerada do desenho usa nomes automáticos nelas |

Só falhas de um desenho (`LayoutError`: `domain-geometry`, `connectivity`, `routing`, `placement`, `bundles`) descartam um candidato, no `autoLayout` e nas novas tentativas do adaptador do FastSim (roteador `pair`, pinos convencionais); qualquer outra exceção é repassada. `stats.domainViolations` e `stats.expansions` são preenchidos em todos os caminhos, inclusive com `priority:false`.

**Regras por domínio nas edições.** Valem as mesmas regras ao mudar um desenho, e só o que a mudança traz de novo é recusado: as violações do desenho anterior e do novo são comparadas pelo tipo e pelos pinos das redes (`drawingViolations`, `newViolations`). Duas redes que já se cruzavam podem continuar se cruzando, ali ou em outro ponto, mas não mais vezes; um encontro em vértice ou junção conta uma vez.

| Situação | O que acontece |
|---|---|
| Roteamento automático | nunca gera cruzamento proibido nem eixo torto sem engrenagem; sem traçado válido, o desenho é recusado |
| Componente movido pelo texto | os fios dele são traçados de novo e os demais ficam. Se o texto tem a seção `wires`, o traçado novo é escrito nas linhas desses fios (`writeDrawnWires`) |
| Componente movido, girado ou espelhado no Canvas | os fios acompanham. Ao soltar, se surgir violação nova, só os fios dela são traçados de novo, no mesmo passo de desfazer |
| Componente inserido, colado ou duplicado; giro de 45° ou chanfro de fio SEP | passam pela mesma validação: fios com violação nova são traçados de novo; sem traçado válido, a inserção/colagem/giro inteira é desfeita (seleção anterior mantida, sem passo de desfazer nem de refazer) |
| Falha inesperada da validação (exceção) | a edição não é aceita por omissão: é desfeita, com mensagem traduzida (`layout.settleFailed` para falha de layout, `layout.settleError` para erro de programação) e o detalhe técnico no console e no registro (`assets/js/fastsim/settle-edit.js`; teste `tests/fastsim-settle-edit.test.mjs`) |
| Fio desenhado ou remodelado à mão sobre um eixo, ou entre potência e térmico | traçado de novo em volta; sem caminho, a edição é desfeita |
| Segmento, vértice ou junção de um eixo arrastado para fora da reta | a edição é desfeita; só o eixo ligado a um `gearbox` aceita curvas |
| Reroteamento impossível | fica o último desenho válido, com o motivo na linha de estado e no console (Canvas) ou na aba Texto e no console (texto). A edição recusada no Canvas não deixa passo de desfazer nem de refazer |
| Potência com térmico | os rótulos de rede são tentados antes da recusa |
| Desenho antigo irregular | abre como está, com o aviso `irregular-drawing`; continua editável |

O núcleo é `settleDrawing` (`rerouteWires` traça de novo só os fios pedidos; outro fio entra só quando não há caminho sem isso). A ligação elétrica do resultado é comparada com a de antes. Nos `.evlm`, as edições feitas no Canvas chegam ao texto com `moves: 'keep'`: não são traçadas outra vez.

**Desenho recusado.** Com um diagnóstico de gravidade `erro`, `mergeTextIntoModel` não instala desenho: devolve a netlist, que é válida, sem diagrama (`mode: 'netlist'`, `layout.refused`), e não altera o modelo recebido. Na interface do FastSim:

- **Já há um desenho no Canvas:** ele, a netlist e o documento anteriores continuam. O texto fica na aba Texto, como digitado, com o erro na linha do primeiro componente envolvido e também no console, como erro. Simular usa a netlist desse texto e avisa que o diagrama mostrado é o anterior; o ponto de operação e o RMS são decididos pelas regiões do texto que vai rodar (inclusive as dos submodelos), não pelas do Canvas, e, como dependem do desenho, pedem que as posições sejam corrigidas. Cenários, widgets e comandos gravados na tela são do modelo anterior: os cenários não rodam, com o motivo, e essa simulação não vira resultado de cenário. O texto aplicado pertence à aba do projeto: volta com ela, e uma edição o invalida até aplicar de novo. Salvar grava os bytes da aba Texto e não toca no documento do desenho, no histórico nem nos fios.
- **Primeira carga, sem desenho anterior:** o modelo abre em modo netlist, com o Canvas vazio, o mesmo erro e a simulação disponível. É o mais seguro: não mostra um cruzamento proibido como se fosse válido e não perde o arquivo.

**Posicionamento por topologia (candidato experimental).** Na ausência de leiaute anterior ou posições explícitas, o FastSim reconhece braços de pontes H e trifásicas, incluindo retificadores, exclusivamente pela conectividade dos terminais de potência. Alinha os semicondutores de cada braço, reserva corredores para os barramentos CC e fases, aproxima os passivos em paralelo, reserva uma região de saída à direita das pontes retificadoras ou de um inversor simples (seguindo filtros, cargas e eixos sem propagar pela referência), tenta separar os circuitos de controle e posiciona o transformador entre duas pontes H relacionadas. Para duas pontes retificadoras em série, compara a disposição empilhada e lado a lado quando necessário. O candidato só substitui o resultado convencional se melhorar a função de qualidade sem introduzir defeitos geométricos adicionais; um candidato inválido é descartado. O Spice usa o mesmo reconhecimento, com os identificadores de portas próprios do domínio, e experimenta a colocação alinhada e a separação das cargas RLC de uma ponte simples em importações novas pequenas (até 60 componentes), sem alterar a natureza elétrica dos nós. Nenhum dos dois altera diagramas manuais ou a conectividade. Esta heurística não é uma garantia de leiaute ótimo nem se aplica a todas as topologias.

*Desenho usual das pontes.* Em duas montagens o modelo também define os fios, como polilinhas entregues ao `GridRouter` antes das demais redes (`routeNet(..., seed)`); se uma polilinha não estiver livre, a rede é roteada normalmente. **Retificadores em série:** pontes empilhadas, transformador trifásico à esquerda, uma faixa horizontal por fase no vão entre os semicondutores, a 30 px uma da outra, com a primeira fase no primeiro braço, e barramento comum entre as pontes. A segunda fase cruza um braço e a terceira cruza dois: 3 cruzamentos por ponte, inevitáveis sem rótulos (o circuito contém K3,3), todos com salto e longe de pinos. **Ponte H dupla com transformador:** a ponte com a fonte CC fica à esquerda; cada terminal do transformador tem sua faixa, com os sensores em série na própria faixa e o de tensão entre as duas. O fio do braço distante cruza o braço próximo: 1 cruzamento por ponte. Nos dois casos o barramento superior continua para a direita com a carga pendurada nele, os snubbers ligam-se junto ao seu dispositivo e não há rótulos de potência. Os tetos desses exemplos em `tests/editor-wire-quality.test.mjs` são os números desse desenho.

**Finalização dos medidores e rótulos.** Os medidores em série reservam seu lugar no circuito principal, mas a orientação definitiva é revista depois dos fios; rótulos são escolhidos entre rotações e posições sem sobreposição ao corpo de um fio já existente, inclusive fios da mesma rede. O passe final tenta girar ou deslocar somente rótulos e medidores automáticos que ainda interceptam fios, mantendo as outras posições e a partição elétrica. Só aceita reparos que removam a interseção sem adicionar defeitos. Se não houver solução admissível, conserva o candidato anterior (ainda uma limitação experimental; no FastSim o contador `lateBodyHits` registra as ocorrências restantes).

**Limites e validação da proposta:** a política não refaz desenhos manuais nem altera o formato EEVL ou a netlist. Ainda requer calibrar as penalizações e a estratégia de posicionamento em diagramas complexos, em especial preservar as regras de legibilidade existentes (corpos, pinos, junções, número de curvas), validar visualmente no navegador e aprimorar a colocação por topologia (barramentos, simetria, conversores multidomínio) e a escolha de grupos híbridos em redes complexas. A nova política é candidata experimental; não se devem aumentar os limites dos testes de legibilidade simplesmente para aprovar o novo roteador.

**Reuso (inventário e decisão).** `schematic/layout.js` (`layoutElectrical`, vendor `layoutSchematic`): só R/L/C/V/I/D de dois terminais, lança nos demais tipos;
não serve a blocos de sinal nem multiportas. `schematic/routing.js` (`routePair`/`routeNets`): A* em grade de visibilidade, par a par, sem cruzar nenhum outro fio,
`null` na falha, sem junções. `view/wire-route.js` (`routeOrthogonal`): candidatos reto/L/Z com A* de reserva, cruza outros fios, par a par. O roteador do gerador de
exemplos (`scripts/build-fastsim-examples.mjs`: A* em células de 10 px, penalidades de curva/cruzamento/proximidade, uma árvore por rede, junções nas ramificações,
cruzamentos só perpendiculares em fio simples) é o único que lida com redes multipino e produz junções; foi **movido** para `GridRouter` (o gerador o importa e os
JSON dos exemplos ficam byte a byte idênticos, `--check`). Padrão `router:'grid'`; `router:'pair'` liga os pinos de cada rede par a par com `routeOrthogonal` (reuso do
roteador do editor). Métricas históricas anteriores à política por domínio (exemplos reconstruídos só da netlist, sem layout):

| caso | roteador | comp. total | curvas | cruzamentos | tempo |
|---|---|---|---|---|---|
| inverter-motor (97 comp.) | grid | 6730 | 49 | 1 | 254 ms |
| inverter-motor | pair | 6820 | 43 | 5 | 190 ms |
| buck-submodel (20) | grid | 2020 | 17 | 1 | 47 ms |
| buck-submodel | pair | 1942 | 18 | 3 | 28 ms |
| 25 netlists aleatórias | grid | 26200 | 223 | 1 | |
| 25 netlists aleatórias | pair | 25998 | 254 | 12 | |

Ambos preservam a conectividade e não sobrepõem corpos; `grid` cruza muito menos (o `pair` admite cruzamentos) e gera junções, `pair` é um pouco mais rápido e
curto. Limitações: sem otimização global de cruzamentos de colocação (heurística de baricentro); redes mecânicas longas não têm rótulo; pinos fora da grade de 10
(`thyristor.g`) são ligados por um trecho extra ao longo da borda.

### Posicionamento hierárquico por domínio (proposta)

**Primeira etapa experimental (FastSim).** O adaptador aceita
`buildDiagram({model, hierarchy: true})` para modelos sem geometria explícita.
O perfil `hierarchy` é uma tentativa adicional, limitada a 100 peças e ao
orçamento de busca existente, após os perfis convencionais. Classifica widgets
pelo adaptador, demais peças pelas portas, incluindo máquinas como interfaces.
Aplica o posicionador em camadas por grupo, compacta as faixas presentes e
reutiliza orientação, alinhamento de eixos, geração de rótulos e roteamento.
A planta física fica acima do controle e os widgets ficam na última faixa,
com comandos à esquerda e resultados à direita. Faixas ausentes são omitidas.
A ordem é medida pelo número de pares de centros de corpos fora da ordem
vertical/horizontal preferida. Uma tentativa só vence se reduzir essa medida
sem piorar a avaliação existente, defeitos, cruzamentos, curvas, retornos ou
nomes perdidos; também compara as partições completas dos pinos e os nomes
originais do desenho vencedor convencional, incluindo os nomes lógicos guardados em `netNames`
e os apresentados visualmente. `stats.hierarchyTrial`
registra o resultado (`selected`, `rejected` com as medidas que barraram o candidato,
`skipped: 'ordered'` quando o desenho convencional já tem penalidade 0 e o candidato nem é roteado).
Baseline e candidato passam pela mesma finalização (medidores, rótulos) antes de serem comparados,
e cada medida é protegida individualmente: ordem, partição de pinos, nomes originais, nomes perdidos
(nenhum novo nome perdido) e nomes não exibidos, vetor de defeitos, cruzamentos,
curvas, retornos em U, nomes perdidos, corpos atravessados na finalização e avaliação.
Widgets (botões, mostradores, medidores, osciloscópios) ficam sempre em 0°, sem espelho: o perfil
não os gira, pois leitura na vertical vale mais do que um rótulo a menos. Política de rótulos por classe
(`hierarchyStatChecks`): potência e térmica não podem aumentar, mecânica nunca ganha rótulos, e os de
interface (até `HIERARCHY_INTERFACE_LABELS`, 2) e de sinal (até `HIERARCHY_SIGNAL_LABELS`, 4) podem crescer
quando isso melhora a organização; os limites são desta etapa experimental, não do algoritmo. Cada medida (defeitos, cruzamentos, curvas, retornos em U, nomes perdidos,
sobreposições, toques, pontos soltos, corpos atravessados na finalização, avaliação e cada classe de
rótulo) rejeita o candidato por conta própria, com testes negativos para cada uma. Um candidato que já falha
na partição de pinos, nos nomes apresentados ou em nomes perdidos é descartado antes do reparo local e do
tardio (`droppedEarly`, `rejected: ['soundness']`), pois nenhum dos dois devolve nome nem muda a partição.
Benchmark histórico da primeira disposição (widgets no topo; 31 exemplos de `experiments/fast-sim/examples`, sem geometria, 5 repetições, mediana/p95 em ms,
convencional → hierarquia): 9 tentativas, 1 selecionada (buck-live), 2 puladas por já estarem ordenadas
(dab-battery e rectifier-12-pulse-scr, sem roteamento extra), 20 sem tentativa (sem grupos distintos ou com
`group`); resultado idêntico entre repetições em todos (determinismo) e desenho idêntico ao convencional
em todos menos o buck-live. Expansões agregadas 6.259.932 → 6.842.820 (+9,3%). Maiores custos:
synchronous-generators 1673/1737 → 2070/2137 (583.656 → 849.445 expansões), inverter-motor-live
3137/3322 → 3583/4170, buck-submodel 721/775 → 785/873; os demais ficam dentro de ~10%. Recusas:
soundness (buck-submodel, inverter-motor-live, pv-generator*, synchronous-generators), defeitos/curvas/
avaliação (rl-pi), defeitos/curvas/sobreposições/avaliação/rótulos de sinal (widgets-xy). Naquele benchmark, antes da #1031, os nomes `vin, vo` do buck-live
se perdiam no desenho convencional; a #1031 os preserva em `netNames`, sem exigir rótulo gráfico.
Compacidade da faixa de resultados (mantida na nova posição inferior): os instrumentos de resultado são distribuídos em uma grade quase
quadrada (`ceil(sqrt(n))` colunas, espaçamento de 100), na ordem de leitura, em vez de uma coluna alta. No
buck-live (5 instrumentos, 3 colunas) a extensão entre os centros de componentes cai de 1150×1800 para
1150×1400 e a avaliação, as curvas (7) e as demais guardas não mudam. A regra vale para qualquer modelo
com instrumentos de resultado. Espaçamentos menores (40 a 60) e duas colunas com espaçamento 100 foram
recusados pelas guardas (11 ou 9 curvas, avaliação 2244 a 2394), por isso o espaçamento é 100. Os
controles continuam em uma coluna à esquerda. Na mudança para a faixa inferior,
no buck-live sem geometria, a ordem atual melhora de 44 para 0, os cruzamentos
continuam em 0, as curvas caem de 9 (convencional) para 5 (hierarquia) e os
rótulos passam de 12 para 15 (interface +1, sinal +2). Limitações: os tempos são de uma máquina e de uma sessão de Node (não de navegador) e não há validação
visual no editor, exigida antes de ativar o perfil por padrão. O padrão de produção permanece inalterado nesta etapa.
Regiões SEP, modelos agrupados/unifilares, fiação e posições explícitas não
são reorganizados. A integração de regiões SEP e de templates de ponte dentro
das faixas, a colocação tardia especializada de medidores/widgets e a validação
visual e em escala ficam para as próximas etapas.

**Segunda tentativa experimental: interfaces físicas.** Quando a primeira disposição em faixas é
recusada, e somente se houver uma rede física não de referência ligando grupos diferentes
(potência, interface eletromecânica, mecânica ou térmica), pode ser tentada uma disposição
alinhada aos pinos das interfaces. O limite de 100 componentes, a disponibilidade do orçamento
de busca existente e a ausência de posições/fiação explícitas, agrupamentos e regiões SEP
continuam obrigatórios. Não há segunda tentativa quando a hierarquia original já venceu.
O alinhamento desloca faixas inteiras sem modificar o posicionamento interno: máquinas em
direção aos terminais de potência (vertical), mecânica em direção aos eixos (vertical),
térmica em direção às portas de dissipação (horizontal), e controle em direção às portas de sinal
da planta (horizontal). Cada rede não de referência contribui uma diferença entre as médias das
coordenadas dos pinos dos dois grupos; a mediana das diferenças é limitada a 240 px em cada
sentido, respeitando a margem superior/esquerda e a grade. As faixas seguintes são empacotadas
pelos novos limites dos corpos. Orientação, alinhamento de eixos e roteamento continuam
nas rotinas existentes. O candidato passa pelas mesmas guardas individuais do convencional,
incluindo partições, nomes lógicos por pino (também a precedência na impressão),
rótulos visíveis e por classe, defeitos, métricas e diminuição estrita da penalidade de ordem.
A âncora pode mudar de pino dentro da mesma rede; trocar nomes entre redes, perder um nome
ou adicionar um alias em outra partição reprova a tentativa. Uma rejeição preserva o desenho convencional. `hierarchyTrial.interfaceTrial`
expõe a decisão adicional; se esta vencer, `originalTrial` guarda a primeira tentativa.

Validação dirigida (Node, modelo de ensaio de máquina CC, inércia, medidor de velocidade,
torque comandado e mostrador): penalidade 5 → 0, comprimento total 740 → 490 px,
0 cruzamentos, 0 curvas e 4 rótulos de interface em ambos. A tentativa original foi recusada
por curvas/avaliação; a alinhada foi aceita. No ensaio térmico com MOSFET e dissipador
a tentativa alinhada ainda foi recusada pelas guardas de rótulos térmicos, sem trocar o
convencional. Os exemplos maiores de inversor/motor e geradores síncronos também ainda
recusaram a tentativa adicional (geometria ou nomes/partições); eles não constituem evidência
de melhoria visual. A validação no navegador e o benchmark completo continuam pendentes.

**Planejamento posterior às PRs #1008 e #1021 (restante da proposta).**
Antes do roteamento fino, experimentar um candidato de colocação global em faixas
preferenciais, sem impor um modelo de página ou criar objetos de região. A ordem
de leitura desejada, de cima para baixo, é:

```text
┌────────────────────────────────────────────────┐
│ Regiões SEP (representação unifilar)            │
├────────────────────────────────┬───────────────┤
│ Eletrônica de potência         │               │
│                                │ Mecânica      │
├────────────────────────────────┤               │
│ Térmica                        │               │
├────────────────────────────────┴───────────────┤
│ Controle e processamento de sinais  →          │
├───────────────────────┬────────────────────────┤
│ Widgets de controle   │ Widgets de resultados  │
└───────────────────────┴────────────────────────┘
```

As faixas e colunas são referências de colocação, não caixas visíveis, nem
restrições absolutas de coordenadas. Omitir domínios ausentes e compactar os
grupos sem prejudicar a legibilidade. Em circuitos pequenos ou topologias em que
essa disposição não faz sentido, manter a solução convencional como candidata.

| Grupo | Preferência de colocação |
|---|---|
| Widgets de controle | Faixa inferior, abaixo do controle, à esquerda: sliders, entradas numéricas, chaves, botões e, quando disponíveis, controles giratórios. |
| Widgets de resultados | Na mesma faixa, à direita: mostradores, LEDs, osciloscópios, gráficos e demais indicadores, conforme disponíveis. |
| Regiões SEP | Faixa superior. Distribuir regiões já declaradas preferencialmente lado a lado; preservar agrupamentos, barramentos, representação e associação explícita dos membros. |
| Eletrônica de potência e demais redes elétricas convencionais | Abaixo das regiões SEP; fluxo preferencial da fonte/conversor para a carga, da esquerda para a direita. Separar carga e semicondutores de uma ponte, sem colocar a carga no meio das chaves. |
| Mecânica | À direita da eletrônica de potência e da térmica; eixos preferencialmente horizontais, retilíneos quando não ligados à engrenagem, sem rótulos ou cruzamentos proibidos. |
| Térmica | Abaixo da eletrônica de potência, próxima aos componentes dissipadores, à esquerda da faixa mecânica quando ambas existirem. |
| Controle | Abaixo da planta, acima dos widgets; entradas e processamento das referências à esquerda, saídas à direita, caminhos de realimentação organizados sem inverter o fluxo principal desnecessariamente. |

**Região SEP** significa especificamente o objeto de região unifilar definido
pelo usuário, não a categoria de componentes de sistemas elétricos. O algoritmo
não criará regiões SEP nem modificará as associações de membros por proximidade
ou por posição. Os conversores e interfaces entre a região e o restante do
circuito devem preferencialmente ficar próximos à borda inferior da região,
respeitando a associação existente; máquinas elétricas ficam na interface
elétrico-mecânica, e componentes que transferem calor na interface térmica.
Esses elementos devem servir de âncoras da colocação, não ser duplicados.

**Sequência proposta.**
1. Classificar as peças e redes pela semântica de suas portas e pelo papel no
   sistema (incluindo a associação SEP explícita), não apenas pelo nome do símbolo
   ou pelo tipo de grandeza. No Spice todos os nós são tensões; distinguir a
   função de controle/sinal apenas quando a informação semântica existir, sem
   alterar a natureza elétrica do nó. Aplicar somente os grupos disponíveis em
   cada editor; não pressupor SEP, mecânica ou térmica no Spice.
2. Reservar as faixas necessárias e posicionar as regiões SEP, interfaces e
   componentes principais respeitando eixos, pontes, ramos série/paralelo e
   futuras heurísticas de barramentos, referências, filtros e trifásicos.
   Agrupar redes relacionadas, mantendo cargas fora dos braços das pontes.
3. Posicionar em seguida o controle; reservar antecipadamente o espaço para
   widgets e medidores. Medidores cuja posição é imposta pela ligação em série
   devem ter seu local reservado no circuito, sem interromper ou mudar a rede.
4. Finalizar widgets, medidores e rótulos por último, com posição e orientação
   compatíveis com os fios de cada candidato. Favorecer labels de sinais entre
   widgets, controle e planta quando reduzirem fios longos; preservar a conexão
   física elétrica sempre que legível. Não pôr corpos de labels ou medidores
   sobre fios; tentar rotação/deslocamento com nova verificação geométrica.
5. Traçar e, se necessário, refinar localmente o candidato; compará-lo com os
   perfis atuais. Se a colocação por faixas não for vantajosa, manter o melhor
   candidato admissível. Não aumentar pesos/tetos existentes para fazê-la vencer.

**Invariantes e avaliação.** A ordem visual é subordinada à geometria obrigatória:
sem novos cruzamentos mecânicos, sem novos cruzamentos térmico/potência,
sem rótulos mecânicos, eixos retilíneos salvo engrenagem, sem contato com pinos
alheios ou alterações de conectividade. Usar rótulos de rede para separar
potência/térmico quando necessário, mantendo a política vigente de custos
(elétrica mais penalizada, térmica intermediária, sinal menos penalizado).
Experimentar apenas em desenhos novos sem geometria explícita; não reorganizar
diagramas manuais, nem substituir posições, nomes, valores, terminais, membros
SEP ou a semântica da netlist. Reusar a infraestrutura compartilhada com
adaptadores dos simuladores.

A aceitação requer comparar a partição de **todos** os terminais com a netlist
original (inclusive redes de um terminal, referências e nomes requeridos), ida
e volta texto/Canvas, determinismo, regras de domínio, defeitos, cruzamentos,
curvas, comprimento, rótulos e área ocupada. Medir também aderência às faixas,
proximidade das interfaces e ordenação de sinais, sem transformar preferências
em restrições obrigatórias. Incluir exemplos de SEP com conversor, inversor
com máquina e carga mecânica, dissipação térmica, controle com realimentação e
widgets; também modelos sem alguns domínios, redes nomeadas, múltiplas regiões e
modelos convencionais do Spice. Comparar antes/depois no navegador, com capturas
representativas, e medir p50/p95 em tamanhos crescentes dentro do orçamento
determinístico de busca. Não declarar a proposta validada antes desses ensaios.

### Acabamento do roteamento e pendências (planejamento)

Após a #1021, manter entregas separadas e revisáveis:
- Auditar exemplos FastSim/SPICE para distinguir pontas livres intencionais de
  trechos órfãos, ramificações redundantes e rótulos de rede duplicados.
  Preferir continuidade elétrica quando houver caminho curto admissível,
  preservando nomes, referências e conexões remotas. Não ligar por proximidade
  nem eliminar fios intencionais; corrigir geometria gravada de exemplos apenas
  mediante revisão individual e comparação de netlist/metadados.
- Ampliar regressões de série/paralelo: partição completa incluindo singletons,
  semântica SPICE com `keepNodeNames`, grupos múltiplos, portas de controle,
  nomes de rede e inspeção visual SPICE. Testar colagem recusada seguida de
  nova colagem e separação potência/térmico. Investigar a retenção de efeitos
  persistentes de gestos de arraste, setas, giro 90° e espelhamento, sem impedir
  a prévia visual. São pendências registradas na #1021, não funcionalidades prontas.
- Avançar em redução série/paralelo recursiva, barramentos/referências/retornos,
  filtros LC/LCL, conversores e trifásicos; evoluir o posicionamento de controle
  e realimentação e o desempenho em diagramas grandes. Cada novo perfil deve
  concorrer com os anteriores sem regredir os critérios já estabelecidos.

### Regeneração de desenvolvimento (implementada na PR de regeneração)

`assets/js/editor/layout-regeneration.js` reúne as verificações compartilhadas (partição dos pinos, diferenças de conectividade e nomes, veredito do perfil efetivo) e
`assets/js/fastsim/layout-regeneration.js` o adaptador do FastSim; o Spice pode reutilizar as primeiras com sua própria extração. O comportamento, as recusas e os limites
estão em [docs/FAST-SIM-TEXT.md](FAST-SIM-TEXT.md) (“Regenerar layout / comparar perfis”). O planejamento das etapas seguintes está na PR #1035.

### Escada de conversores CC-CC (perfil hierárquico experimental)

`findDcDcConverters` (`assets/js/editor/routing-topology.js`) lê o circuito como uma **escada**: uma cadeia série da rede da fonte até a saída e ramos em derivação
das redes da cadeia até a referência. O reconhecimento é pela conectividade e pela função (polaridade do diodo e da chave, posição do indutor), nunca por nomes, ids,
ordem de declaração ou nome do exemplo:
- **buck** (chave e depois indutor; diodo de roda livre ou chave síncrona em derivação no nó comutado), **boost** (indutor e depois diodo ou chave síncrona em série; a chave é a derivação),
  **buck-boost inversor** (chave em série, indutor em derivação, diodo invertido para a saída). Filtros LC de entrada/saída, cargas adicionais (ramos de duas peças, como R + chave),
  amperímetros em série (também dentro de um ramo) e voltímetros em derivação ficam na escada. Medidores em série não participam da classificação, mas mantêm seu lugar na cadeia.
- Não reconhece (e a PR não declara suporte): conversores com transformador, dois estágios ambíguos, ramificações que não chegam à referência, fontes adicionais, peças desconhecidas nas
  redes de potência, buck-boost não inversor de quatro chaves. Nesses casos nada muda.

`planConverterLadder` e `ladderWires` (`assets/js/editor/routing-converters.js`) pedem a geometria aos símbolos por callbacks (compartilhável com o Spice): fonte à esquerda, cadeia
horizontal em ordem de fluxo, derivações verticais (diodo com o catodo para cima, capacitor e cargas em colunas paralelas) e **um trilho de retorno** abaixo, com um único símbolo de terra.
`converterRelations` mede, nos pinos e corpos do desenho pronto, oito relações (série horizontal, fluxo da esquerda para a direita, derivações verticais abaixo da linha, fonte à esquerda,
saída à direita, retorno abaixo, nó comutado entre as peças do núcleo, controle e mostradores abaixo da potência) e `converterWireRelations` mede sete nos **fios** (uma só rede de
retorno, trilho de retorno contínuo e não acima dos pinos da escada, um único símbolo de referência, troncos contínuos ao longo da cadeia, derivações ligadas aos troncos, nenhum rótulo em qualquer rede que toque um pino da escada ou uma derivação); o controle abaixo do retorno entra na pontuação: 15 relações no total. O retorno é a rede para onde
volta a fonte; ramos que terminam em outra referência, sondas no retorno ou dentro de um ramo e referências de outro domínio não são reconhecidos.
**Variante não inversora.** Um meio buck (chave, indutor, com roda livre no primeiro nó) e um meio boost (indutor, chave ou diodo, com chave ativa no segundo nó) que compartilham **o mesmo indutor em série** formam um conversor só, `buck-boost-noninverting` (`core.inductor` diz qual; `core.groups` traz as duas células: a de roda livre entre a chave de entrada e L e a ativa entre L e o elemento de saída). A relação `switched-node-between-core` exige, **para cada célula**, uma coluna de derivação entre as duas peças **dela**: uma célula não vale pela outra. Variantes testadas: três chaves e um diodo, quatro chaves, duas chaves e dois diodos; um diodo invertido ou dois estágios com indutores diferentes não são unidos. A escada pode ser recusada por solidez quando um nome de sinal (por exemplo o da porta de uma chave) ficaria sobre um fio direto sem rótulo; nesse caso o hierárquico genérico concorre e `converter.ladderRejected` registra o motivo. Conversores em submodelos e de várias células (entrelaçados) continuam sem reconhecimento.

**Seleção.** Só no perfil hierárquico (`hierarchy: true`, `?devLayout`), dentro da banda de potência, e somente depois das guardas de conectividade, partição, identidade lógica dos nomes
e domínio. O tratamento de escada só vale para um desenho que cumpre **todas** as 15 relações (posições e fios); se alguma falha, o candidato é o hierárquico genérico, sem franquia nenhuma
(`converter.refused` diz quais). Uma única função decide o fallback: `evaluateHierarchy` avalia **um** candidato (escada ou genérico) e `tryHierarchy` chama o genérico **uma só vez** quando a escada não foi desenhada, falhou nas relações, na solidez, nas métricas ou nas guardas, e só se o orçamento de expansões da chamada (`ROUTING_BUDGET`) ainda não foi gasto (`genericSkipped: 'budget'` caso contrário). O motivo da escada fica em `converter.ladderRejected`/`ladderFailure`/`ladderRefused`, o do genérico em `genericRejected`, e `attempts` conta as tentativas (1 ou 2). O candidato é escolhido se melhora as relações da escada e cada medida continua protegida por si (defeitos, cruzamentos, retornos em U, nomes perdidos, rótulos por classe).
O que a escada custa por construção é contabilizado, não perdoado: os rótulos de sinal e de interface que a política das bandas já permite (`labels:signal` +4, `labels:interface` +2)
e o **quadro** do desenho (curvas e comprimento dos fios das redes de potência do conversor, **medidos** no desenho final e também no de base, só na rede de retorno, pelo menor entre o medido e o ideal de 2 cantos + vão + descidas até um trilho a no máximo `RETURN_MARGIN` = 8 células abaixo do pino mais baixo da escada — a altura que o candidato escolheu não aumenta o desconto —, `converter.frame`) e uma curva por rótulo de
sinal/interface acrescentado saem da soma ponderada e das curvas; o que não é quadro é comparado como é; `namesLost` continua estrito e a comparação de rótulos visíveis
(`namesUnshown`) deixa de ser exigida só para os nomes das redes de potência do conversor (um fio contínuo os carrega); todo nome de sinal continua tendo de aparecer. O perfil convencional, o Spice e desenhos com posições, fios ou
desenho anterior não mudam. O relatório do ensaio de perfis (`hierarchyTrial.converter`) traz o tipo, as relações antes/depois e as que falharam.

Capturas (buck-live publicado, hierárquico antes e depois, variantes): `docs/img/canvas-late/pr2-*.png`.

### Colocação tardia de widgets (perfil hierárquico experimental)


**Custo e âncora.** `arrange` é linear: uma passagem para o pino-âncora de cada widget, uma para largura e extremos de pino por coluna, uma para as linhas (mais a ordenação por leitura, com o id como desempate). A âncora é a primeira porta de sinal **ligada** (na ordem de declaração; o id desempata), então um widget de várias entradas (XY, osciloscópio) é alinhado por essa e as demais mantêm seus deslocamentos. Medição (pipeline completo, buck-live estendido, mediana de 7 execuções): 0 extras 567 ms, 2+2 620 ms, 6+4 397 ms, 10+8 529 ms; o tempo total não cresce com o painel. Teste de painel cheio: 8 comandos (4 tipos, ids longos; um deles ligado ao XY), 10 resultados incluindo um XY de duas entradas com a primeira desligada, corpos reais (`boxOf`) sem sobreposição, tudo abaixo da faixa de controle, comandos à esquerda dos resultados, sem rotação nem espelho; mais um teste com nomes de **rede** longos (o nome exato da rede da entrada `y` do XY em todos os rótulos dela; a entrada `x` é uma rede de um pino, sem rótulo; zero colisões dos rótulos com os corpos dos widgets, entre si e com as zonas de texto dos demais componentes, com controle negativo). O tempo medido é do pipeline completo — não prova o custo isolado da etapa; a medição por fase está na #1041.

**Ordem funcional.** Os membros de cada grupo são ordenados pelas **partes que ligam**, achadas por conectividade (nunca pelo nome): um comando, pela parte que ele **aciona** (entrada de sinal de uma peça que não é widget na mesma rede); um resultado, pela parte que ele **lê** (saída de sinal). A chave é a banda da parte (na ordem em que as bandas são dispostas: potência, interface, térmico, mecânico, controle, sinal) e depois a posição de leitura dentro da banda; um widget de várias entradas toma a mais cedo; o que não tem peça de direção **complementar** nas suas redes (rede de um pino, só outros widgets, um resultado ao lado de entradas apenas, pino genérico) **não tem chave** — nenhuma origem ou destino é inferido por mera incidência — e mantém a ordem de leitura depois dos que têm, com o id como último desempate. `widgetOrderKeys` (exportada) calcula as chaves em uma passagem por rede (as menores chaves de quem lê e de quem aciona, lidas por cada pino de widget): O(pinos + widgets), testada com uma rede de 20 000 pinos além do tempo do pipeline. Ex.: o buck-live declara o botão de razão cíclica `KD` (aciona o PWM, na banda de controle) antes do comando `SX` (aciona o gate da chave de potência): agora `SX` fica acima de `KD`. Medido contra a main nos 31 exemplos do catálogo: as métricas dos desenhos (fios, curvas, cruzamentos, comprimento) são idênticas em ambos os perfis; `widgets-xy` continua recusado (ganhou o motivo `metrics` junto de `quality` e `labels:signal`, e segue convencional). Testes: `buck-live` ordenado por destino (com a direção dos pinos conferida) e as chaves isoladas (comando por destino, resultados em ordem oposta à das fontes, widget multiporta, sem complementar, independência da ordem das redes). **Ainda não feito:** ordem por origem/destino dentro de uma mesma banda pelo grafo completo (vale a posição de leitura), instrumentos com várias entradas em linhas próprias e a validação de texto no navegador.
Sob a banda de controle, os **comandos** ficam numa coluna à esquerda (duas colunas a partir do sétimo) e os **instrumentos de resultado** numa grade quase quadrada à direita, nunca girados nem espelhados.
Cada widget é alinhado pelo seu **pino de sinal**: os pinos de uma linha de resultados têm o mesmo y e os de uma coluna de comandos o mesmo x, para que os rótulos dos sinais fiquem em fileiras
arrumadas; o espaço entre comandos e resultados e entre colunas (`WIDGET_LABEL_ROOM`) comporta um rótulo ao lado do pino. Captura: `docs/img/canvas-late/pr4-buck-live-hierarquico-widgets.png`.
Teste: `tests/fastsim-autolayout.test.mjs` (a grade passou a ser medida pelo pino, não pelo canto do símbolo).

### Shared application shell and figures

The editor shell, mobile controller and stylesheet live in `assets/js/ui/editor-shell.js`, `assets/js/ui/editor-mobile.js` and `assets/css/editor-shell.css`. EEVL Spice and FastSim use them directly (`initDockShell`); each app supplies its own storage key and panel dimensions. Both place the inputs on the left and the results (workspace over figures) on the right, and both side columns fold to a rail. The figure panel and its rendering dependencies live in `assets/js/ui/figures/`, with separate figure-window channels for the two editors. Legacy entry points re-export shared implementations for compatibility. The FastSim numerical engine is unchanged.
# Representação do resistor no EEVL Spice

O resistor oferece as representações em zigue-zague e retangular. Ambas usam
os mesmos terminais e o mesmo modelo linear ideal, descrito por `v = R i`,
com `R` em ohms. O valor deve estar entre 1e-6 e 1e12 ohms. A representação
é registrada no documento e, ao exportar uma netlist com layout, no comentário
`@params`; sem comentários de layout a netlist SPICE conserva o comportamento
elétrico, mas não conserva a representação. Circuitos antigos usam zigue-zague.
Os blocos Gain (triângulo ou quadrado) e Sum (bloco com Σ ou junção circular)
seguem o mesmo mecanismo; ver «Variantes gráficas» em Blocos Math functions e Logic.

Os transistores BJT e MOSFET podem ser desenhados com ou sem círculo. O amp-op
pode ser desenhado com ou sem os sinais de entrada; ocultar esses sinais não
inverte nem troca os terminais. Essas escolhas também são salvas como layout e
não modificam as equações, conexões ou valores dos componentes.

Capacitores admitem placas paralelas ou marca de polaridade; indutores admitem
desenho com núcleo de ar ou magnético. Esses símbolos não acrescentam polaridade,
perdas, saturação nem histerese: usam os modelos ideais `i = C dv/dt` e
`v = L di/dt`, com C em farads e L em henrys. O capacitor pode receber tensão
inicial em volts e o indutor corrente inicial em amperes.

O diodo pode mostrar símbolo comum, Schottky, Zener ou TVS, independentemente
dos parâmetros do modelo SPICE. A escolha visual não ajusta corrente de
saturação, fator de idealidade ou tensão de ruptura; em particular, o desenho
Zener ou TVS não habilita ruptura por si só. O modelo possui uma única junção,
portanto o símbolo TVS não implementa um dispositivo bidirecional. No modo
automático de circuitos antigos, BV positivo mostra o símbolo Zener. O modelo
e seus limites são descritos em [NONLINEAR-DC.md](NONLINEAR-DC.md).

O nível **Modelo SPICE da pasta** para diodos usa a pasta aberta no editor.
O inspetor lista definições globais `.model ... D` que o simulador consegue
interpretar no circuito atual; nomes ambíguos, modelos dentro de subcircuitos
ou seções `.lib` e arquivos com nome incompatível não são oferecidos. Após
aplicar, a netlist usa `.include` e o nome do modelo externo. Os parâmetros
locais ficam desabilitados e são conservados para retornar ao nível
parametrizado. A netlist com layout conserva a referência e os valores locais;
uma netlist sem layout conserva a referência elétrica, mas não os valores locais
inativos; se for convertida de volta ao diagrama, a referência da pasta também
é perdida e o editor usa os parâmetros que conseguiu importar. É necessário reabrir a mesma pasta para resolver o arquivo, inclusive
offline; nenhuma biblioteca pessoal é incorporada automaticamente ao projeto.
O seletor de modelos SPICE da pasta para amp-ops ainda não está disponível.

### Integração pretendida com os laboratórios de transistores

Os links do inspetor abrem os laboratórios, mas ainda não transferem parâmetros.
O laboratório FET usa, no sentido direto e em mA, `I_D = k(2 Vov VDS - VDS²)`
na região linear e `I_D = k Vov²` na saturação. Com k convertido de mA/V² para
A/V², a lei MOSFET nível 1 coincide nesse domínio quando `lambda = 0` e
`KP W/L = 2 k`. O laboratório limita a corrente a zero para `VDS <= 0`; o
motor atual troca dreno e fonte nessa situação. Portanto essa equivalência não
deve ser anunciada como identidade para todas as polarizações. O editor oferece
o modelo do laboratório para ponto de operação, varredura CC, AC e transiente. O limiar e k
(em A/V²) são ajustáveis; W, L e parâmetros do modelo nível 1 não influenciam
esse modelo. AC usa a derivada no ponto de operação e o transiente não inclui
capacitâncias parasitas nem armazenamento de carga. A netlist usa a
extensão EEVL não padrão `.model NMOS/PMOS(EEVLLAB=1 LABVT=... LABK=...)`;
outros simuladores podem recusá-la.

O laboratório BJT calcula a corrente de saturação e a tensão térmica em função
da temperatura e inclui os termos próprios de efeito Early e fuga da junção
coletor-base. Eles não são idênticos aos modelos Ebers–Moll ou Gummel–Poon do
motor. O seletor oferece esse modelo para ponto de operação, varredura CC, AC
e transiente. AC usa a derivada no ponto de operação; o transiente não inclui
capacitâncias parasitas nem armazenamento de carga. IS, BF, BR, temperatura, tensão Early e ICBO
são editáveis; os valores originais do laboratório são 5 fA, 100, 1, 25 °C,
80 V e 5 nA, respectivamente. A netlist usa a extensão não padrão EEVL
`EEVLLAB=1 LABTEMP=... LABVA=... LABICBO=...` no cartão `.model NPN/PNP`;
outros simuladores podem recusá-la. A transferência de parâmetros entre o
editor e o laboratório ainda não existe.

## Diodo simplificado

O nível **diodo ideal com queda e resistência** usa a tensão anodo–catodo `v` em volts, `VF` em volts e `RON` em ohms. A corrente em amperes é `i = max(0, (v - VF)/RON) + gmin*v`, com `VF >= 0`, `RON > 0` e a condutância numérica `gmin` em siemens. No ponto de mudança a derivada é tomada pelo ramo desligado; a análise AC lineariza no ponto de operação. Não há capacitância de junção, recuperação reversa ou ruptura. A topologia escolhida altera apenas o desenho: `VF` e `RON` são definidos pelo usuário.

Nos níveis 1 e 2 o diodo também aceita **VZ** (tensão Zener, 0 = sem ruptura): para v < −VZ conduz com a mesma inclinação 1/RON (`.model nome D(EEVLSIMPLE=1 VF=0 RON=... VZ=5.1)`); os campos de junção (IS, N, CJO, VJ, M, TT, BV, IBV) ficam ocultos nesses níveis. A netlist registra `.model nome D(EEVLSIMPLE=1 VF=... RON=...)`, uma extensão do EEVL que não é um modelo SPICE padrão e pode não ser aceita por outros simuladores. Os parâmetros do modelo SPICE parametrizado anterior ficam nos comentários de layout para permitir a troca de volta. Para `AREA` diferente de 1, `RON` é dividido por `AREA`.

## Amp-op com ganho e banda

O modelo de um polo representa o ganho de tensão em malha aberta por `A(s) = A0 / (1 + s A0/(2π GBW))`, com `A0 >= 1` adimensional, `GBW > 0` em hertz e polo em `GBW/A0` hertz. O produto ganho-banda é assintótico; para ganho finito, o cruzamento exato de ganho unitário não é igual a GBW. Os terminais de alimentação, saturação, slew rate, ruído, correntes de polarização e polos adicionais não são modelados. O botão de Bode usa os valores exibidos no formulário e abre o painel compartilhado de figuras.

Na netlist, `Ename out 0 in+ in- A0 GBW=frequência` é uma extensão EEVL, não um cartão SPICE padrão. O simulador a expande internamente como uma fonte controlada de corrente, resistor e capacitor de um polo, seguidos por um buffer ideal. A inicialização transitória com UIC não é suportada para esse modelo; use o ponto de operação inicial. O cartão original e os comentários de layout preservam a escolha e o símbolo ao reabrir o circuito.

## Script inicial e final do circuito (EEVL Spice, em construção)
O script é o mesmo EEVL Scripts da infraestrutura (`assets/js/script/exec`). Fatia atual (sem interface ainda):
- `assets/js/circuits/circuit-workspace.js`: `evaluateWorkspace(init, {chave: 'expr'})` roda o script inicial e resolve expressões de campos em números (variável indefinida = erro só ao simular).
- Uma **nota** do canvas pode ter `role` = `init` | `post` (padrão `none`): é o script inicial/final. Salvo como `* @note … {"role":"init"}`; no máximo **um por papel** (o segundo no texto é ignorado com aviso `duplicate-script`).
- **Aba Scripts** (coluna esquerda; abas só de ícone, na ordem **Pasta | Componentes | Netlist | Scripts**): o script inicial e o final são editados no editor formatado (`assets/js/ui/code-editor.js`, o mesmo do FastSim), cada um com seu ▶, estado e saída (`experiments/circuit-editor/scripts-panel.js`). O texto continua guardado na nota com `role` (`view.scriptText(role)` / `view.setScriptText(role, texto)`, uma alteração desfazível; a nota é criada na primeira escrita não vazia). **A nota não é desenhada no canvas**; documentos antigos abrem com o texto na aba. Não há mais botões na paleta nem barra de execução sobre o canvas.
- **▶ do script inicial** (aba Scripts); roda o script no **Worker** `assets/js/circuits/workspace-worker.js` (a CSP da página não aceita módulo por blob na thread principal; limite de 10 s) e lista as variáveis definidas (`Rl = 2000`), a saída ou o erro com a linha. O ▶ do script final fica desabilitado até haver uma simulação (a execução dele é a próxima fatia).
- **Campos com expressão** (R, C, L, fontes V e I): o campo de valor aceita uma expressão sobre as variáveis do script inicial (ex.: `Rl/2`). O desenho guarda o número de antes; a expressão fica no parâmetro oculto `exprs` (`* @params R1 exprs=<JSON codificado>`). Ao simular, script inicial + expressões são avaliados juntos no Worker (`experiments/circuit-editor/expressions.js`) e o solver recebe números simples (`buildNetlist(doc, {values})`); cada expressão vira uma linha `R1.value` no Workspace. Variável indefinida = erro só ao simular. Digitar um número comum no campo remove a expressão. Limitação: o rótulo do símbolo e o painel Netlist mostram o número guardado, não o avaliado.
- **Script final** (`role` = `post`): o ▶ do bloco só fica habilitado depois de uma simulação **transitória, AC ou DC sem `.step`** com algo medido (o resultado fica em `results.last.signals`; qualquer edição limpa o resultado e desabilita o ▶ de novo). Roda no mesmo Worker (`evaluateFinal` em `circuit-workspace.js`): o workspace do script inicial (números e vetores) mais os **sinais medidos como vetores coluna** — `t` (transitória), `x` (varredura DC), `f` com `<sinal>_mag` (dB) e `<sinal>_phase` (graus) no AC, e um vetor por sinal medido, com o nome tornado identificador (`V(out)` → `V_out_`). O que o script define vira linhas do Workspace (grupo `final`, somem junto com o resultado); `plot(...)` abre abas novas nas Figuras (ids renumerados para não substituir figuras da simulação). Com **`.step`** em tran/AC/DC, cada sinal vira uma **matriz** (linhas = pontos, uma coluna por passo; o eixo `t`/`x`/`f` é o do primeiro passo) e o parâmetro varrido vira um vetor com o seu nome (`C1`); se os passos têm números de pontos diferentes (passo de tempo adaptativo), o ▶ fica desabilitado. **Ponto de operação**: também habilita o ▶; o script vê um escalar por tensão de nó (`V_out_`) e por diodo (`Vd_D1_`, `Id_D1_`), e com `.step` um **vetor** por grandeza (um valor por passo) mais o vetor do parâmetro varrido.

### Paleta com categorias recolhíveis e menu do Workspace (EEVL Spice)
- A paleta tem categorias recolhíveis como a do FastSim (Básicos aberta; Funções matemáticas, Lógica e Eletrônica de potência fechadas; estado em `eevl-circuit-editor-categories`; a busca abre as que têm resultado; botão *Categorias* recolhe/expande todas). CSS compartilhado em `assets/css/editor-shell.css` (`fs-cat*`).
- **Botão direito** (tecla de menu, toque longo) numa variável do Workspace: *Plotar* (roda `figure; plot(t, X); ...` no Worker sobre os sinais da última simulação e abre uma figura nova; o eixo é `t` na transitória, `x` no DC e `f` com `X_mag` no AC; no ponto de operação não há plot) e *Escrever o plot no script final* (acrescenta as linhas ao script final e abre a aba Scripts). Variáveis dos scripts plotam contra o índice.

### Colocação tardia de rótulos (perfil hierárquico experimental)

Com o circuito desenhado, `late-labels.js` calcula as **zonas de texto** de cada componente (os dois lados em que a vista escreve nome e valor, com o mesmo `layoutLabelLines` da vista; o texto de cada componente vem do adaptador por `options.textItems`) e `textRepair` (em `auto-layout.js`) move ou gira os rótulos de rede **gerados nesta chamada** que estão sobre a zona de outro componente. Só vale para desenho novo no candidato hierárquico; `repairLabelsOnText` tem **um orçamento só para a chamada inteira do layout** (`TEXT_REPAIR_EVALS` = 40 propostas, compartilhado por todos os candidatos: escada, genérico e alinhado; a proposta é contada **antes** de ser construída e validada), no máximo 2 rodadas, 16 alvos e 12 propostas por alvo, e uma **linha de base imutável** (o desenho que entrou na etapa): curvas/comprimento crescem no máximo +2 / +8 células **no total**, não por alvo. Os pares rótulo/texto são identificados por id e um passo só é aceito se seus pares forem um subconjunto **estrito** dos anteriores; cada defeito também tem identidade (ids de fios, pinos e componentes, sem coordenadas: `defectIds`) a **guarda de contagens** continua (nenhuma contagem de defeito cresce) **e** o conjunto de defeitos do candidato, como **multiconjunto** (identidade × multiplicidade), tem de estar contido no do desenho de entrada: um defeito não é trocado por outro de mesma contagem nem multiplicado; os que não envolvem o fio em reparo carregam também o lugar (ponto do cruzamento, comprimento da sobreposição); a partição dos pinos não muda. O resultado vem em `hierarchyTrial.lateText` (`before`, `after`, `moved`, `tried`, `refused`, `why` — recusas por tipo, inclusive as propostas descartadas pelo gerador antes de construí-las —, `exhausted`, `budgetLeft`, e os totais da chamada `totalTried`/`totalRefused`). Sem orçamento, a etapa sai antes de qualquer varredura (`skipped`). As medidas de texto (`labelSize`, `layoutLabelLines`) ficam em `label-text.js`, puro, reexportado pela vista. Na escada CC-CC, os pinos de sinal da última coluna olham para o lado livre (à direita). Não há medição do texto real da vista (só um navegador a conhece): as zonas são conservadoras. Testes: `tests/editor-late-labels.test.mjs`. Captura: `docs/img/canvas-late/pr3-buck-live-hierarquico-depois.png` (compare com `pr2-buck-live-4-…`: o rótulo `extra` saiu de cima do texto de R1).

### Por que alguns exemplos continuam no perfil convencional (diagnóstico do perfil hierárquico experimental)

O ensaio de perfis (`hierarchyTrial`) diz sempre por que recusou o candidato (`rejected`); para a recusa por **solidez** ele agora traz `soundnessDetail`: `partition` (a conectividade é a mesma?), `names` (quais comparações de nomes falharam: `names` = nome visível, `logicalNames`, `primaryNames`), `lost`/`lostCount` (nomes perdidos) e `unshown` (os primeiros pares `[pino, nome]` cujo nome deixou de aparecer). Nenhuma decisão muda; só o relatório.

| Exemplo | Motivo da recusa | Detalhe |
|---|---|---|
| `widgets-xy` | `metrics`, `quality`, `labels:signal` | modelo só de sinais: o candidato acrescentaria 29 rótulos de sinal contra 6 (teto de 4 acrescidos) |
| `pv-generator`, `pv-generator-live` | `metrics`, `quality` (+ `labels:interface` no live) | **depois da política de nomes** (abaixo) o nome da rede de potência `a` deixou de bloquear: o candidato tem menos defeitos que o convencional (0 contra 8 e 33), mas piora as métricas de curvas/comprimento/qualidade e segue recusado; as guardas não foram relaxadas |
| `buck-submodel`, `synchronous-generators` | `defects`, `metrics`, `ambiguous`, `quality`, `labels:interface` (+ `lateBodyHits` no segundo) | **depois da preservação dos nomes de sinais** (abaixo) a solidez passa; o que recusa é o próprio desenho (o candidato usa 8 rótulos de sinal e 7 de interface contra 4 e 2 do convencional em `buck-submodel`) |
| `inverter-motor`, `inverter-motor-live` | `soundness` + falha `domain-geometry` | o `-live` passou da solidez (nomes de sinais e identidade preservados) e é recusado pelos guardas do desenho (`defects`, `metrics`, `quality`, `labels:signal`…); nos dois o candidato quebrava a geometria de domínio: era problema de verdade, não só de rótulo (**histórico, antes da #1054:** a falha `domain-geometry` saiu depois dela; ver *Reavaliação depois da #1054*) |
| `rl-pi` | `defects`, `metrics`, `quality` | o candidato é pior |
| `dab-battery`, `rectifier-12-pulse-scr` | `skipped:ordered` | o desenho convencional já é ordenado: o candidato nem é gerado |

**Preservação dos nomes de sinais nos submodelos (perfil hierárquico).** O candidato recebe, a partir do desenho convencional (a base), (1) `anchorNames`: os nomes **gerados** (`n5`, `12`) que a base carrega num rótulo são mantidos no documento (`netNames`, presos a um pino) **sem rótulo**, para que a identidade (`logicalNames`, `primaryNames`) não se perca quando o candidato liga a rede com fio; e (2) se só faltam nomes *visíveis*, uma segunda rota com `namedNets` apenas para as redes que os perderam (um rótulo por grupo da rede). A comparação continua exata e nada foi afrouxado (tetos de rótulos, defeitos, métricas e qualidade valem como antes); `soundnessDetail.identity` lista as primeiras entradas de identidade perdidas. Efeito medido nos 31 exemplos: `buck-submodel`, `synchronous-generators` e `inverter-motor-live` deixam de ser recusados por `soundness` e passam a ser recusados pelos guardas do desenho; nenhuma métrica do desenho convencional muda e nenhum exemplo novo é selecionado; o ensaio hierárquico expande ~12% mais células no catálogo (4,95e6 contra 5,54e6, só na regeneração com o perfil ligado). A escada do buck-boost não inversor também deixa de parar na solidez (agora `metrics`).

**Política de nomes de potência (decidida pelo mantenedor em 2026-12-31):** no perfil hierárquico o nome *visível* de uma rede de potência **não é exigido** de nenhum candidato (escada ou bandas genéricas), porque o perfil desenha as redes de potência como fios contínuos. A dispensa é **por terminal** (`powerPinsOf`: os pinos `componente.porta` que o desenho convencional mostra numa rede elétrica cujos pinos são todos de classe de potência; para uma escada CC-CC, também o pino de potência escrito numa rede do conversor), nunca pelo texto do nome: um alias de potência que também aparece numa rede de sinal, térmica, mecânica ou de outro domínio não dispensa os pinos delas, e rede de classe desconhecida não é promovida. "Rede de potência" é a rede elétrica cujos pinos são todos de classe de potência; nomes de sinais, redes mecânicas e térmicas continuam exigidos, e a **identidade** dos nomes (lógico, primário, nunca movido para outro pino) e a partição seguem comparadas como antes. O relatório separa o que foi dispensado (`relievedNames`) do que continua exigido (`unshown`); a guarda de qualidade `namesUnshown` (medida visual) e as comparações `names`, `logicalNames`, `primaryNames`, `misplacedNames` e `lostNames` não mudam. Efeito medido contra a main nos 31 exemplos do catálogo: só `pv-generator` e `pv-generator-live` mudam de motivo (de `soundness` para `metrics`/`quality`); nenhuma métrica do desenho muda, nenhum exemplo passa a ser selecionado e o perfil convencional, os tetos e o padrão desligado ficam intactos. Os exemplos do inversor ainda precisam de correção de geometria de domínio.

**Tempos por fase** (`regenerateLayout`, 7 execuções, ms, formato mediana / pior caso, máquina de CI em nuvem; `extract` = leitura canônica, depois cada perfil e o total). As fases **internas** do ensaio hierárquico (escada, rodadas de reparo, rótulos) ainda não são cronometradas: só o perfil inteiro.

| Exemplo | extract | convencional | hierárquico | total | perfil efetivo |
|---|---|---|---|---|---|
| buck-live | 8 / 23 | 357 / 726 | 418 / 472 | 778 / 1252 | hierárquico |
| pv-generator | 7 / 8 | 258 / 305 | 254 / 273 | 535 / 599 | convencional |
| pv-generator-live | 7 / 9 | 320 / 345 | 328 / 339 | 661 / 696 | convencional |
| widgets-xy | 7 / 8 | 470 / 592 | 598 / 646 | 1101 / 1277 | convencional |
| buck-submodel | 12 / 24 | 578 / 687 | 614 / 662 | 1217 / 1384 | convencional |
| synchronous-generators | 16 / 23 | 1422 / 1555 | 2124 / 2200 | 3578 / 3826 | convencional |
| rl-pi | 7 / 9 | 130 / 142 | 174 / 179 | 330 / 344 | convencional |
| inverter-motor-live | 11 / 13 | 2517 / 2785 | 3199 / 3501 | 5774 / 6346 | convencional |

**Medidores (estado medido, e o que não está).** Nos exemplos rápidos do catálogo com medidores ou sondas (8 testados: `*meter`, `*sensor`, `probe`), o desenho **final** (medido por `analyzeWires` sobre o diagrama que sai, não por estatística intermediária como `lateBodyHits`, que é calculada antes do reparo de rótulos) tem zero fio atravessando medidor, zero pino sobre fio e zero sobreposição de corpos, nos dois modos; o teste imprime, por exemplo, se o hierárquico foi selecionado ou o convencional mantido (e por quê). **Limites do dado:** quando o hierárquico é recusado o desenho medido é o convencional, então a geometria do *candidato* recusado não está medida; e os exemplos pesados (inversor, geradores síncronos) não entram no teste. Zero defeitos nos desenhos selecionados **não** elimina a etapa de reserva generalizada de espaço para amperímetros em série e de colocação tardia dos voltímetros em derivação do #1035: legibilidade e convenção técnica também são objetivos. A pendência continua aberta, não implementada nesta PR.

**Medidores: casos específicos de legibilidade (medido, sem código novo de posicionamento).** `tests/fastsim-meter-placement.test.mjs` mede, em desenhos feitos de propósito (`tests/helpers/meter-fixtures.mjs`), o que um desenhista olharia, e **imprime os valores** por instrumento em células de grade (10 px): (1) circuito elétrico com **amperímetros em série** (linha principal e ramo em paralelo) e **voltímetros em derivação**; (2) **eixo mecânico** com medidores de velocidade e de torque *no eixo* (o eixo aceita dois pinos por nó, então o medidor entra na cadeia); (3) caminho **térmico** com medidor de fluxo de calor em série e sensor de temperatura no nó. Para o medidor em série: comprimento do fio de cada lado até o vizinho (`legs`), o maior, a diferença entre os dois (`imbalance`), curvas e se os vizinhos ficam em lados opostos; para a leitura em derivação: comprimento do fio até a rede medida e curvas. O teste distingue o perfil pedido do perfil de fato desenhado (um exemplo sem grupo hierárquico não tem ensaio; um ensaio recusado mantém o convencional).

| Instrumento (perfil desenhado) | Fios (células) | Observação |
|---|---|---|
| `Am1` ammeter, linha principal (convencional) | 2 / 16 | colado ao resistor da esquerda, 16 células até o indutor |
| `Am2` ammeter, ramo em paralelo (convencional) | 15 / 2 | colado ao terra, 15 células até o resistor |
| `Vm1`, `Vm2` voltímetros (convencional) | 14 e 12, 1 curva | pendem curtos da rede |
| `TM` torque / `SM` velocidade no eixo (convencional) | 15/15 e 7/23 | `SM` colado à direita do torque da fonte |
| `TM`, `SM` no eixo (**hierárquico**, selecionado) | 4/4 e 4/4 | o mesmo eixo, bem mais compacto |
| `HM` fluxo de calor / `TS` sensor (convencional; hierárquico recusado: metrics, quality, labels:interface) | 15/13 e 2, 0 curvas | |

O que vale hoje, nos dois pedidos de perfil: todo medidor em série tem fios retos (0 curvas) e fica **entre** seus dois vizinhos; a leitura em derivação sai da rede por um fio de no máximo uma curva; nenhum fio de medidor é oblíquo ou tem desvio; nenhum fio atravessa corpo, nenhum corpo se sobrepõe (`quality.bodyOverlaps`), nenhum pino cai sobre fio alheio, sem retornos em U; a regeneração dos três casos preserva netlist, nomes e partição nos dois perfis. As medidas de distância são **só relatadas, sem limite**; os negativos mostram que elas percebem a piora: um medidor fora da linha deixa de ser ortogonal, e deslocado *ao longo* da linha (fio ainda reto) o maior trecho e a diferença crescem (e caem se for para o meio).

**Conclusão e o que fica pendente.** Há uma **oportunidade visível, mas não implementada**: no perfil convencional o medidor em série costuma ficar colado a um vizinho e a 15 a 23 células do outro (`Am1` 2/16, `Am2` 15/2, `SM` 7/23), enquanto o perfil hierárquico desenhou o mesmo eixo com 4/4. Centralizar o medidor ou compactar os trechos é decisão de aparência que mexe no algoritmo compartilhado com o Spice e que o dado de hoje (fixtures pequenos, sem comparação com símbolos reais) ainda não mede como ganho de legibilidade; por isso **nada foi mudado** e a etapa de reserva generalizada de espaço do #1035 continua aberta. Também seguem abertos: a comparação visual no navegador com os símbolos reais (a conferência feita usa caixas e fios), os sensores em circuitos grandes (inversor com motor, geradores síncronos) e a decisão de política sobre o nome visível das redes de potência.

**Reavaliação depois da #1054 (medido na main `6e86d0e`): medidores em série e inversor com motor, sem código novo.** Os dados abaixo valem só para os fixtures e as tentativas medidos; não provam que a colocação foi esgotada. (1) *Medidores em série.* Em `fastsim-meter-placement.test.mjs` (8/8) o único caso elétrico (`seriesShunt`), pedido como hierárquico, **não tem ensaio hierárquico** (sem grupo hierárquico) e é desenhado pelo convencional, com `Am1` 2/16 e `Am2` 15/2 células; o térmico é recusado (`metrics`, `quality`, `labels:interface`) e fica convencional; o eixo mecânico é selecionado e sai com `TM` 4/4 e `SM` 4/4. Nesses fixtures um ajuste só do perfil hierárquico não alteraria nenhum desenho de medidor, e centralizar no convencional mexeria no perfil convencional e no Spice, fora do escopo desta etapa. Não se exclui que um refinamento hierárquico altere o desenho de um medidor térmico caso o candidato venha a ser aceito. (2) *Inversor com motor.* A folga da #1054 eliminou a falha `domain-geometry`, mas os dois exemplos seguem recusados. Por tentativa: no candidato **genérico** de `inverter-motor` há 3 cruzamentos, 46 curvas e 24 rótulos de interface contra 15 do convencional; no de `inverter-motor-live`, 3 cruzamentos, 52 curvas e 27 rótulos de interface contra 19. No candidato **alinhado por interfaces** (`interfaceTrial`): `inverter-motor` 5 cruzamentos, 58 curvas e 24 rótulos de interface; `-live` 3 cruzamentos, 49 curvas e 27 rótulos. Motivos: `defects`, `metrics`, `quality`, `labels:interface` (e `ambiguous` no alinhado); o `-live` ainda recusa por `labels:signal` e `lateBodyHits`. **Diagnóstico dos rótulos de interface (`inverter-motor`, candidato genérico):** 12 redes de interface recebem rótulo nas duas pontas (24 rótulos): as 6 portas das chaves (`n2`, `n3`, `n7`, `n8`, `n13`, `n14`, de `Q1`..`Q6` aos `PWM1`..`PWM3`), as 3 correntes (`ia`, `ib`, `ic`, dos amperímetros ao `SCR1`), `wm` (`SPS1` ao `SCR1`) e as redes do sensor térmico (`n19`, `n21`). Instrumentando a chamada que grava o rótulo (`auto-layout.js`, laço de roteamento por rede), 11 das 12 redes passam pela **preferência antecipada** (`preferLabels(span / G, labelCost(...))`, antes de qualquer tentativa de rota; `n21` também) e `n13`/`n8` aparecem às vezes pelo caminho **depois da rota** (rota achada mas cara, ou falha); nenhuma é de rede nomeada (`isNamed`). Um experimento descartado (multiplicar por 4 o custo do rótulo de interface só no perfil hierárquico) tirou só 2 rótulos (24 para 22; `-live` 27 para 25) e aumentou as curvas (46 para 49; 52 para 55). **Hipótese de colocação, não causa exclusiva comprovada:** as redes de interface têm vãos longos entre as bandas, o que favorece o rótulo mesmo com custo ×4; aproximar as portas das chaves dos `PWM` na colocação é a correção candidata. O experimento não mostra que as redes restantes sejam impossíveis de rotear nem que a preferência por rótulo esteja descartada; separar por rede a razão da escolha, `routeNet().ok`, custo e cruzamentos fica como pendência de diagnóstico. (3) *Ordenação dos widgets pelo grafo completo.* No catálogo só o `buck-live` é selecionado no hierárquico, e o desenho dele tem 0 cruzamentos, 0 retornos em U e 3 curvas (contra 9 do convencional), então não há cruzamento de fios de widget a eliminar; a chave atual (`widgetOrderKeys`: banda e posição de leitura da parte ligada) já ordena o que há. Sem exemplo em que a ordem pelo grafo completo diminua cruzamentos ou comprimento, nada foi implementado; a ordem pelo grafo completo e as linhas próprias para instrumentos de várias entradas continuam pendentes até aparecer um caso medido. Não é preciso que o `widgets-xy` já tenha candidato aceito: a avaliação do candidato rejeitado (hoje recusado por `metrics`, `quality` e `labels:signal`) também pode mostrar se a ordenação ajuda a torná-lo aceitável; o item segue explicitamente **pendente**. **Pendências de legibilidade do #1035 que seguem abertas:** reserva e centralização dos medidores e otimização do roteamento e da colocação do inversor. Nenhum guarda foi relaxado e o perfil convencional não foi alterado.

### Folga geométrica para comandos e térmica no perfil hierárquico

Continuação do #1035: a escada considera os terminais de controle realmente conectados e a direção de saída depois de orientar os símbolos. Quando a chave em série tem comando para baixo e um ramo em derivação tem comando para a esquerda, abre-se mais 3 células de grade entre eles, para os dois cabos/rótulos não disputarem o mesmo espaço. Não se depende do nome ou da ordem dos componentes. No caso de regressão buck-boost não inversor (três chaves, um diodo e medidores), a escada antes recusada passa a ser selecionada, com 15/15 relações geométricas, 0 retornos em U, 0 cruzamentos e 0 violações de domínio; há 4 curvas. O fio total passa de 2170 no desenho genérico para 3080 na escada, uma troca por uma geometria técnica reconhecível, submetida aos critérios existentes.

Nas bandas hierárquicas com componente de potência e terminal térmico conectado, e rótulos térmicos habilitados, a colocação em camadas ganha 6 células de folga horizontal e vertical para os terminais antes do roteamento. É uma heurística limitada de espaçamento, não uma reserva exclusiva de corredor nem uma permissão de cruzar domínios. Em `inverter-motor.json` e `inverter-motor-live.json`, tanto o candidato genérico como o alinhado pelas interfaces chegam aos critérios de qualidade sem falha `domain-geometry`. Ambos continuam recusados pelas métricas e outros critérios; o convencional continua sendo o desenho efetivo. Nenhum critério de seleção ou preservação da netlist foi afrouxado. Os testes de regressão cobrem a seleção da escada, a ausência de falha de geometria nos inversores e a preservação dos desenhos de fallback. Comparação antes/depois (base `93e5a215`, Node 24.24.0, 31 arquivos de exemplo): 17 regenerações aceitas e válidas, as outras 14 não regeneradas como antes; somente `buck-live.evlm` usa o hierárquico no catálogo. Os diagramas efetivos (SHA-256 do JSON) dos dois perfis não mudaram. A comparação visual com SVG no navegador não foi concluída: Chromium local não iniciou.

### Validação visual e desempenho da regeneração (medido, sem mudar o algoritmo)

Duas ferramentas de desenvolvimento, fora dos testes (os tempos dependem da máquina), medem a regeneração do layout (perfis convencional e hierárquico) nos 31 exemplos do catálogo FastSim:

- `node scripts/bench-layout-regeneration.mjs [--runs 5] [--only nome] [--json]`: mediana, p95 e pior tempo, **separados por tipo de regeneração**: `accepted` (o desenho hierárquico foi selecionado), `trial refused` (o ensaio rodou e o convencional fica: o "hierárquico" desse exemplo **é** o convencional) e `no trial` (o perfil nem foi tentado: sem interface hierárquica, grande demais, ou a regeneração inteira foi recusada). As fases do ensaio (`route`, `soundness`, `refine`, `lateRepair`, `textRepair`) vêm de um relógio opcional (`regenerateLayout(modelo, {phaseTimes: true})`, desligado por padrão: sem ele nada muda e o relatório do ensaio não ganha `phaseMs`).
- `node scripts/measure-canvas-text.mjs [--only nome] [--json] [--selftest]` (precisa de Chrome: `CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1`): grava o desenho publicado, o convencional e o hierárquico de cada exemplo, abre cada um no aplicativo real e **espera até o canvas mostrar exatamente aquele desenho** (ids e posições dos componentes, ids dos fios) antes de medir; arquivo recusado ou tempo esgotado é linha de **erro** e código de saída diferente de zero, nunca "zero colisões". Conta pares **distintos** texto/texto, texto/corpo e texto/fio. Unidade: cada `text.eev-label` (cada linha de nome/valor de um componente, nomes de rede, rótulos de ligação, que têm `data-owners`) e cada grupo de fórmula (`g.eev-label-math`); um texto não conta contra o corpo do próprio componente. Os fios são os caminhos SVG como desenhados, amostrados ao longo do comprimento real (arcos dos saltos de cruzamento incluídos, transformação do elemento aplicada). Antes de medir, o próprio instrumento roda controles (também com `--selftest`): texto sobre o arco de um salto toca o fio (positivo), o raio do arco não é ponto de fio e texto longe não toca (negativos), carga atrasada é esperada, arquivo recusado é erro.

**Desempenho** (3 execuções por exemplo, perfil hierárquico ligado; tempo da chamada inteira de `regenerateLayout`):

| tipo | exemplos | mediana | p95 | pior |
|---|---|---|---|---|
| `accepted` | 1 (`buck-live`) | 966 ms | 1155 ms | 1155 ms |
| `trial refused` (desenho = convencional) | 10 | 1846 ms | 7258 ms | 7459 ms |
| `no trial` (14 recusados na regeneração, 6 sem ensaio) | 20 | 0 ms | 1696 ms | 2232 ms |

Fases do ensaio (mediana / p95 / pior, ms): `accepted`: `route` 11 / 15 / 15, `soundness` 4 / 5 / 5, `refine` 2 / 2 / 2, `lateRepair` 1 / 1 / 1, `textRepair` 35 / 38 / 38. `trial refused`: `route` 24 / 927 / 960, `soundness` 3 / 12 / 13, `refine` 9 / 24 / 24, `lateRepair` 1 / 1 / 1, `textRepair` 1 / 72 / 72. Os lentos são os de pontes grandes (`inverter-motor` e `-live` perto de 7 s, `synchronous-generators`, `rectifier-12-pulse-scr`, `dab-battery`); o tempo vai quase todo ao roteamento do perfil convencional e do candidato de topologia, não às fases tardias.

**Texto no navegador real** (pares distintos texto/texto · texto/corpo · texto/fio), 65 desenhos, nenhum erro de abertura: o publicado dos 31 exemplos e, dos 17 que a regeneração aceita, também o convencional e o hierárquico. 1830 textos medidos; nos desenhos do catálogo não há rótulos de ligação nem fórmulas, então esses dois casos só são cobertos pela definição do instrumento, não exercitados por exemplo.

| exemplo | publicado | convencional | hierárquico |
|---|---|---|---|
| `buck-live` | 0·0·0 | 0·0·0 | 0·0·0 |
| `dab-battery` | 0·1·1 | 0·4·0 | 0·4·0 |
| `inverter-motor` | 0·0·6 | 0·0·4 | 0·0·4 |
| `inverter-motor-live` | 0·0·6 | 0·0·3 | 0·0·3 |
| `synchronous-generators` | 0·1·2 | 0·0·1 | 0·0·1 |
| `pv-generator` | 0·0·1 | 0·0·0 | 0·0·0 |
| `rectifier-12-pulse-scr` | 0·1·0 | 0·0·0 | 0·0·0 |

Os demais exemplos regeneráveis (`anti-windup`, `buck-submodel`, `nlss-*`, `pendulum-observer`, `pv-generator-live`, `rectifier-12-pulse`, `rl-pi`, `widgets-xy`) ficam em 0·0·0 nos três desenhos. Entre os que só têm o desenho publicado, `ieee30-gd-faltas` tem 5 texto/texto e 7 texto/fio (só o publicado; a regeneração não o aceita). Nenhum desenho regenerado tem texto sobre texto.

Leitura honesta: o `buck-live` hierárquico é o único selecionado do catálogo (1/31) e fica sem nenhuma colisão; nos outros 16 regeneráveis o desenho "hierárquico" é o convencional (o ensaio é recusado), por isso as duas colunas coincidem. A única regressão frente ao publicado que sobra é `dab-battery`: 3 textos a mais sobre corpo (4 contra 1); os demais ficam iguais ou melhores. **Correção de uma medida anterior desta seção:** a primeira versão lia os parâmetros dos arcos dos saltos de cruzamento como pontos de fio e inflava os textos sobre fio (por exemplo 30 em `dab-battery`, 364 em `ieee30`; as "regressões" de `widgets-xy` e `inverter-motor` eram em parte artefato disso). Com o caminho real amostrado, `widgets-xy` fica em zero. Nada foi afrouxado.

**Por que o `inverter-motor` hierárquico era recusado (`domain-geometry`), medido pino a pino (histórico, antes da #1054; a falha saiu depois dela).** O candidato produz um cruzamento proibido térmico/potência. A rede térmica `Tcase` (um pino `j` por IGBT, mais dissipador e sensor) é uma rede de etiquetas obrigatórias, e a transação de etiquetas falha em um pino; o roteador de reserva (`pairWires`) então cruza um fio de potência e a verificação final recusa o candidato, corretamente. A causa é de **espaço ao redor do pino**, não de roteamento: (1) no perfil hierárquico, o pino `j` de `Q4` olha para a esquerda e fica a 4 células de uma barra de potência vertical, com outra barra horizontal logo abaixo; a faixa livre tem 3 células e o corpo mais próximo da etiqueta não cabe; (2) no candidato de topologia, o dissipador `HS1` é colocado a 20 px do pino `j` de `Q2`, com uma única célula livre entre os corpos. **Tentativa descartada:** quando a etiqueta falha, tentar outros lugares para só aquele pino (incluindo avanço de 10 px) resolve o `Q2.j` do candidato de topologia, mas desloca outro pino (`HS1.p`), não resolve o `Q4.j` hierárquico e, por ser um caminho comum a todos os perfis, **muda desenhos convencionais** (16 dos 31 exemplos mudam de comprimento ou de curvas, `buck-live` incluído) e eleva as células expandidas do catálogo de 4,95e6 para 7,94e6. Por isso não foi mantida: o ganho não compensa mexer no comportamento do FastSim e do Spice. A correção que sobra é de **colocação**, só no perfil hierárquico: exigir folga (espaço para uma etiqueta) ao redor dos pinos não elétricos dos IGBTs ao posicionar as bandas e o dissipador, ou orientar os IGBTs para que o pino térmico dê para fora da ponte. Fica como pendência.

**Buck-boost não inversor: o que falta para a escada ser selecionada.** Com a preservação dos nomes de sinais (#1051) a escada deixa de parar na solidez e para só em `metrics`, por **uma** curva em U: o fio da etiqueta do gate `ga` de `Sa` sai para baixo, esbarra no corpo da etiqueta `NL1` (a do gate de `Sb`) e volta em U. Todo o resto do candidato passa e é melhor que o convencional (6 curvas contra 13, mesmo número de cruzamentos, relações da escada completas). A causa é o **espaço da escada**: o pino do gate de `Sa` sai para baixo e a etiqueta do gate de `Sb` (`NL1`) já ocupa a faixa logo abaixo, deixando 42 px entre o corpo de `Sa` e o de `NL1`, e uma etiqueta precisa de pelo menos 48 px (28 de corpo mais 10 de folga de cada lado). Nenhum lugar de etiqueta tem a trilha livre pelo teste de `placeStub` (`repair`; as 84 tentativas param na mesma célula bloqueada a 3 células do pino), e o desenho cai no primeiro lugar sem colisão de corpo. **Duas tentativas só no perfil hierárquico, sem ganho (descartadas):** oferecer também um avanço de 1 passo antes da curva (o corpo da etiqueta colide com `Sa`) e ordenar as redes mais difíceis primeiro (`hardestFirst`; a ordem não muda). O que falta é aumentar o espaçamento horizontal entre o elemento em série e o ramo em derivação seguinte na escada, quando este tem etiqueta de gate, o que muda a geometria da escada também do buck e do boost (`buck-live` é o único selecionado do catálogo) e por isso pede uma PR própria com a varredura do catálogo.
