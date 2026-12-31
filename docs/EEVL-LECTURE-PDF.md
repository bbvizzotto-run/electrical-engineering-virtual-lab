# EEVL Lecture — exportar PDF

A aula inteira vira um PDF para estudar, imprimir ou guardar, em dois modos: **slides**, com uma página por slide, e **leitura**, em texto corrido no papel A4. Os simuladores saem como estão na tela. É a etapa L10a do [plano](EEVL-LECTURE-PLAN.md). O HTML continua sendo o original.

## Usar

- **No editor:** menu Mais, **Exportar PDF dos slides** ou **Exportar PDF da leitura**. Vale a aula como está na tela, também sem salvar, e nada muda nela.
- **Na aula do aluno:** botão ⋯ da barra, **PDF dos slides** ou **PDF da leitura**. Não importa o modo em que a aula está aberta.

Nos dois casos abre a janela de impressão do navegador, e nela se escolhe **Salvar como PDF**. O destino e a confirmação são do navegador. O nome sugerido é o da aula, com o modo: `Aula - slides` ou `Aula - leitura`. Ao fechar a janela, também ao cancelar, a tela volta ao modo e ao ponto em que estava.

No celular, a barra não tem espaço para o botão de tela cheia, que fica no mesmo menu ⋯.

## O que vai para o papel

| | Slides | Leitura |
| --- | --- | --- |
| Papel | 960 × 540, uma página por slide | A4 em pé, sem página nova a cada slide |
| Itens que esperam um clique | Todos, sem repetir páginas | Todos |
| Objeto só dos slides | Sim | Não |
| Texto de leitura | Não | Sim |

- Ficam de fora: anotações do apresentador, slides ocultos, narração, barra e botões.
- **Questões** saem em branco, com as pistas, os comentários e a solução escondidos, mesmo que o aluno já tenha respondido. As respostas dele continuam na tela. Uma calculada sai com os valores que estão na tela. Para imprimir com as respostas, use a impressão do navegador (Ctrl+P).
- Um slide mais alto que a página diminui até a metade para caber nela. Se nem assim couber, continua em outra página.
- O que passaria da caixa e teria barra de rolagem na tela aparece inteiro, e pode cobrir o que está abaixo.
- Na leitura, uma tabela, figura, questão ou bloco de código que cabe numa página não é dividido.
- Textos podem ser pesquisados e copiados. Equações, formas e figuras SVG continuam vetoriais, mas uma equação não é texto.
- As cores do tema são mantidas, também num tema escuro.

## Simuladores

Cada simulador vira um **retrato** do que mostra naquele momento, com o que o aluno mudou: valores, circuito, gráficos e resultados. Vale também para os slides que não estão na tela. O texto do retrato pode ser pesquisado, e as linhas são vetoriais; só um desenho em `canvas` vira imagem de pontos.

- **Nada é executado.** Uma simulação ao vivo continua, e o PDF tem o instante do retrato. As partes de uma mesma simulação são retratadas juntas.
- **Simulador que ainda não foi aberto:** abre só para o retrato, com o que o professor preparou ou com o que as outras partes da simulação mostram, e fecha depois. Uma figura sem resultado sai sem resultado.
- **No editor**, os simuladores abrem com o que está guardado na aula.
- Enquanto isso, uma tela avisa **Preparando os simuladores para o PDF…**, com **Cancelar** (ou Esc). Cancelar também desiste do que ainda estava abrindo: uma resposta do site que chegue depois não abre nada. Um simulador que já mostrava o aviso de falha volta com ele.
- **Sem internet**, os aplicativos do site saem só com o título e o endereço, e um aviso diz quais. Os que estão dentro do arquivo saem normalmente.
- O retrato tem o tamanho do quadro no slide, nos dois modos. O que só aparece rolando o quadro não aparece no PDF.
- Um campo de senha sai com pontos, como na tela.
- Um aplicativo que abre com a página completa, sem o modo compacto, não sabe fazer o retrato: sai como o navegador o imprime, depois de uma espera de 10 s.
- A preparação leva no máximo 2 minutos. O simulador que não respondeu até aí sai como o navegador o imprime, ou só com o título e o endereço, se ainda não tinha aberto.

Esconder no PDF não protege o HTML: quem tem o arquivo da aula pode ler o que está nele.

## Arquitetura

- [`player.js`](../assets/js/lecture/player.js): `exportPaper` espera imagens, fontes e as opções calculadas por script, por no máximo 10 s, troca o modo só para a impressão e desfaz a troca em `afterprint`. Se o navegador não avisa que começou a imprimir, o menu diz isso.
- [`question-view.js`](../assets/js/lecture/question-view.js): `papers` dá uma cópia sem respostas de cada questão, que ocupa o lugar dela no papel.
- [`page.js`](../assets/js/lecture/page.js): as regras do papel. São as mesmas da impressão comum.
- [`lesson-picture.js`](../assets/js/lesson-picture.js): o retrato, feito pela própria aplicação, porque a aula não alcança a página de outro site. É um SVG com as caixas, os textos, os desenhos e as letras da página, sem script nem endereço externo. A aula pede por [mensagem](LESSON-VIEW.md#o-retrato-para-o-pdf) e o mostra num `<img>`, onde o navegador não executa nem carrega nada. Em `player.js`, `takePictures` põe todos os slides na janela, atrás da tela de aviso, porque um quadro fora da vista não tem tamanho e não desenha. O que abriu só para isso fecha com `eevlCloseApp`, que cada quadro recebe ao abrir e que invalida a tentativa em andamento.
- [`presentation.js`](../experiments/lecture-l2/presentation.js): `printLecture` põe a aula num quadro fora da vista, só enquanto a janela está aberta. Nenhum script da aula roda, e nada é enviado para fora.

## Limitações

- **Simuladores:** uma aula salva pede o retrato ao site, então depende da versão publicada dele. Uma aula salva antes desta versão imprime os simuladores como antes. A impressão comum do navegador (Ctrl+P) não faz retratos.
- Não há geração direta do arquivo, sem a janela do navegador, nem opção de tema claro para economizar tinta.
- **Firefox:** o conteúdo e o número de páginas são os do Chrome, mas um título pode ficar sozinho no fim da página da leitura. No teste automático, sem a janela, o papel dos slides foi A4 deitado, com o slide no canto; com a janela não foi verificado.
- **[Pendente]** Safari, iPhone, Android e Moodle, e os retratos no Firefox. Num quadro que não deixa imprimir, o menu pede para abrir o arquivo da aula.

## Reprodução

```text
node scripts/check-lecture-pdf-browser.mjs
node scripts/check-lecture-pdf-apps-browser.mjs
```

O segundo teste altera aplicativos e roda simulações do FastSim e do EEVL Scripts numa aula salva, gera os PDFs e confere o estado de cada retrato, a execução ao vivo, a falta do site, o cancelamento, também com a resposta do site segurada até depois dele, e o editor. Os textos dos simuladores são procurados no próprio arquivo PDF ([`pdf-text.mjs`](../scripts/lib/pdf-text.mjs)). O primeiro gera os PDFs no Chrome e confere páginas, tamanho do papel, textos privados, respostas, ordem da leitura e a volta da tela. Também foram gerados arquivos de verdade, pelo destino "Salvar como PDF" do Chrome e do Firefox 162, com uma aula de nove slides com equações, código, diagrama, tabela, questões e tema próprio.
