# Modo compacto dos aplicativos em aulas

Dentro de um slide, a página inteira de um aplicativo ocupa espaço demais. O modo compacto tira cabeçalho, autores e introdução, mostra uma parte por vez e segue o idioma e o tema claro ou escuro da aula. Oferecem esse modo:

- [Codificação de entropia](../simulators/digital-communications/entropy-coding/index.html?lesson=1&lang=pt-BR&theme=light)
- [Streaming adaptativo](../simulators/digital-communications/adaptive-streaming/index.html?lesson=1&lang=pt-BR&theme=light)
- [Modulação digital](../simulators/digital-communications/digital-modulation/index.html?lesson=1&lang=pt-BR&theme=light)
- [Compressão de imagens com DCT](../simulators/signal-processing/image-compression-dct/index.html?lesson=1&lang=pt-BR&theme=light)

O [EEVL Lecture](EEVL-LECTURE-L5.md) abre o endereço com `?lesson=1&lang=pt-BR&theme=light`. Sem `lesson=1`, a página é a de sempre.

## Como oferecer em outro aplicativo

Vale para aplicativos que usam `common.js`, `i18n.js` e um `main.sim-wrapper`.

1. Marque cada seção do HTML com `data-part="nome"`. Uma seção pode estar em mais de uma parte: `data-part="fonte arvore"`. Não use `data-part` em um elemento que o aplicativo já esconde com `hidden`.
2. Em `locales.json`, dê o nome curto de cada parte em pt-BR, en e es, com a chave `part-nome`.
3. Depois de carregar as traduções, chame `setupLessonParts({label: part => tr(`part-${part}`), fullPage: t('fullSimulator'), text: tr, fixed: t('fixedValues')})`, de [`lesson-view.js`](../assets/js/lesson-view.js).
4. O último filho do `main` ocupa a altura restante e rola. Com `.controls` e `.results` dentro dele, cada coluna rola em separado. Os demais espaços ficam no CSS do aplicativo, sob `:root[data-lesson-view]`. Um botão que só calcula de novo o que já está na tela pode sair no modo compacto.
5. Acrescente `"lessonView": true` ao aplicativo em `data/simulators.json` e a sua pasta em `LECTURE_COMPACT_APPS`, em [`app.js`](../assets/js/lecture/app.js). A aula leva essa lista no arquivo, e um teste confere se ela é igual ao catálogo.

