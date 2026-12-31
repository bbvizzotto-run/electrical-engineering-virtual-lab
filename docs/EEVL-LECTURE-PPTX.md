# EEVL Lecture: importar PowerPoint, ensaio e escolha (L1c.0)

**Estado: ensaio feito, importador ainda não.** O editor não abre `.pptx`. Este documento diz qual biblioteca usar, por quê e o que falta. A decisão de incorporar é do autor do projeto. Tudo o que está aqui foi **[Verificado por execução]** em 31/12/2026, no Chrome, sob a mesma CSP do editor, salvo onde está escrito **[Pendente]**.

## Recomendação

Usar a parte de leitura do **[PPTX2HTML](https://github.com/g21589/PPTX2HTML)** (MIT, commit `c8a96eb`, sem dependências), com uma alteração pequena e um adaptador nosso, em um Worker e carregado só quando o professor importa.

- É a única das seis que resolve, no modelo, tamanho herdado do mestre e posição dentro de grupos, e uma das duas que leem as anotações.
- Funciona sem documento (DOM), por isso cabe em um Worker.
- As 633 apresentações públicas válidas viraram aulas aceitas pelo Lecture, sem nenhuma recusa.
- As equações do Office chegam a LaTeX com um conversor nosso de 76 linhas.

Não usar a parte que desenha a apresentação (`renderSlides`): o Lecture já desenha os próprios objetos.

## As seis bibliotecas

Duas aulas próprias de 7 slides (16:9 e 4:3), com gabarito, têm 26 itens a preservar. Depois, 633 arquivos públicos de teste do Apache POI (`87d1039`) e do LibreOffice (`f8b1a3e`).

| Biblioteca | Versão | Itens certos no modelo | Texto | Imagens | Tempo: metade / 95% / pior | Tamanho (gzip) | Worker |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **PPTX2HTML** | `c8a96eb` | **24 de 26** | 99,9% | 99,8% | 2 / 8 / 348 ms | 138 KB (só leitura: 85 KB) | sim |
| pptx-parser (`@fefeding/ppt-parser` 1.0.39) | `d787039` | 20 | 91,9% | 96,3% | 8 / 36 / 893 ms | 165 KB | sim |
| pptx-viewer | `51f1cad` | 16 | 78,7% | 98,3% | 4 / 22 / 1940 ms | 17 KB | não |
| pptx-renderer 1.4.0 | `502a4a4` | 11 | 100% | 100% | 11 / 26 / 785 ms | 401 KB | não |
| PPTXjs 2.0.0 | `1a46ed1` | 8 | 83,9% | 65,1% | 2 / 8 / 379 ms | 80 KB | sim |
| pptx-to-html 1.1.3 | `c074c85` | 3 | 100% | 99,0% | 5 / 29 / 902 ms | 48 KB | não |

Como ler a tabela:

- **"Itens certos no modelo" não é qualidade de desenho.** O pptx-renderer e o pptx-to-html resolvem estilos só ao desenhar. Para nós isso não serve, porque a aula precisa de objetos editáveis.
- "Texto" compara as letras lidas com as do XML dos slides, sem olhar a ordem.
- Os arquivos públicos são casos de teste, muitos com um só slide. **Não são aulas reais.**
- No PPTX2HTML original, os dois itens que faltam são os das equações. A alteração abaixo os resolve.

## Segurança

Onze arquivos feitos para atacar o leitor: imagem externa, HTML e SVG com script, entidades XML, XML malformado, 400 MB comprimidos, aninhamento profundo, ciclo de relações, arquivo cortado e arquivo que não é ZIP. **Nenhuma biblioteca executou código ou pediu algo à rede.**

O PPTX2HTML original tinha três falhas, que a alteração corrige:

| Caso | Original | Com a alteração |
| --- | --- | --- |
| 400 MB dentro do ZIP | Abre tudo, cerca de 1 s | Para no limite de 64 MB por parte |
| Aninhamento profundo no XML | 7,7 s até esgotar a pilha | Para no limite de 200 níveis |
| XML malformado em um slide | Perde conteúdo **sem avisar** | A parte aparece no relatório |

A alteração está em [`pptx2html.patch`](../scripts/benchmarks/lecture-pptx/pptx2html.patch): toca em sete arquivos e também conserva a equação em vez de trocá-la pela figura. Os endereços `javascript:` continuam no modelo como texto. Quem os recusa é o adaptador, que só aceita `http` e `https`, e depois a validação da aula.

## Do modelo à aula

O adaptador do ensaio ([`adapter.js`](../scripts/benchmarks/lecture-pptx/adapter.js)) escreve o HTML do Lecture, que passa pela leitura, validação e gravação de sempre. Leitor, adaptador, equações e gráficos somam 130 KB em gzip.

Nas 633 públicas (1.268 slides):

| Medida | Resultado |
| --- | --- |
| Aulas aceitas, e iguais depois de salvar e reabrir | 633 de 633 |
| Letras do modelo que estão na aula | 142.613 de 142.613 |
| Conversão e validação: metade / 95% / pior | 19 / 54 / 1.238 ms |
| Objetos com tipo próprio no Lecture | 6.046 de 8.402 (72%) |
| Desenhos em SVG: movem e mudam de tamanho, mas as linhas não são editadas | 2.356 (28%), 1.265 deles em um só arquivo |

"Tipo próprio" inclui 633 imagens. Em 476 arquivos não sobrou nenhum desenho.

**Equações do Office (OMML):** as 6 das aulas próprias saíram idênticas ao gabarito. De 104 equações reais, dos testes do LibreOffice para Word, todas geraram LaTeX aceito pelo KaTeX, e uma foi marcada como incompleta (colchetes duplos). Aceito pelo KaTeX não prova que o significado é o mesmo: essas 104 foram só lidas, sem gabarito.

**MathType:** só havia **um** arquivo real. Ele é reconhecido pelo tipo (`Equation.DSMT4`), a prévia em WMF aparece no lugar certo, e o relatório avisa que não é editável. Nenhuma biblioteca lê o conteúdo (MTEF), e isso não foi tentado aqui. js-cfb, mtef-go e mathtype_to_mathml ficam **[Pendentes]**.

### O que muda de aparência

Conferido lado a lado com o LibreOffice, em slides de sete apresentações (seis públicas e a própria de 16:9):

| No PowerPoint | Na aula |
| --- | --- |
| Linha simples, perto de 1,2 | 1,15, a opção mais próxima. Com o 1,4 padrão, 165 de 281 caixas de texto passavam da altura. Com 1,15 são 35, e 33 estão em uma só apresentação |
| Título sem negrito | Negrito, que é do tema do Lecture |
| Degradê | Uma cor |
| Fundo com imagem, padrão ou degradê | Não vem. Está no relatório |
| Conector em cotovelo ou curvo | Linha reta |
| Imagem espelhada | Sem o espelho |
| Imagem esticada em uma só direção | Mantém a proporção |
| Sombra, animação, transição | Não vêm |
| Gráfico | Figura em SVG |
| Cor de texto fora das nove do Lecture | A mais próxima |
| Fonte fora das disponíveis | A do tema |
| Formato 4:3 | Centrado no slide 16:9, com margens dos lados |

## Licenças e proveniência

- **PPTX2HTML**: MIT, © 2014 g21589. A versão atual foi reescrita em outubro de 2026, em grande parte com commits assinados por "Claude". É recente: convém fixar o commit e manter os nossos testes, sem contar com uma API estável.
- **As tabelas de formas não nasceram no projeto.** `presets.js` é gerado de um arquivo da norma ECMA-376 obtido no repositório do Apache POI, e `textwarps.js` de um obtido no do LibreOffice. Os dois não trazem aviso próprio de licença. **Antes de incorporar**, gerar as tabelas a partir do pacote oficial da ECMA e registrar os termos dele. A segunda só serve ao WordArt e pode sair.
- As outras: MIT, menos o pptx-renderer, que é Apache-2.0 e traz um componente MPL-2.0 (`mtx-decompressor`).

Nenhum código de terceiros ou apresentação pública entrou neste repositório. A exceção é o `pptx2html.patch`, que contém as linhas vizinhas do código alterado, sob a licença MIT acima.

## Para a primeira versão (L1c)

1. Resolver a origem das tabelas de formas e incorporar só a leitura, com licença e commit registrados.
2. Levar o adaptador e o conversor de equações para módulos com testes próprios, em um Worker com botão de cancelar.
3. Mostrar slides e relatório antes de abrir, sem trocar a aula atual.
4. Medir as caixas de texto no navegador e aumentar as que não couberem.
5. Trazer a imagem de fundo do slide, que é a perda mais visível.
6. Mostrar a figura quando a equação tiver algo desconhecido. O ensaio só avisa.

## O que não foi testado

- **Aulas reais de professores**, com MathType e equações: é o critério de aceitação da L1c.
- Comparação com imagens do próprio PowerPoint. A referência foi o LibreOffice.
- Firefox, Safari e celular.
- Questão, simulador, PDF e SCORM em uma aula importada.
- Arquivos `.ppt` antigos e apresentações com senha.

## Refazer o ensaio

Os arquivos estão em `scripts/benchmarks/lecture-pptx`. As bibliotecas e as apresentações públicas são baixadas à parte. Cada biblioteca vira um arquivo com o nome usado em `probes.js`, com `npx esbuild --bundle --minify --format=esm`.

```
python3 corpus.py <pasta>                                  # aulas próprias, arquivos hostis e gabarito
python3 truth.py <públicas> > truth.json                   # texto e imagens direto do XML
node run.mjs <bibliotecas> <pasta> <públicas> truth.json   # as seis
node lesson.mjs <bibliotecas> <públicas> publicas truth.json   # até a aula do Lecture
node equations.mjs <src do PPTX2HTML> <pasta de .docx>     # equações reais
```

`lesson.mjs` precisa de `lesson.js`, feito com o comando que está em `convert.js`.
