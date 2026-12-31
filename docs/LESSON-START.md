# Simulações num slide: as partes e o início que a aula guarda

O EEVL FastSim e o EEVL Scripts podem entrar nos slides do [EEVL Lecture](EEVL-LECTURE-L5.md) em partes, cada uma no seu quadro: no FastSim, o circuito, uma figura, a workspace e os parâmetros; no Scripts, o código, uma figura e a workspace. O professor coloca cada parte onde quiser, até em slides diferentes (a figura 1 num lugar, a FFT em outro). Em slides diferentes, as partes continuam ligadas: uma execução num slide aparece no outro, e uma parte que só abre quando se chega ao slide dela mostra o que já foi feito na aula, não o início. Todas partem da mesma base: um `.evlm` que o professor já montou e simulou, ou, no Scripts, o próprio script, já rodado. A aula guarda essa base uma vez, com o modelo (ou o script), os gráficos e a workspace, e cada parte abre já com o resultado na tela, sem simular.

O código comum está em [`assets/js/lesson-start.js`](../assets/js/lesson-start.js). O mecanismo é o mesmo para qualquer aplicativo do site: cada um diz quais partes tem, e `figure` e `vars` valem para os que têm figuras e workspace. O FastSim foi o primeiro, e o EEVL Scripts é o segundo ([abaixo](#no-eevl-scripts)).

## O endereço

| Parâmetro | Significado |
| --- | --- |
| `lesson=1` | Num slide |
| `lang`, `theme` | Idioma e tema claro ou escuro da aula. A escolha que o leitor fez no site não é lida nem alterada |
| `setup=1` | Janela do editor da aula: o aplicativo inteiro fica, para o professor montar e rodar o modelo, com **Salvar como início do slide** |
| `part` | A parte que o quadro mostra. No FastSim: `circuit` (o diagrama; é a parte quando não há `part`), `figure`, `workspace` ou `params`. No Scripts: `code` (o editor; é a parte quando não há `part`), `figure` ou `workspace` |
| `figure` | Na parte `figure`, qual figura, contando de 1 na ordem do painel de figuras (no FastSim, inclui as figuras da análise, como a FFT; no Scripts, as abas seguem o número da figura, então `figure(1)` e `figure(3)` são a primeira e a segunda). O número segue valendo depois de uma nova execução |
| `vars` | Na parte `workspace`, os nomes das variáveis que aparecem, separados por vírgula. Sem `vars`, aparecem todas |
| `group` | As partes de uma mesma simulação no slide: letras, dígitos, `_` e `-`. A aula deve gerar um grupo por base e por página aberta, para que duas abas da mesma aula não se misturem |

A aula deve abrir os quadros de uma base um depois do outro, esperando cada um dizer que está pronto (`eevl-lesson-ready`): cada FastSim carrega centenas de módulos, e vários ao mesmo tempo esgotam as requisições do navegador (`net::ERR_INSUFFICIENT_RESOURCES`).

Num slide, a página não registra o service worker, para que uma atualização não a recarregue durante a aula, e o tour não aparece.

Na parte `circuit`, o diagrama mostra o trecho que estava na tela do editor da aula quando o professor salvou, inteiro e com o mesmo centro, no formato do quadro. Na parte `params`, só a tabela de parâmetros aparece: os nomes ficam como o professor escreveu, e os valores podem mudar.

## A barra sobre a parte

**▶ Executar** (ou **■ Parar**, durante a simulação) e **↺ Voltar ao início** ficam sobre cada parte, no canto de baixo, e aparecem quando o ponteiro passa sobre ela, como num vídeo. No toque, aparecem por alguns segundos. Durante a simulação, a barra fica visível.

## Widgets de comando num slide

Na parte `circuit`, os widgets do diagrama já abrem no modo Interagir, sem o botão Editar/Interagir. O aluno aperta ▶ e opera os controles; mostradores e osciloscópios acompanham. Antes de ▶, tocar num controle mostra a barra e um aviso.

Os comandos só têm efeito numa execução ao vivo. Por isso a simulação do slide roda como o professor salvou (`run`), e não como o leitor deixou o FastSim no próprio navegador. Um início sem `run` (o `.evlm` que entrou na aula e ainda não foi preparado) roda ao vivo se o modelo tem widgets de comando, e direto se não tem. Para o aluno ter tempo de agir, o professor deve escolher **Simulação contínua** e **Tempo real** em Preparar início do slide: ao vivo, sem elas, a simulação termina no tempo final do modelo. Os valores comandados no slide não chegam à aula.

## As mensagens com a aula

O início é grande demais para o endereço, então a aula e o aplicativo conversam por `postMessage`:

| De | Para | Mensagem |
| --- | --- | --- |
| Aplicativo | Aula | `{type: 'eevl-lesson-ready', parts}`: pode receber um início. `parts` lista as partes que o aplicativo oferece, para o editor da aula (no FastSim, `circuit`, `figure`, `workspace` e `params`; no Scripts, `code`, `figure` e `workspace`) |
| Aula | Aplicativo | `{type: 'eevl-lesson-start', state, others}`: onde começar, e para onde **Voltar ao início** leva. `others` é o número de outras partes da mesma simulação já abertas na aula |
| Aplicativo | Aula | `{type: 'eevl-lesson-save', state}`: o professor salvou o que está na tela como início do slide |

Para o PDF, a aula também pede [um retrato do quadro](LESSON-VIEW.md#o-retrato-para-o-pdf).

O aplicativo só aceita mensagens da janela que contém o quadro, ou de uma janela acima dela: o editor da aula apresenta a aula num quadro da sua própria página e envia o início com a sua janela (uma mensagem vem da página cujo código a envia). Uma janela acima já pode levar o quadro para outro endereço, então nada novo é concedido. Ele envia para a aula com destino `'*'`, porque a aula pode ser um arquivo do computador ou uma página do Moodle; o que vai é o modelo do professor. A aula dá o mesmo início a todas as partes da base.

O `state` tem `version: 1` e o aplicativo (`app`):

| Campo | O que é |
| --- | --- |
| `model` | No FastSim, o texto `.evlm` do modelo; no Scripts, o texto do script |
| `figures` | O estado do painel de figuras (`exportState` de `assets/js/ui/figures/figures.js`), com cada curva reduzida a no máximo 4.000 pontos (mantendo o envelope) e 6 algarismos significativos, em arrays comuns (`lessonFigures`) |
| `workspace` | As linhas da workspace. No FastSim: nome, tipo, tamanho, mínimo, máximo e último valor (os valores inteiros só nas variáveis de até 6 elementos). No Scripts, veja [abaixo](#no-eevl-scripts) |
| `view` | Só no FastSim: o trecho do diagrama na tela do editor, `{x, y, w, h}` |
| `run` | Só no FastSim: como a simulação roda, `{live, continuous, window, realtime}` (ao vivo, contínua, janela em segundos, tempo real), com as escolhas do professor ao salvar |
| `flow` | Só no FastSim: o fluxo de potência ou o curto-circuito das regiões do SEP, desenhado sobre o diagrama, como lista `[região, resultado]` |

## As partes entre si

As partes de um grupo conversam por um `BroadcastChannel` (`eevl-lesson-<grupo>`), já que estão no mesmo site:

| Mensagem | Quando |
| --- | --- |
| `{type: 'model', model}` | Alguém mudou o modelo numa parte, como um parâmetro. As outras passam a usar esse modelo, e os gráficos delas mostram que são anteriores à edição |
| `{type: 'state', state}` | Uma simulação terminou numa parte: transitória (e a análise depois dela), varredura CC ou CA, dinâmica RMS ou fluxo de potência das regiões. As outras mostram o resultado, sem simular. Uma simulação ao vivo que alguém para (a contínua só termina assim) manda o que gravou até ali: as figuras e o resumo dos sinais ao vivo na workspace |
| `{type: 'live', model, figures}` | Uma simulação ao vivo está em andamento numa parte: as figuras dela, até quatro vezes por segundo. As outras só trocam as figuras, se estiverem com o mesmo modelo; a workspace delas muda quando a simulação termina ou é parada |
| `{type: 'restore'}` | **Voltar ao início** numa parte: todas voltam |
| `{type: 'ask', id}` | Uma parte abriu depois das outras, por exemplo num slide adiante: pede o que elas mostram agora. Uma parte que já mudou desde o início responde com `{type: 'state', state, to: id}`, e só a que perguntou aplica a primeira resposta, que pode demorar até 15 s no FastSim |
| `{type: 'same', to: id, from}` | Resposta da parte `from`, que não tem o que mandar: mostra o início ou está simulando. Não muda a ordem das mensagens, e uma resposta com `state` ainda vale |

Enquanto não sabe o que as outras mostram, a parte que perguntou marca a página com `data-picture="wait"`, para o [retrato do PDF](LESSON-VIEW.md#o-retrato-para-o-pdf) não sair antes do resultado. Ela sabe quando chega um `state`, ou quando as `others` partes responderam `same`, cada uma contada uma vez. Uma que fechou ou não responde segura a marca por no máximo 15 s no FastSim e 32 s no EEVL Scripts, e o retrato, por no máximo 15 s. Uma parte que ainda não sabe só responde às outras depois. A regra é `createLessonAsk`, em [`lesson-start.js`](../assets/js/lesson-start.js).

Só a parte em que se aperta ▶ simula.

Cada mensagem leva `at`, o momento em que saiu (o relógio é o mesmo para os quadros de um navegador). Uma parte descarta a mensagem mais antiga que a última que enviou ou recebeu. Assim, o resultado de uma execução que chega atrasado não cobre uma edição ou um **Voltar ao início** que veio depois. Uma edição conta a partir do momento em que é digitada, antes de ser enviada (o envio espera a pessoa parar de digitar). Se chega o resultado ou o modelo de outra parte enquanto uma edição espera, a edição sai primeiro e a mensagem que chegou é descartada. **Voltar ao início** vale sobre a edição que espera. Além disso, uma parte só envia o resultado se nada mudou entre o início e o fim da execução (um início, um **Voltar ao início**, o que outra parte enviou) e se o modelo ainda é o que ela simulou.

## O que fica na aula

- **Salvar como início do slide** só existe no editor da aula (`setup=1`). Espera a simulação terminar. Depois de salvar, **Voltar ao início** leva ao que foi salvo.
- O que se muda no slide durante a aula fica nos quadros: só o salvar do professor chega à aula.

O roteiro de navegador é `scripts/check-fastsim-lesson-browser.mjs`, com a página `tests/browser/lesson-host.html`, que faz o papel da aula.

## No EEVL Scripts

A base é o próprio script: o texto que o professor escreveu e rodou, com as figuras e a workspace que a execução deixou na tela. O código está em [`experiments/scripts/lesson-core.js`](../experiments/scripts/lesson-core.js) (as partes e a workspace guardada, sem DOM) e no fim de [`experiments/scripts/app.js`](../experiments/scripts/app.js).

- **`code`**: o editor do script, que pode ser editado e rodado no slide. Uma edição vai para as outras partes como `{type: 'model', model}`, com o texto do script.
- **`figure`**: a figura N, na ordem das abas do painel de figuras, sem as abas.
- **`workspace`**: a tabela da workspace, só com as variáveis de `vars`.

Cada parte tem a interface reduzida do celular, em qualquer largura: sem cabeçalho, Command Window, depuração nem breakpoints. ▶ roda o script inteiro numa sessão nova (workspace vazia, como a execução que fez o início), com **Run**, que mostra na workspace o que o script exibe; **Fast Run** não mostra nada na workspace, e por isso o professor deve usar **Run** antes de salvar. As figuras da execução tomam o lugar das que estavam na tela, como em todo Run. Um erro da execução aparece sobre a parte, que não tem Command Window. Quando o código muda depois do resultado que a parte mostra (uma edição aqui ou em outra parte), um aviso no canto diz que o resultado é anterior à edição do código, até a próxima execução ou **Voltar ao início**. O início de uma parte não entra na sessão: a workspace aparece na tabela, mas a próxima execução começa vazia.

O `state` do Scripts:

```json
{"version": 1, "app": "scripts", "model": "k = 2\n…", "figures": {"active": 1, "figures": […]}, "workspace": [{"name": "k", "value": 2}, {"name": "y", "summary": {"size": [1, 50], "class": "double", "complex": false, "min": 0, "max": 2, "first": […]}}], "notation": {"mode": "latex", "names": […]}}
```

| Campo | O que é |
| --- | --- |
| `model` | O texto do script |
| `figures` | O estado do painel de figuras, reduzido por `lessonFigures`, como no FastSim |
| `workspace` | Uma linha por variável da workspace: `{name, value}` para um valor pequeno (número, lógico, texto de até 4.000 caracteres, matriz de até 6 elementos, com `re`, `im` e `logical`) e `{name, summary}` para os outros, com o que a tabela mostra deles: tamanho, classe, mínimo, máximo e os primeiros elementos; numa estrutura, os campos; numa tabela, os nomes e tipos das colunas. `decl: 'int'` numa variável declarada `int`. Como a aula guarda só números finitos, `Inf`, `-Inf` e `NaN` vão como `{"$num": "Inf"}` |
| `notation` | Opcional: a notação dos nomes da workspace (LaTeX de letras gregas e índices), quando o script a mudou |

Entre as partes, um `state` pode levar também `stale: true`: o resultado é anterior ao código que vai junto. A aula nunca o recebe.

O roteiro de navegador é `scripts/check-scripts-lesson-browser.mjs`, com a mesma página `tests/browser/lesson-host.html`.

## No EEVL Lecture

A aula guarda cada simulação uma vez, depois dos slides, e cada parte é um objeto que a cita (`data-sim`, `data-sim-part`, `data-sim-figure`, `data-sim-vars`). O formato está em [Partes de uma simulação](EEVL-LECTURE-FORMAT.md#partes-de-uma-simulação), e o código em [`assets/js/lecture/sim.js`](../assets/js/lecture/sim.js).

- **No editor.** Na aba Arquivos, um `.evlm` oferece **Simulação no slide, em partes**: a aula ganha a simulação, só com o modelo, e o circuito entra no slide. Um script do EEVL Scripts (`.evls` ou `.m`) oferece o mesmo, ao lado de inserir o código como bloco, e a parte que entra é o código. Nas propriedades da parte, o professor escolhe a parte, o número da figura e, na workspace, as variáveis que aparecem (todas marcadas: o atributo não é gravado). **Preparar início do slide** abre o aplicativo inteiro (`setup=1`) numa janela, com o início da aula; a cada **Salvar como início do slide**, o novo início vai para a simulação, e vale para todas as partes dela. **Adicionar parte** põe outra parte da mesma simulação no slide; recortar e colar a leva a outro slide, ainda ligada. Tudo pode ser desfeito. Quando basta o desenho, sem simulação, o mesmo menu oferece **Desenho do circuito (sem simulação)**, uma imagem vetorial; numa parte `circuit` do FastSim, **Trocar por desenho estático** a troca por essa imagem, que guarda a simulação para **Voltar para a simulação** ([formato](EEVL-LECTURE-FORMAT.md#o-desenho-no-lugar-do-circuito)).
- **Na apresentação** (na prévia do editor, na tela do modo apresentador e no arquivo salvo), cada parte abre o aplicativo do site no seu quadro (no editor, a cópia local do site) com `part`, `figure`, `vars` e `group`, e responde a `eevl-lesson-ready` com `eevl-lesson-start` e o início da simulação, enviado só para a origem do site. Os quadros de uma página abrem um depois do outro, cada um quando o anterior disse que está pronto (ou depois de 30 s). O grupo é um por simulação e início, e por página aberta: duas abas da mesma aula não se misturam. Uma parte só abre quando se chega ao slide dela; a que já abriu continua rodando em outro slide. Quando o modo apresentador escreve a aula de novo, uma parte cujo slide, atributos e início não mudaram continua com o seu quadro.

O roteiro de navegador da aula é `scripts/check-lecture-sim-parts-browser.mjs`.
