# EEVL Lecture — interface do editor

Ajustes pedidos na [PR #537](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/537#issuecomment-7960102603), antes da integração dos simuladores.

## Botões

A primeira versão usava uma barra só de ícones, igual à do FastSim e do Scripts. Quem monta uma aula nem sempre conhece esses ícones, então o Lecture passou a mostrar **ícone e nome** nos botões. Os ícones continuam os de `assets/js/ui/icons.js`.

| Lugar | O que fica |
| --- | --- |
| Topo | Arquivo, desfazer, refazer, Leitura, Salvar e Apresentar |
| Paleta, à esquerda | O que entra no slide: Texto, Equação, Imagem, Formas, Seta, Aplicativos, Código, Só leitura. No fim, Tema |
| Abaixo do slide | Miniaturas, Novo slide, mover, organizar e excluir |
| Direita | Propriedades do objeto selecionado. Sem seleção, os títulos da aula e do slide |

Desfazer, refazer e os botões que movem, organizam e excluem slides ficam sem nome escrito. O nome aparece como dica com o ponteiro. Em desfazer e refazer, também com o foco do teclado, e Escape o esconde. Posição e tamanho ficam recolhidos no painel, pois arrastar resolve a maioria dos casos. As miniaturas e as propriedades podem ser recolhidas pelos botões do rodapé.

Até 900 px de largura, a paleta vai para baixo, ao alcance do polegar, e rola na horizontal. Miniaturas e propriedades começam fechadas, e apenas um dos painéis fica aberto por vez. Selecionar um objeto abre as propriedades.

A página ocupa a altura da janela, e a escala do slide considera largura e altura. A área de 960 por 540 aparece inteira, e um slide mais alto rola no palco.

## Apresentar

O botão Apresentar, ou F5, abre a aula no slide atual, com as alterações ainda não salvas. Escape ou o botão ✕ volta ao editor no slide em que a apresentação parou. O histórico e as alterações pendentes permanecem.

A [apresentação](../experiments/lecture-l2/presentation.js) monta a mesma página do aluno, lê seu conteúdo como dado inerte e o coloca em um quadro vazio. O motor roda a partir do editor. Nenhum script da página é executado, e a CSP do editor não muda. Imagens vinculadas por caminho não aparecem nessa prévia.

## Edição no slide

Um duplo clique, ou Enter com o objeto selecionado, abre um [campo sobre o slide](../experiments/lecture-l2/inline-edit.js) para título, texto, célula, rótulo de forma e código. O campo usa as mesmas marcas do painel lateral. Em uma equação, ele mostra só o LaTeX e fica abaixo do desenho. Escape fecha o campo e mantém o que foi escrito. Um objeto com vários textos continua no painel lateral.

## Início

O editor começa com uma aula em branco, já com o tema do professor, se houver. O exemplo abre pelo menu Arquivo ou pelo endereço, com `?example=sistemas-arquivos`.

## Reprodução

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-usability-browser.mjs
```

O roteiro repete o percurso da PR #537: aula de dois slides, com a equação conferida no editor, na apresentação e no HTML reaberto. As medidas de celular são de janela e toque emulados no Chrome, sem aparelho físico. Firefox e Safari ainda requerem teste.
