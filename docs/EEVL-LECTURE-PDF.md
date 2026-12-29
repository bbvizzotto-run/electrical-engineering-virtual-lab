# EEVL Lecture — exportar PDF

A aula inteira vira um PDF para estudar, imprimir ou guardar, em dois modos: **slides**, com uma página por slide, e **leitura**, em texto corrido no papel A4. É a primeira parte da etapa L10a do [plano](EEVL-LECTURE-PLAN.md). O HTML continua sendo o original.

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

Esconder no PDF não protege o HTML: quem tem o arquivo da aula pode ler o que está nele.

## Arquitetura

- [`player.js`](../assets/js/lecture/player.js): `exportPaper` espera imagens, fontes e as opções calculadas por script, por no máximo 10 s, troca o modo só para a impressão e desfaz a troca em `afterprint`. Se o navegador não avisa que começou a imprimir, o menu diz isso.
- [`question-view.js`](../assets/js/lecture/question-view.js): `papers` dá uma cópia sem respostas de cada questão, que ocupa o lugar dela no papel.
- [`page.js`](../assets/js/lecture/page.js): as regras do papel. São as mesmas da impressão comum.
- [`presentation.js`](../experiments/lecture-l2/presentation.js): `printLecture` põe a aula num quadro fora da vista, só enquanto a janela está aberta. Nenhum script da aula roda, e nada é enviado para fora.

## Limitações

- **Simuladores:** ainda não há instantâneo do estado atual. Um aplicativo fechado sai com o título e o endereço, como na impressão comum; um aberto na aula do aluno sai como o navegador o imprime. No PDF feito no editor, todos saem fechados. É a parte seguinte da L10a.
- Não há geração direta do arquivo, sem a janela do navegador, nem opção de tema claro para economizar tinta.
- **Firefox:** o conteúdo e o número de páginas são os do Chrome, mas um título pode ficar sozinho no fim da página da leitura. No teste automático, sem a janela, o papel dos slides foi A4 deitado, com o slide no canto; com a janela não foi verificado.
- **[Pendente]** Safari, iPhone, Android e Moodle. Num quadro que não deixa imprimir, o menu pede para abrir o arquivo da aula.

## Reprodução

```text
node scripts/check-lecture-pdf-browser.mjs
```

O teste gera os PDFs no Chrome e confere páginas, tamanho do papel, textos privados, respostas, ordem da leitura e a volta da tela. Também foram gerados arquivos de verdade, pelo destino "Salvar como PDF" do Chrome e do Firefox 162, com uma aula de nove slides com equações, código, diagrama, tabela, questões e tema próprio.
