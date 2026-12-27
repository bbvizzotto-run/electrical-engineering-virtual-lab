# Simulações num slide: o início que a aula guarda

O EEVL FastSim (e, em seguida, o EEVL Scripts) pode ficar num slide do [EEVL Lecture](EEVL-LECTURE-L5.md) numa versão enxuta: o diagrama, os gráficos e **Executar**, lado a lado. A aula guarda onde a simulação começa, com o modelo e os gráficos já simulados, e o slide abre com o gráfico na tela, sem simular.

O código comum está em [`assets/js/lesson-start.js`](../assets/js/lesson-start.js).

## O endereço

| Parâmetro | Significado |
| --- | --- |
| `lesson=1` | Versão enxuta, para um slide |
| `lang`, `theme` | Idioma e tema claro ou escuro da aula. A escolha que o leitor fez no site não é lida nem alterada |
| `setup=1` | Janela do editor da aula: o aplicativo inteiro fica, para o professor montar e rodar o modelo, com **Salvar como início do slide** |

Num slide, a página não registra o service worker, para que uma atualização não a recarregue durante a aula, e o tour não aparece.

## As mensagens

O início é grande demais para o endereço, então a aula e o aplicativo conversam por `postMessage`:

| De | Para | Mensagem |
| --- | --- | --- |
| Aplicativo | Aula | `{type: 'eevl-lesson-ready'}`: pode receber um início |
| Aula | Aplicativo | `{type: 'eevl-lesson-start', state}`: onde começar, e para onde **Voltar ao início** leva |
| Aplicativo | Aula | `{type: 'eevl-lesson-save', state}`: o professor salvou o que está na tela como início do slide |

O aplicativo só aceita mensagens da janela que contém o quadro. Ele envia para a aula com destino `'*'`, porque a aula pode ser um arquivo do computador ou uma página do Moodle; o que vai é o modelo do professor.

O `state` tem `version: 1`, o aplicativo (`app`), o modelo e as figuras:

| Campo | O que é |
| --- | --- |
| `model` | No FastSim, o texto `.evlm` do modelo |
| `figures` | O estado do painel de figuras (`exportState` de `assets/js/ui/figures/figures.js`), com cada curva reduzida a no máximo 4.000 pontos (mantendo o envelope) e 6 algarismos significativos, em arrays comuns (`lessonFigures`) |

## O comportamento

- **Executar** simula com o que está na tela, para o professor e os alunos.
- **↺ Voltar ao início** volta ao modelo e aos gráficos do início do slide. Sem início salvo, fica desativado.
- **Salvar como início do slide** só existe no editor da aula (`setup=1`). Espera a simulação terminar. Depois de salvar, **Voltar ao início** leva ao que foi salvo.
- O que se muda no slide durante a aula fica no aplicativo: só o salvar do professor chega à aula.

O roteiro de navegador é `scripts/check-fastsim-lesson-browser.mjs`, com a página `tests/browser/lesson-host.html`, que faz o papel do slide.