6. Marque cada controle com `data-control="nome"`, na `fieldset` ou no `div` dele, e o grupo de experiências com `data-control="experiments"`. É o que o professor vê em [Definir valores e controles](EEVL-LECTURE-L5.md#valores-e-controles), com o texto do primeiro `data-m` de dentro, sem o que está entre `$`. Um campo sem controle não pode ser fixado, e o roteiro de navegador recusa isso. O formulário fica em `.controls`, com o botão que restaura em `.actions`.

O Lecture só envia os parâmetros a quem está na lista, com o identificador e o endereço do mesmo aplicativo. Uma página sem `data-part` também ignora o pedido e aparece inteira.

## O que a aula pede no endereço

| Parâmetro | Significado |
| --- | --- |
| `lang`, `theme` | Idioma e tema claro ou escuro da aula |
| `part=timeline` | Parte que aparece primeiro |
| `controls=mean,buffer` | Controles que o aluno muda. Os outros ficam desativados e fora da tela, com os valores em **Valores fixos**. Vazio é nenhum; sem o parâmetro, todos |
| `limits=buffer=10:40:5,mean=1:8` | Faixa dos controles numéricos: mínimo, máximo e passo. Vale para um controle com um só campo numérico, que precisa ter `min`, `max`, `step` e um `label`. Os números fora do passo do campo são ajustados para dentro dele, e as experiências guiadas precisam segui-lo. A leitura e o arredondamento estão em [`lesson-limits.js`](../assets/js/lesson-limits.js) |
| `setup=1` | Janela do editor: todos os controles ficam livres, e a página envia os valores, a parte aberta e a lista de controles, com a faixa dos numéricos, a quem a abriu, com `postMessage`, a cada mudança. Com um valor que o aplicativo não aceita, `values` vai `null` |
| `#lecture-state=…` | [Valores](#valores-no-endereço) preparados pelo professor. No slide, não aparece o aviso de que foram abertos |

## Dentro do arquivo da aula

Um aplicativo com modo compacto pode ir [dentro da aula](EEVL-LECTURE-L5.md#dentro-da-aula) e funcionar sem o site. Para oferecer isso:

1. As equações ficam em `equations.js`, com `latex` em cada item, e nos textos de `locales.json`, entre `$`. O pacote desenha as que encontra nesses dois lugares. Um valor que muda fica fora do `$`: `$Q$ = {q}`, e não `$Q = {q}$`.
2. O HTML e o que o código escreve nele não têm `style="…"`, que a CSP da aula recusa. Use classes, atributos do SVG ou `element.style`.
3. O texto dentro do `main` usa `data-m`, com a chave em `locales.json`. O pacote não traduz `data-i18n`, e o comando recusa.
4. Os arquivos que o aplicativo lê com `fetch` precisam ir no pacote. Hoje, é só o `locales.json`.
5. Se o aplicativo usa `ui/int-stepper.js`, importe `enhanceIntegerFields` e chame antes de `setupLessonParts`, para que os botões − e + de um controle fixo também fiquem fixos.
6. Acrescente `"lessonFile": true` ao aplicativo em `data/simulators.json` e rode `npm run lecture:apps`, que gera `data/lecture-apps/<id>.json`.
7. Inclua em `check-lecture-embedded-browser.mjs` as ações do leitor que o teste compara com o site.

O pacote tem o código e o conteúdo da página. O estilo e os textos entram quando a aula é salva, então mudar um deles não pede um pacote novo. Depois de alterar um módulo do pacote, rode o comando de novo: `node scripts/check.mjs` diz qual arquivo mudou.

No pacote, `common.js`, `i18n.js`, o KaTeX e o `fetch` são trocados por versões que leem [o que a aula trouxe](../assets/js/lecture/embedded/data.js).

## Comportamento

- A escolha de idioma e de tema que o leitor fez no site não é lida nem alterada.
- A página não registra o service worker, para que uma atualização não a recarregue durante a aula.
- Os links abrem em outra aba. **Simulador completo ↗** abre a página completa, com autores e citação, nos valores em que o aplicativo está no slide.

## Valores no endereço

O link **Simulador completo ↗** leva os valores depois do `#`, parte do endereço que o navegador não envia ao servidor:

```text
…/entropy-coding/index.html#lecture-state=1.<JSON compactado, em base64url>
```

O `1.` indica o JSON compactado com `deflate-raw`. A compactação leva alguns milissegundos: até ela terminar, o link usa `0.`, o mesmo JSON sem compactar. Assim, um clique, a tecla Enter ou uma cópia do endereço levam sempre o estado atual. A página completa abre as duas formas e recusa qualquer outra. O JSON tem o `id` do aplicativo, a versão do estado e o estado. Quem monta o endereço é o próprio aplicativo: uma aula aberta no computador ou no Moodle está em outra origem e não consegue ler o quadro.

A página completa abre com esses valores e diz isso abaixo da introdução. Uma recarga abre os mesmos valores. Um endereço de outro aplicativo, de outra versão ou com valores que o aplicativo não aceita é recusado, com aviso, e ficam os valores que já estavam na página. Quando o endereço deixa de ter valores, eles ficam na página e o aviso sai.

| Aplicativo | O que vai |
| --- | --- |
| Codificação de entropia | Experimento, modelo da fonte e, conforme o modelo, a mensagem ou os símbolos, as probabilidades como foram digitadas, o comprimento e a semente |
| Streaming adaptativo | Experimento, rede, vazão, escada, segmento, buffer, duração, semente e as regras mostradas |
| Modulação digital | Experimento, modulação, $E_b/N_0$, número de símbolos, erro de fase, semente, o que os gráficos mostram e a amostra inspecionada |
| Compressão de imagens com DCT | Experimento, imagem de teste, qualidade, tabela e o bloco escolhido. Uma imagem enviada pelo leitor não vai, e a página avisa |

Não vão a parte aberta, o idioma nem o tema: a página completa usa os que o leitor escolheu no site. Com um valor inválido no slide, o link continua com os últimos valores aceitos, que são os dos resultados na tela.

### Como oferecer

O módulo é [`app-state.js`](../assets/js/app-state.js). O aplicativo declara:

```js
const state = {id: 'entropy-coding', version: 1, check: checkState, read: () => ({…}), write: input => {…}};
await openAppState(state, t);
setupLessonParts({label, fullPage: t('fullSimulator'), stateHash: () => appStateHash(state), text: tr, fixed: t('fixedValues')});
// No slide, restaurar volta aos valores do professor.
reset.addEventListener('click', () => { if (!resetAppState(state)) selectPreset('text'); });
```

- `check` fica no modelo, sem DOM. Devolve uma cópia só com os campos do estado ou lança um erro. O endereço é escrito por qualquer pessoa: confira tipo, limites e listas fechadas, e nunca execute o conteúdo.
- Chame `appStateChanged()` depois de aplicar uma mudança. O link já segue os eventos `input`, `change` e `click`; o aviso cobre o que termina depois deles, como a leitura de um arquivo.
- Aumente `version` só quando um estado antigo deixar de valer. O estado não está apenas em links: ele também fica [guardado nas aulas salvas](EEVL-LECTURE-L5.md#valores-e-controles). Com outra versão, a aula abre com os valores iniciais do aplicativo e um aviso, e o professor perde o que preparou.
  - Para um campo novo, mantenha a versão e faça `check` completar o que falta com o valor que o aplicativo usava antes.
  - Se a mudança for inevitável, o aplicativo precisa converter o estado da versão anterior. Hoje `readAppState` recusa qualquer outra versão antes de chamar `check`, então a conversão começa por ali.
- O estado no endereço tem até 20.000 caracteres. Se ele só couber compactado, o link espera a compactação. Se nem assim couber, abre a página sem estado, e o aplicativo precisa oferecer um arquivo. Nos quatro atuais, o maior estado aceito cabe sem compactar, e um teste confere.

## O retrato para o PDF

Quando a aula vira [PDF](EEVL-LECTURE-PDF.md#simuladores), ela pede a cada quadro um retrato do que ele mostra. Vale no modo compacto e nas [partes de uma simulação](LESSON-START.md), e a aplicação não precisa fazer nada: `lesson-view.js` e `lesson-start.js` já respondem, com [`lesson-picture.js`](../assets/js/lesson-picture.js).

| De | Para | Mensagem |
| --- | --- | --- |
| Aula | Aplicativo | `{type: 'eevl-lesson-picture', id}` |
| Aplicativo | Aula | `{type: 'eevl-lesson-picture', id}`: sabe fazer, e vai responder. Depois de 10 s sem isto, contados do último sinal de qualquer quadro (está abrindo, disse que sabe ou respondeu), a aula deixa o quadro para a impressão do navegador. Só o primeiro aviso de cada quadro conta |
| Aplicativo | Aula | `{type: 'eevl-lesson-picture', id, svg, width, height}`: o retrato, com até 16 milhões de caracteres. `svg` é `null` quando não deu certo. O prazo passa a 30 s, também desde o último sinal de qualquer quadro |

Nada passa de 2 minutos desde o começo da preparação: o que não respondeu até aí, ou ainda está abrindo, fica sem retrato, com ou sem sinais dos outros. Um quadro aberto vai então como o navegador o imprime, e um que não abriu vai só com o título e o endereço. As regras estão em [`pictures.js`](../assets/js/lecture/pictures.js).

Só a janela que contém o quadro, ou uma em volta dela, é atendida, e só num slide (`lesson=1`), onde a página mostra o que a aula entregou e nada do navegador do leitor. O retrato espera a página parar de mudar, por no máximo 2 s, e só lê a página. Quem ainda está carregando o que vai mostrar, sem mudar nada enquanto isso, diz isso num elemento com `data-picture="wait"`: o retrato espera ele sair, por no máximo 15 s, e só então conta os 2 s. O painel de figuras faz isso do carregamento do Plotly até o fim do primeiro desenho de cada figura, também quando ele falha, e uma parte de simulação, enquanto [espera o que as outras mostram](LESSON-START.md#as-partes-entre-si); os desenhos seguintes, de uma simulação em curso, não contam. Um elemento com `data-picture="none"` fica de fora, como a barra de botões de um gráfico do Plotly.

## Reprodução

```sh
node --test tests/lesson-view.test.mjs tests/lesson-limits.test.mjs tests/app-state.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lesson-view-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-app-state-browser.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-app-setup-browser.mjs
```

O roteiro percorre todas as partes de cada aplicativo que declara o modo, em 874 × 420 e em largura de celular. Verificado em Chrome. Firefox e Safari ainda requerem teste.


## Estado na página completa, sem modo compacto

O contrato de estado é independente da apresentação. Os aplicativos que usam a página completa registram o mesmo contrato `{id, version, check, read, write}` em `assets/js/app-state-page.js`, depois de inicializar seus próprios controles. Não é preciso declarar as partes da página, alterar o HTML do Lecture nem implementar um adaptador no Lecture para cada aplicativo.

```js
const portable = await registerPageState({
  id: 'id-do-aplicativo',
  version: 1,
  check: checkState,       // valida e retorna uma cópia, sem DOM
  read: readConfiguration,
  write: applyConfiguration, // restaura controles e recalcula
}, {translate: t});
// No reset: if (!portable.reset()) restoreDefaults();
// Quando uma mudança não gera um evento DOM: portable.changed();
// Para compartilhar: const url = await portable.shareURL();
```

O registro restaura `#lecture-state=…` na abertura e responde à configuração no editor com a mensagem `eevlLessonApp` de modo `state`. A aula registra `data-app-values` mesmo sem `data-app-view="compact"`. Parâmetros são dados; resultados e arquivos pessoais não fazem parte do estado. O formato dos quatro aplicativos compactos permanece inalterado.

Nesta etapa foram integrados SISO, Linha de transmissão, Campos eletrostático e magnetostático, ADC e Fotovoltaico. Os demais miniaplicativos devem implementar o mesmo contrato junto ao seu modelo, validando suas entradas e opções de visualização. Configurações antigas de SISO (`#c=`) e magnetostática (parâmetros na consulta) continuam legíveis.


A segunda etapa inclui Análise nodal CC e CA, RC/RL e RLC, Busca de mínimos, MRAC Design e DFT. São 17 dos 26 miniaplicativos do catálogo. Os simuladores de circuitos usam suas próprias validações elétricas; o estado transitório guarda a topologia, parâmetros, curvas selecionadas e escalas, e não as amostras. A Busca de mínimos guarda iteração e vista 2D/3D; MRAC guarda parâmetros e intervalo de tempo; DFT guarda o sinal sintético, semente e visualização. O modo DFT que importa amostras de um arquivo não é gravado pelo Lecture, para evitar incorporar arquivos no estado. Os nove wrappers legados ainda exigem adaptação própria, mantendo as cópias protegidas dos originais.


Os nove aplicativos legados (Buck, Buck degrau, DAB, amp-op, Buck PID,
laboratórios FET/TBJ e amplificadores FET/TBJ) também expõem seu estado,
no próprio escopo do modelo. A página que contém o iframe interno usa
`assets/js/legacy-app-state.js` para validar o esquema e registrar o
contrato acima. Os arquivos de origem arquivados permanecem intactos;
a transformação por inserção é verificada pelo teste de preservação.
O estado inclui a configuração e as opções de visualização/execução, não
as amostras calculadas, o tempo acumulado ou os estados internos dos
integradores. Assim, Buck PID restaura a configuração e reinicia a simulação.
Os controles nativos de restauração retornam à configuração do professor
quando disponível; a página legada também fornece um botão de restauração
para os aplicativos que não tinham esse controle. Não há lógica por aplicativo
no Lecture.
