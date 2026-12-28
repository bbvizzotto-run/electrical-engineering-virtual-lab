# Simulações num slide: as partes e o início que a aula guarda

O EEVL FastSim (e, em seguida, o EEVL Scripts) pode entrar nos slides do [EEVL Lecture](EEVL-LECTURE-L5.md) em partes, cada uma no seu quadro: o circuito, uma figura, a workspace e os parâmetros. O professor coloca cada parte onde quiser, até em slides diferentes (a figura 1 num lugar, a FFT em outro). Em slides diferentes, as partes continuam ligadas: uma execução num slide aparece no outro, e uma parte que só abre quando se chega ao slide dela mostra o que já foi feito na aula, não o início. Todas partem da mesma base: um `.evlm` que o professor já montou e simulou. A aula guarda essa base uma vez, com o modelo, os gráficos e a workspace, e cada parte abre já com o resultado na tela, sem simular.

O código comum está em [`assets/js/lesson-start.js`](../assets/js/lesson-start.js). O mecanismo é o mesmo para qualquer aplicativo do site: cada um diz quais partes tem, e `figure` e `vars` valem para os que têm figuras e workspace. O FastSim é o primeiro, e o EEVL Scripts vem em seguida.

## O endereço

| Parâmetro | Significado |
| --- | --- |
| `lesson=1` | Num slide |
| `lang`, `theme` | Idioma e tema claro ou escuro da aula. A escolha que o leitor fez no site não é lida nem alterada |
| `setup=1` | Janela do editor da aula: o aplicativo inteiro fica, para o professor montar e rodar o modelo, com **Salvar como início do slide** |
| `part` | A parte que o quadro mostra. No FastSim: `circuit` (o diagrama; é a parte quando não há `part`), `figure`, `workspace` ou `params` |
| `figure` | Na parte `figure`, qual figura, contando de 1 na ordem do painel de figuras (inclui as figuras da análise, como a FFT). O número segue valendo depois de uma nova execução |
| `vars` | Na parte `workspace`, os nomes das variáveis que aparecem, separados por vírgula. Sem `vars`, aparecem todas |
| `group` | As partes de uma mesma simulação no slide: letras, dígitos, `_` e `-`. A aula deve gerar um grupo por base e por página aberta, para que duas abas da mesma aula não se misturem |

A aula deve abrir os quadros de uma base um depois do outro, esperando cada um dizer que está pronto (`eevl-lesson-ready`): cada FastSim carrega centenas de módulos, e vários ao mesmo tempo esgotam as requisições do navegador (`net::ERR_INSUFFICIENT_RESOURCES`).

Num slide, a página não registra o service worker, para que uma atualização não a recarregue durante a aula, e o tour não aparece.

Na parte `circuit`, o diagrama mostra o trecho que estava na tela do editor da aula quando o professor salvou, inteiro e com o mesmo centro, no formato do quadro. Na parte `params`, só a tabela de parâmetros aparece: os nomes ficam como o professor escreveu, e os valores podem mudar.

## A barra sobre a parte

**▶ Executar** (ou **■ Parar**, durante a simulação) e **↺ Voltar ao início** ficam sobre cada parte, no canto de baixo, e aparecem quando o ponteiro passa sobre ela, como num vídeo. No toque, aparecem por alguns segundos. Durante a simulação, a barra fica visível.

## As mensagens com a aula

O início é grande demais para o endereço, então a aula e o aplicativo conversam por `postMessage`:

| De | Para | Mensagem |
| --- | --- | --- |
| Aplicativo | Aula | `{type: 'eevl-lesson-ready', parts}`: pode receber um início. `parts` lista as partes que o aplicativo oferece, para o editor da aula (no FastSim, `circuit`, `figure`, `workspace` e `params`) |
| Aula | Aplicativo | `{type: 'eevl-lesson-start', state}`: onde começar, e para onde **Voltar ao início** leva |
| Aplicativo | Aula | `{type: 'eevl-lesson-save', state}`: o professor salvou o que está na tela como início do slide |

O aplicativo só aceita mensagens da janela que contém o quadro, ou de uma janela acima dela: o editor da aula apresenta a aula num quadro da sua própria página e envia o início com a sua janela (uma mensagem vem da página cujo código a envia). Uma janela acima já pode levar o quadro para outro endereço, então nada novo é concedido. Ele envia para a aula com destino `'*'`, porque a aula pode ser um arquivo do computador ou uma página do Moodle; o que vai é o modelo do professor. A aula dá o mesmo início a todas as partes da base.

O `state` tem `version: 1` e o aplicativo (`app`):

| Campo | O que é |
| --- | --- |
| `model` | No FastSim, o texto `.evlm` do modelo |
| `figures` | O estado do painel de figuras (`exportState` de `assets/js/ui/figures/figures.js`), com cada curva reduzida a no máximo 4.000 pontos (mantendo o envelope) e 6 algarismos significativos, em arrays comuns (`lessonFigures`) |
| `workspace` | As linhas da workspace: nome, tipo, tamanho, mínimo, máximo e último valor (os valores inteiros só nas variáveis de até 6 elementos) |
| `view` | O trecho do diagrama na tela do editor: `{x, y, w, h}` |
| `flow` | O fluxo de potência ou o curto-circuito das regiões do SEP, desenhado sobre o diagrama, como lista `[região, resultado]` |

