# EEVL Lecture — convenção de HTML nativo, versão 1

O arquivo `.html` é a aula. O conteúdo editável fica na marcação do `main`. O programa reconstrói o modelo em memória ao abrir o arquivo. A mesma estrutura pode ser escrita por uma pessoa ou por um assistente, com o [guia para IA](EEVL-LECTURE-AI.md). O arquivo abre no navegador como conteúdo semântico em sequência.

## Estrutura mínima

```html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resposta de um circuito RC</title>
</head>
<body>
<main data-eevl-lecture-version="1" lang="pt-BR">
  <h1>Resposta de um circuito RC</h1>
  <section id="degrau">
    <h2>Entrada em degrau</h2>
    <div data-role="text" id="objetivo">
      <p>Compare a forma da curva em <a href="#medicao">medição</a>:</p>
      <ul>
        <li>o valor inicial</li>
        <li>o tempo de subida</li>
      </ul>
      <p>Anote os dois valores.</p>
    </div>
  </section>
  <section id="medicao">
    <h2>Medição da tensão</h2>
    <div data-role="text" id="equacao">
      <p>A constante de tempo é <code data-math="inline">\tau = RC</code>.</p>
    </div>
  </section>
</main>
</body>
</html>
```

| Parte | Regra |
| --- | --- |
| Aula | Um `main` com `data-eevl-lecture-version="1"`, `lang`, um `h1` de texto simples e pelo menos um `section`. Pode incluir `data-author` e `data-license`. |
| Slide | `section` com `id`, um `h2` de texto simples e seus objetos. A posição na marcação define a ordem de leitura. |
| Objeto | Elemento diretamente dentro do slide, com `id`. Elementos internos fazem parte do objeto. |
| IDs e referências | IDs únicos em toda a aula, em minúsculas e separados por hífen. Não altere o ID ao renomear o título. O destino de `href="#id"` deve ser um slide ou objeto da mesma aula. |
| Layout opcional | No elemento raiz do objeto, informe juntos `data-layout-x`, `data-layout-y`, `data-layout-width`, `data-layout-height` e `data-layout-layer`. Coordenadas no plano do slide, com dimensões positivas e camada inteira não negativa. A leitura em sequência segue a ordem da marcação. |
| Rotação opcional | `data-layout-rotation`, junto dos cinco atributos de layout: graus no sentido horário, em torno do centro da caixa. `x`, `y`, largura e altura descrevem a caixa antes do giro. Sem o atributo, a rotação é zero. Linhas e setas não aceitam rotação: elas são definidas pelas duas pontas. |
| Grupo opcional | `data-group` no elemento raiz do objeto: um nome na forma dos IDs, como `grupo-1`, igual em todos os membros. Vale só dentro do slide e não precisa ser único na aula. Não há grupo dentro de grupo. O membro precisa dos cinco atributos de layout e não pode ter `data-area`; notas e a lista de referências não entram. O grupo serve a quem edita e não muda a apresentação. No [modo leitura](EEVL-LECTURE-READING.md), um grupo que tem formas aparece inteiro como uma figura. O editor descarta um grupo com um só objeto. Versões do editor anteriores aos grupos recusam uma aula que tenha este atributo. |
| Layout de slide opcional | `data-layout` no `section`, posição no `h2` e `data-area` nos objetos. Só nesse caso o título pode ficar vazio, e as coordenadas partem de um ponto fixo. Veja [Layouts](EEVL-LECTURE-LAYOUTS.md#formato). |
| Tema opcional | Atributos `data-theme-*` no `main` ou no `section`. Os campos e valores estão em [Temas](EEVL-LECTURE-L2B.md). |
| Numeração opcional | `data-number-*` no `main`, `data-section` no `section`, `id` e `data-number` nas equações, `a[data-ref]` e fontes bibliográficas. Veja [Numeração e referências](EEVL-LECTURE-NUMBERING.md#formato). |
| Guias opcionais | `data-guides-x` (verticais, de 0 a 960) e `data-guides-y` (horizontais, de 0 a 540) no `main`: posições decimais separadas por espaço, a partir do canto superior esquerdo do slide, como em `data-guides-x="120 480"`. Servem só a quem edita e valem para todos os slides. |
| Imagem de fundo opcional | `img` com `data-role="background"`, `alt=""`, `hidden`, `id` e `src`, dentro do `main` e depois dos slides. O tema a cita em `data-theme-image`. Veja [Temas](EEVL-LECTURE-L2B.md#imagem-de-fundo). |
| Simulação em partes opcional | `script` com `data-role="simulation"`, `data-sim-app` (`fast-sim` ou `scripts`), `id` e `type="application/json"`, dentro do `main` e depois dos slides. Guarda o início da simulação uma vez; as partes nos slides a citam pelo `id`. Veja [Partes de uma simulação](#partes-de-uma-simulação). |
| Trava dos scripts opcional | `p` com `data-role="script-lock"`, `data-kdf`, `data-iterations` e `data-salt`, dentro do `main` e depois dos slides. Só numa aula em que os scripts das questões estão ocultos por senha: ver [script oculto](EEVL-LECTURE-QUESTIONS.md#script-oculto) |

## Objetos e marcação

- **Caixa de texto.** Todo texto comum fica em `<div data-role="text" id="…">`, com ao menos um bloco: `p`, `h3`, `h4` e `h5` (títulos 1, 2 e 3 do texto, abaixo do `h2` do slide), `ul` ou `ol`, em qualquer ordem e quantidade. Uma lista não é um objeto: ela fica dentro da caixa, junto dos parágrafos. `blockquote` (citação) e a nota do professor têm os mesmos blocos.
- **Marcas no texto.** Use `strong`, `em`, `u` (sublinhado), `s` (tachado), `sub`, `sup`, `br`, `code` e `a` dentro dos blocos. O link aceita HTTP, HTTPS ou `#id` local. Uma [referência numerada](EEVL-LECTURE-NUMBERING.md) usa `data-ref`.
- **Fonte, tamanho e alinhamento.** Só valores das listas do [módulo de fonte](../assets/js/lecture/font.js), sem CSS no arquivo. Sem o atributo, o texto segue o tema.
  - `data-font`: `sans`, `serif`, `mono`, `arial`, `calibri`, `verdana`, `trebuchet-ms`, `times-new-roman`, `georgia`, `cambria` ou `courier-new`. São fontes do computador, cada uma com alternativas livres de medidas próximas.
  - `data-size`: 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88 ou 96, na unidade do slide de 960 × 540, igual ao ponto de um slide largo do PowerPoint.
  - Os dois valem no objeto inteiro (caixa, citação, nota, forma, tabela, figura), em `td`, `th`, `caption`, `figcaption` e no `h2` do slide, ou em parte do texto, com `<span data-font="georgia" data-size="40">`.
- **Cor do texto e marca-texto**: `data-color` (`accent`, `heading`, `muted`, `red`, `orange`, `green`, `teal`, `blue`, `purple`, `gray`, `black`, `white`), no objeto inteiro ou em parte do texto; `data-highlight` (`yellow`, `green`, `cyan`, `pink`, `orange`, `gray`), só em `span`. No campo de texto do painel: `[texto]{color=red highlight=yellow}`.
- **Espaço entre linhas e posição na altura**: `data-spacing` (`1`, `1.15`, `1.5`, `2`) e `data-valign` (`top`, `middle`, `bottom`) na caixa de texto ou no `div` de texto de uma forma. Sem eles valem o espaço do tema, o topo na caixa de texto e o meio na forma.
  - `data-align`: `left`, `center`, `right` ou `justify`, em `p`, `h3`, `h4`, `h5`, `li`, células, legendas, formas e no `h2`. Um subitem sem o atributo segue o item que o contém.
- **Níveis de lista.** A sublista fica dentro do `li` do item que a abre: `<li>Item<ul><li>Subitem</li></ul></li>`. Marcadores (`ul`) e números (`ol`) podem ser combinados, até 9 níveis. Os três primeiros níveis têm marcas próprias (•, ◦, ▪ e 1, a, i). Depois de um parágrafo, a numeração recomeça em 1.
- **Código e equações.** Use `pre > code` para um bloco com quebras e recuos literais. `code[data-math="inline"]` ou `code[data-math="display"]` guarda LaTeX como texto. O editor desenha as equações ao salvar, conforme o [L4](EEVL-LECTURE-L4.md).
- **Tabela.** Use `table`, `caption` opcional, `thead` opcional e `tbody`, com `tr`, `th` e `td`. `th` aceita `scope="row"` ou `scope="col"`. A aparência usa só listas fechadas, sem CSS no arquivo:
  - `data-borders`, na `table`: `all` (padrão), `outer`, `inner`, `horizontal`, `rules` (três linhas: topo, abaixo do cabeçalho e fim) ou `none`.
  - `data-stroke`, na `table`: cor das bordas, uma cor do tema ou `#rrggbb` (padrão `line`). `data-stroke-width`: `1` (padrão), `2`, `3`, `4` ou `6`.
  - `data-columns`, na `table`: larguras relativas positivas, uma por coluna, separadas por espaço, como em `data-columns="2 1 1"`. Sem o atributo, o conteúdo define as larguras.
  - `data-fill`, em `td` e `th`: cor de fundo, uma cor do tema, `#rrggbb` ou `none`. A cor do texto acompanha o fundo.
  - `data-valign`, em `td` e `th`: `top`, `middle` (padrão) ou `bottom`.
  - `data-height`, em `tr`: altura da linha, de 1 a 2000 na unidade do slide. A linha nunca fica menor que o texto.
  - `colspan` e `rowspan`, em `td` e `th`: células mescladas, de 1 a 100. Uma célula mesclada não se sobrepõe a outra e não passa do `thead` para o `tbody` nem do fim da tabela. Uma linha toda coberta por mesclagens é um `tr` vazio. `data-columns` conta as colunas da grade.
  - A altura de uma tabela posicionada é a soma das suas linhas, e não a de `data-layout-height`.
- **Imagem.** Use `img` ou `figure` com `img` e `figcaption`. Forneça `alt`, inclusive `alt=""` para imagem decorativa. `src` aceita caminho relativo dentro do projeto para PNG, APNG, JPEG, GIF, WebP ou SVG. PNG, JPEG, GIF, WebP e SVG também podem ser incorporados como dados Base64. Caminhos relativos usam barras `/`, sem parâmetros, fragmentos ou escapes percentuais. O recorte opcional usa os atributos `data-crop*` do [L4c](EEVL-LECTURE-L4C.md).
- **Formas e setas.** `div` com `data-shape`, rótulo opcional e layout obrigatório. Os atributos estão no [L4](EEVL-LECTURE-L4.md#formas-e-setas).
- **Linguagem do código.** `pre` aceita `data-language`: `python`, `matlab`, `c`, `javascript`, `shell`, `vhdl` ou `spice`. As cores aparecem no editor e na apresentação; o arquivo guarda só o texto.
- **Aplicativo do EEVL.** `div` com `data-app` e um único link para o aplicativo no site. As regras estão no [L5](EEVL-LECTURE-L5.md).
- **Parte de uma simulação.** `div` com `data-sim` e um único link para o aplicativo no site, como em `<div data-sim="simulacao-1" data-sim-part="figure" data-sim-figure="2"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/">EEVL FastSim</a></div>`. Veja [Partes de uma simulação](#partes-de-uma-simulação).
- **Desenho do circuito de uma simulação.** `img` com `data-sim-drawing`, o `id` de uma simulação da aula: o desenho vetorial (SVG) do circuito no lugar da parte, sem simulação. Veja [O desenho no lugar do circuito](#o-desenho-no-lugar-do-circuito).
- **Questão para o aluno responder.** `div` com `data-role="question"`, `data-question` e as suas partes. Múltipla escolha, verdadeiro ou falso, numérica, resposta curta, associação, dissertativa, lacunas e as duas calculadas. As regras estão em [Questões](EEVL-LECTURE-QUESTIONS.md). Com uma questão, o editor grava `data-lesson-id` no `main`: 32 algarismos hexadecimais, sob os quais as respostas ficam no navegador do aluno.
- **Arquivo vinculado.** Um objeto `img`, `pre` ou `table` pode ter `data-file`, `data-file-from` e `data-file-hash`, sempre os três. O conteúdo está inteiro na aula; os atributos só dizem ao editor onde procurar uma versão mais nova.
  - `data-file-from="folder"`: `data-file` é o caminho na pasta aberta, a começar pelo nome dela, como `Aula 1/figuras/onda.svg`.
  - `data-file-from="fast-sim"`: `data-file` é o nome de um modelo salvo pelo FastSim no navegador.
  - `data-file-hash`: SHA-256, em hexadecimal, do arquivo que gerou o conteúdo. Num circuito Spice de uma pasta, também dos caminhos e textos das bibliotecas e símbolos dela (`.lib`, `.inc`, `.mod`, `.sub`, `.subckt`, `.lb`, `.asy`), que mudam o desenho.
  - A pasta é reconhecida pelo nome no arquivo da aula. Outra pasta com o mesmo nome, ou um navegador que ainda não a conhece, só atualiza os slides depois de uma confirmação.
- **Modo leitura.** `data-show="slides"` deixa um objeto fora do texto corrido, e uma caixa de texto com `data-show="reading"`, sem posição, só aparece nele. Veja [Modo leitura](EEVL-LECTURE-READING.md#formato).
- **Na apresentação, a um clique**: `data-appear="object"` faz o objeto esperar um clique; `data-appear="items"`, numa caixa de texto, mostra um parágrafo ou item por clique. No modo leitura e no papel tudo aparece.
- **Slide oculto**: `<section data-skip="true">` existe só para o editor. Quem abre a aula não o vê na apresentação, na leitura, na impressão, na lista de slides nem por links; os números dos demais slides e seções não mudam. Com todos ocultos, aparece um slide vazio que avisa isso. O conteúdo continua no arquivo, e quem recebe o HTML pode inspecioná-lo.
- **Setas presas**: numa linha ou seta, `data-from="forma-1 right"` e `data-to="forma-2 left"` dizem a que objeto do mesmo slide e a que lado (`top`, `right`, `bottom`, `left`) o começo e o fim estão presos. A posição da linha continua gravada: a página a desenha como qualquer outra.
- **Narração.** `<aside data-role="narration" hidden>` no fim do slide, sem `id`: parágrafos de texto simples com a fala e um MP3 opcional em Base64. `data-cues` guarda os segundos em que cada item aparece. Veja [Narração](EEVL-LECTURE-NARRATION.md#formato).
- **Nota do professor.** Use `<aside id="nota" data-role="speaker-note" hidden><p>…</p></aside>`. São as [anotações do apresentador](EEVL-LECTURE-UI.md#anotações-do-apresentador) do slide. Ao abrir, o editor junta várias notas de um slide em uma, na ordem de leitura, e retira a posição delas. O serializador preserva a nota e a mantém oculta na leitura. Quem recebe o HTML pode inspecionar seu conteúdo.

## Partes de uma simulação

Uma simulação de um aplicativo do site pode entrar na aula em partes, cada uma como um objeto do slide. O mecanismo é o mesmo para qualquer aplicativo: cada um tem as suas partes. O EEVL FastSim tem o circuito, uma figura, a workspace e os parâmetros; o EEVL Scripts, o código, uma figura e a workspace. As partes podem ficar em slides diferentes e continuam ligadas na apresentação: uma execução numa parte aparece nas outras. O contrato com o aplicativo está em [Simulações num slide](LESSON-START.md).

A simulação fica na aula uma vez, depois dos slides, com o início que o professor preparou: no FastSim, o modelo `.evlm`, as figuras já simuladas, a workspace, o trecho do diagrama e o fluxo de potência; no Scripts, o texto do script, as figuras e a workspace da execução.

```html
<script data-role="simulation" data-sim-app="fast-sim" id="simulacao-1" type="application/json">{"version":1,"app":"fast-sim","model":"…","figures":{…},"workspace":[…],"view":{…},"flow":null}</script>
```

| Atributo | Regra |
| --- | --- |
| `id` | Único na aula, na forma dos outros IDs. |
| `data-sim-app` | O aplicativo: `fast-sim` (EEVL FastSim) ou `scripts` (EEVL Scripts). |
| Conteúdo | O início como JSON comum (números finitos, textos, listas e objetos), com `version: 1`, o mesmo `app` e o texto do modelo em `model`. Os outros campos estão em [Simulações num slide](LESSON-START.md#as-mensagens-com-a-aula). Todo `<` do JSON é escrito como `\u003c`, para que nenhum texto do modelo encerre o elemento. |

O `script` não é executado: `type="application/json"` o deixa como dado, e a página da aula o lê.

Cada parte é um `div` no slide, com um único link para o aplicativo da sua simulação no site (`…/experiments/fast-sim/` ou `…/experiments/scripts/`), que fica para o papel e para quando o site não responde:

| Atributo | Regra |
| --- | --- |
| `data-sim` | O `id` de uma simulação da aula. |
| `data-sim-part` | Uma das partes do aplicativo da simulação, em minúsculas. No FastSim: `circuit`, `figure`, `workspace` ou `params`. No Scripts: `code`, `figure` ou `workspace`. `figure` e `workspace` querem dizer o mesmo em todo aplicativo que as tem. |
| `data-sim-figure` | Só na parte `figure`: a figura, de 1 a 99, na ordem do painel de figuras (no Scripts, a ordem dos números das figuras). Sem ele, a primeira. |
| `data-sim-vars` | Só na parte `workspace`: os nomes das variáveis que aparecem, separados por um espaço, sem vírgula. Sem ele, todas. |

Uma parte não aceita outros atributos além dos de objeto (layout, grupo, modo leitura, clique). Ela não fica dentro de outro objeto. O editor retira da aula a simulação que nenhuma parte cita mais. Uma parte copiada leva a sua simulação, também para outra aula. Aulas sem simulações continuam iguais. Versões do editor anteriores às simulações recusam uma aula que as tenha.

Na apresentação, cada parte abre o aplicativo do site no seu quadro, com o início da aula e o gráfico já na tela, sem simular. O que os alunos mudam no slide fica nos quadros: só o **Salvar como início do slide** do professor, no editor, muda a aula.

### O desenho no lugar do circuito

Às vezes basta o desenho do circuito, sem simulação. Ele é uma imagem vetorial (SVG), mais leve que um quadro do aplicativo, que funciona sem internet e sai na impressão. Há dois caminhos no editor:

- Na aba **Arquivos**, o menu de um arquivo do FastSim (`.evlm`, `.json`) ou do Spice oferece **Desenho do circuito (sem simulação)**: uma imagem comum, sem simulação na aula. O menu de um `.evlm` também oferece, ao lado, **Simulação no slide, em partes**. O de um script do EEVL Scripts (`.evls`, `.m`) oferece **Simulação no slide, em partes**, com a parte do código, ao lado de inserir o código como bloco.
- Nas propriedades de uma parte `circuit` do FastSim, **Trocar por desenho estático** troca a parte pelo desenho do modelo da sua simulação, no mesmo objeto (mesmo `id` e posição), em um passo que se desfaz. O desenho guarda a simulação, e **Voltar para a simulação**, nas propriedades da imagem, devolve a parte do circuito.

```html
<img alt="rc" data-sim-drawing="simulacao-1" id="parte-1" src="data:image/svg+xml;base64,…">
```

| Atributo | Regra |
| --- | --- |
| `data-sim-drawing` | Só em `img` que é objeto do slide: o `id` de uma simulação da aula. |

Fora isso, é uma imagem como as outras: `alt`, `src`, recorte e atributos de objeto. Na apresentação ela não abre nada. Enquanto um desenho a cita, a simulação fica na aula, depois dos slides, para a volta; o arquivo do aluno também a leva, como dado. Um desenho copiado leva a sua simulação, como uma parte. Colado sem ela, como de outra aula sem a simulação, fica só uma imagem, sem `data-sim-drawing`.

## Leitura, validação e salvamento

1. `parseLectureHtml(html, document)` lê a marcação em um `template` inerte e devolve apenas dados do modelo. O argumento `document` é opcional no navegador.
2. `validateLecture(modelo)` verifica estrutura, versão, IDs, referências, atributos e layout. Uma falha gera um `LectureFormatError` com `code`, `path` e mensagem.
3. `serializeLecture(modelo)` valida e produz HTML em ordem estável de atributos. A serialização preserva conteúdo e IDs. Ela normaliza quebras para LF, ignora comentários e a indentação entre elementos estruturais e recompõe a moldura do documento a partir do `main`.

Use o `h1` do `main` para alterar o título. O salvamento atualiza o `<title>` do navegador a partir dele. Para mudar texto, uma célula ou uma equação, edite somente o conteúdo do objeto pertinente e preserve seu `id`. A saída canônica tem HTML, sem um bloco JSON paralelo de slides. O editor acrescenta a essa saída a CSP, as folhas de estilo, os desenhos das equações e o [motor de apresentação](EEVL-LECTURE-L3.md), que a leitura ignora.

Esta é a primeira versão do contrato nativo. O L0 foi uma prova do leitor. Arquivos do protótipo e HTML livre podem servir de entrada para um adaptador de importação, na etapa L1b. Versões desconhecidas geram `unsupported-version` até existir uma migração explícita.

## Exemplo e reprodução

O [exemplo de sistemas de arquivos distribuídos](../experiments/lecture-l1/sistemas-arquivos.html) contém três slides com tabela, quatro blocos de código, links e nota docente. Os módulos são [modelo e serialização](../assets/js/lecture/document.js) e [leitura de HTML](../assets/js/lecture/html.js).

```sh
node --test tests/lecture-document.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l1-browser.mjs
```
