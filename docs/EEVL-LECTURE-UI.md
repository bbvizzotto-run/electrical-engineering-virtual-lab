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

## Barra do objeto

O objeto selecionado mostra uma pequena barra ao lado, que não cobre as alças:

| Ação | Tecla | Efeito |
| --- | --- | --- |
| Duplicar | Ctrl+D | Cópia logo depois, um pouco deslocada quando há posição |
| Mover para cima e para baixo | | Muda a ordem no texto, que também é a ordem da leitura |
| Enviar para trás e trazer para a frente | | No lugar das anteriores quando o objeto tem posição |
| Excluir | Delete | Remove o objeto; desfazer o recupera |

Abaixo do slide há também **Duplicar slide**. As cópias recebem identificadores novos, e um link interno do slide passa a apontar para a cópia.

## Modelos

O botão **Modelos** mostra nove slides prontos, desenhados com o tema da aula: abertura, tópicos, duas colunas, tabela, equação, passo a passo, código, exercício e referências. Os textos dizem o que escrever em cada lugar, no idioma da aula. O modelo entra como novo slide depois do atual, ou preenche o atual se ele estiver vazio. Um título já escrito é mantido. Tópicos e Exercício já trazem um texto que só aparece no [modo leitura](EEVL-LECTURE-READING.md).

Os modelos estão em [`templates.js`](../assets/js/lecture/templates.js). O slide criado é comum: o arquivo não guarda de qual modelo veio.

## Apresentar

O botão Apresentar, ou F5, abre a aula no slide atual, com as alterações ainda não salvas. Escape ou o botão ✕ volta ao editor no slide em que a apresentação parou. O histórico e as alterações pendentes permanecem.

A [apresentação](../experiments/lecture-l2/presentation.js) monta a mesma página do aluno, lê seu conteúdo como dado inerte e o coloca em um quadro vazio. O motor roda a partir do editor. Nenhum script da página é executado, e a CSP do editor não muda. Imagens vinculadas por caminho não aparecem nessa prévia.

## Edição no slide

Um duplo clique, ou Enter com o objeto selecionado, abre um [campo sobre o slide](../experiments/lecture-l2/inline-edit.js) para título, texto, célula, rótulo de forma e código. O campo usa as mesmas marcas do painel lateral. Em uma equação, ele mostra só o LaTeX e fica abaixo do desenho. Escape fecha o campo e mantém o que foi escrito. Um objeto com vários textos continua no painel lateral.

## Conferir aula e instruções para IA

**Arquivo → Conferir aula** mede cada slide e lista o que passa da área, textos maiores que o objeto, imagens sem descrição ou em arquivo separado, aplicativos fora do catálogo e slides em que só o título aparece. A medida é a mesma da apresentação, e o roteiro compara as duas. A conferência não avalia o conteúdo nem o contraste. Um clique leva ao item. A lista pode ser copiada e entregue à IA que montou a aula. Ao abrir um arquivo com avisos, o rodapé informa.

**Arquivo → Instruções para IA** copia o [guia](EEVL-LECTURE-AI.md), que basta sozinho em uma conversa com qualquer assistente.

## Início

O editor começa com uma aula em branco, já com o tema do professor, se houver. O exemplo abre pelo menu Arquivo ou pelo endereço, com `?example=sistemas-arquivos`.

## Reprodução

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-usability-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-templates-browser.mjs
```

O roteiro repete o percurso da PR #537: aula de dois slides, com a equação conferida no editor, na apresentação e no HTML reaberto. As medidas de celular são de janela e toque emulados no Chrome, sem aparelho físico. Firefox e Safari ainda requerem teste.