## As partes entre si

As partes de um grupo conversam por um `BroadcastChannel` (`eevl-lesson-<grupo>`), já que estão no mesmo site:

| Mensagem | Quando |
| --- | --- |
| `{type: 'model', model}` | Alguém mudou o modelo numa parte, como um parâmetro. As outras passam a usar esse modelo, e os gráficos delas mostram que são anteriores à edição |
| `{type: 'state', state}` | Uma simulação terminou numa parte: transitória (e a análise depois dela), varredura CC ou CA, dinâmica RMS ou fluxo de potência das regiões. As outras mostram o resultado, sem simular |
| `{type: 'restore'}` | **Voltar ao início** numa parte: todas voltam |
| `{type: 'ask', id}` | Uma parte abriu depois das outras, por exemplo num slide adiante: pede o que elas mostram agora. Uma parte que já mudou desde o início responde com `{type: 'state', state, to: id}`, e só a que perguntou aplica a primeira resposta |

Só a parte em que se aperta ▶ simula.

Cada mensagem leva `at`, o momento em que saiu (o relógio é o mesmo para os quadros de um navegador). Uma parte descarta a mensagem mais antiga que a última que enviou ou recebeu. Assim, o resultado de uma execução que chega atrasado não cobre uma edição ou um **Voltar ao início** que veio depois. Uma edição conta a partir do momento em que é digitada, antes de ser enviada (o envio espera a pessoa parar de digitar). Se chega o resultado ou o modelo de outra parte enquanto uma edição espera, a edição sai primeiro e a mensagem que chegou é descartada. **Voltar ao início** vale sobre a edição que espera. Além disso, uma parte só envia o resultado se nada mudou entre o início e o fim da execução (um início, um **Voltar ao início**, o que outra parte enviou) e se o modelo ainda é o que ela simulou.

## O que fica na aula

- **Salvar como início do slide** só existe no editor da aula (`setup=1`). Espera a simulação terminar. Depois de salvar, **Voltar ao início** leva ao que foi salvo.
- O que se muda no slide durante a aula fica nos quadros: só o salvar do professor chega à aula.

O roteiro de navegador é `scripts/check-fastsim-lesson-browser.mjs`, com a página `tests/browser/lesson-host.html`, que faz o papel da aula.

## No EEVL Lecture

A aula guarda cada simulação uma vez, depois dos slides, e cada parte é um objeto que a cita (`data-sim`, `data-sim-part`, `data-sim-figure`, `data-sim-vars`). O formato está em [Partes de uma simulação](EEVL-LECTURE-FORMAT.md#partes-de-uma-simulação), e o código em [`assets/js/lecture/sim.js`](../assets/js/lecture/sim.js).

- **No editor.** Na aba Arquivos, um `.evlm` oferece **Simulação no slide, em partes**: a aula ganha a simulação, só com o modelo, e o circuito entra no slide. Nas propriedades da parte, o professor escolhe a parte, o número da figura e, na workspace, as variáveis que aparecem (todas marcadas: o atributo não é gravado). **Preparar início do slide** abre o FastSim inteiro (`setup=1`) numa janela, com o início da aula; a cada **Salvar como início do slide**, o novo início vai para a simulação, e vale para todas as partes dela. **Adicionar parte** põe outra parte da mesma simulação no slide; recortar e colar a leva a outro slide, ainda ligada. Tudo pode ser desfeito. Quando basta o desenho, sem simulação, o mesmo menu oferece **Desenho do circuito (sem simulação)**, uma imagem vetorial; numa parte `circuit`, **Trocar por desenho estático** a troca por essa imagem, que guarda a simulação para **Voltar para a simulação** ([formato](EEVL-LECTURE-FORMAT.md#o-desenho-no-lugar-do-circuito)).
- **Na apresentação** (na prévia do editor, na tela do modo apresentador e no arquivo salvo), cada parte abre o FastSim do site no seu quadro (no editor, a cópia local do site) com `part`, `figure`, `vars` e `group`, e responde a `eevl-lesson-ready` com `eevl-lesson-start` e o início da simulação, enviado só para a origem do site. Os quadros de uma página abrem um depois do outro, cada um quando o anterior disse que está pronto (ou depois de 30 s). O grupo é um por simulação e início, e por página aberta: duas abas da mesma aula não se misturam. Uma parte só abre quando se chega ao slide dela; a que já abriu continua rodando em outro slide. Quando o modo apresentador escreve a aula de novo, uma parte cujo slide, atributos e início não mudaram continua com o seu quadro.

O roteiro de navegador da aula é `scripts/check-lecture-sim-parts-browser.mjs`.
