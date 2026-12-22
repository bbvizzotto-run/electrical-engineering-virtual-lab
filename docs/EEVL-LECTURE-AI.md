# Guia para IA: criar ou converter uma aula do EEVL Lecture

Este texto é para ser entregue a um assistente de IA junto com o pedido do professor e, se houver, o material original. Ele basta sozinho. No editor, **Arquivo → Instruções para IA** o copia.

## 1. O que entregar

Um único arquivo HTML completo, no formato da seção 3, sem CSS, sem scripts e sem comentários sobre o código. O professor vai abri-lo no editor, conferir e salvar. Ao salvar, o editor acrescenta o tema, os desenhos das equações e a apresentação.

Junto do arquivo, diga em poucas linhas o que foi resumido, o que ficou de fora e o que o professor precisa conferir. Se receber de volta a lista do comando **Conferir aula**, corrija os itens, mantenha os `id` e devolva o arquivo inteiro.

## 2. Como pensar a aula

A mesma aula tem dois modos: **slides**, para projetar, e **leitura**, em texto corrido, para estudar.

1. **Nada do original se perde.** O texto completo do professor vai para a leitura (`data-show="reading"`), com as palavras dele. Não corrija nem acrescente fatos em silêncio: aponte a dúvida fora do arquivo.
2. **O slide tem só o essencial.** Frases curtas (`data-show="slides"`), até cinco itens, uma ideia por slide. Divida um slide cheio em dois, com título próprio.
3. **O que serve aos dois modos aparece uma vez**, sem `data-show`: figuras, tabelas, equações, diagramas, código, aplicativos e textos já curtos.
4. **Pergunta no slide, resposta na leitura.** Avise ao professor que o aluno com o arquivo pode ler as respostas.
5. **Diagrama é desenho.** Caixas ligadas por setas viram formas, não texto com "→".
6. **Informação só para quem dá a aula** vai em nota do professor. Ela também pode ser lida no arquivo.
7. Não traga menus, botões, índice, rodapé, numeração de tópicos nem instruções de navegação do original.
8. Não invente endereços, referências, autores nem dados. Sem o endereço, escreva o nome do material e avise.

## 3. Formato

```html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Codificação de entropia</title>
</head>
<body>
<main data-eevl-lecture-version="1" lang="pt-BR" data-author="Nome do professor" data-theme-accent="#246b78">
  <h1>Codificação de entropia</h1>
  <section id="ideia">
    <h2>Símbolo raro, mais bits</h2>
    <ul id="topicos" data-show="slides"><li>Símbolo comum: código curto</li><li>Símbolo raro: código longo</li></ul>
    <p id="equacao"><code data-math="display">H(X) = -\sum_{i} p_i \log_2 p_i</code></p>
    <p id="explicacao" data-show="reading">A entropia mede a informação média de cada símbolo. Quanto mais previsível a fonte, menor a <strong>entropia</strong>.</p>
  </section>
  <section id="canal">
    <h2>Da fonte ao codificador</h2>
    <div id="fonte" data-shape="box" data-layout-x="60" data-layout-y="40" data-layout-width="220" data-layout-height="96" data-layout-layer="0"><strong>Fonte</strong><br>símbolos</div>
    <div id="seta" data-shape="arrow" aria-label="Da fonte ao codificador" data-layout-x="290" data-layout-y="80" data-layout-width="260" data-layout-height="16" data-layout-layer="0"></div>
    <div id="codificador" data-shape="box" data-layout-x="560" data-layout-y="40" data-layout-width="220" data-layout-height="96" data-layout-layer="0"><strong>Codificador</strong><br>bits</div>
    <aside id="nota" data-role="speaker-note" hidden><p>Pedir um palpite antes de mostrar.</p></aside>
  </section>
  <section id="experimente">
    <h2>Experimente</h2>
    <div id="app" data-app="entropy-coding" data-app-view="compact"><a href="https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/simulators/digital-communications/entropy-coding/index.html">Codificação de entropia: Huffman e aritmética</a></div>
  </section>
</main>
</body>
</html>
```

Qualquer elemento ou atributo fora desta lista faz o arquivo ser recusado. Não use `class`, `style`, `span`, `h4`, `button`, `iframe`, `video` nem `svg`.

| Parte | Regra |
| --- | --- |
| Aula | Um `main` com `data-eevl-lecture-version="1"` e `lang`. Um `h1` em texto simples e ao menos um `section` |
| Slide | `section` com `id`. Primeiro um `h2` em texto simples, depois os objetos |
| Objeto | Filho direto do slide, sempre com `id`: `p`, `h3`, `ul`, `ol`, `blockquote`, `pre`, `table`, `img`, `figure`, `div` ou `aside` |
| `id` | Único na aula inteira. Só minúsculas sem acento, algarismos e hífen, começando por letra |
| Dentro do texto | `strong`, `em`, `sub`, `sup`, `br`, `code` e `a`. O `a` aceita `http(s)://` ou `#id` de um slide ou objeto da aula |
| Listas | `li` com texto ou com lista interna |
| Citação e nota | Dentro de `blockquote` e `aside`, use `p`, `ul` ou `ol`. O `aside` só serve para a nota, com `data-role="speaker-note" hidden`. Use `blockquote` para avisos e perguntas |
| Tabela | `caption` opcional, `thead` opcional e `tbody`, com `tr`, `th` e `td`. Sem células unidas. `th` aceita `scope="col"` ou `"row"` |
| Código | `pre` com um único `code`. Escreva `&lt;`, `&gt;` e `&amp;` |
| Equação | LaTeX em `code` com `data-math="inline"` ou `"display"`, dentro de um texto. Sem cifrões |
| Imagem | `img` com `alt` e `src` em Base64 ou caminho relativo. Endereço da internet não é aceito: peça o arquivo ao professor |
| Tema | Opcional, no `main` ou no `section`: `data-theme-base` (`eevl-light`, `eevl-dark`, `board` ou `paper`) e cores `#rrggbb` em `data-theme-accent`, `-heading`, `-text`, `-muted`, `-background`, `-surface` e `-line`. Mantenha contraste de 4,5:1 |

### Posição

Sem posição, os objetos ficam um abaixo do outro. É o melhor na maioria dos slides. Para colunas e desenhos, dê os cinco atributos juntos: `data-layout-x`, `-y`, `-width`, `-height` e `-layer` (camada inteira, 0 é o fundo).

- A área abaixo de um título de uma linha tem **874 × 390** unidades, com a origem no canto superior esquerdo.
- Duas colunas: `x="0"` e `x="454"`, com `width="420"`. Três caixas em linha: `width="220"`, em `x="0"`, `"327"` e `"654"`.
- Em um slide com desenho, posicione tudo. Um objeto sem posição não sabe onde estão as formas.
- Um texto com `data-show="reading"` nunca tem posição.
- A ordem na marcação é a ordem da leitura, mesmo que as posições sugiram outra.

### Quanto cabe

O texto tem 21 unidades de altura de letra, e cada linha ocupa 30. Use como estimativa, com folga:

| Largura | Letras por linha |
| --- | --- |
| 874 | 80 |
| 420 | 36 |
| Caixa de 220 | 17 |

Altura necessária: 30 × linhas + 12. Sem posição, o slide comporta cerca de 10 linhas, contando os espaços entre objetos. Um título passa para a segunda linha com mais de 45 letras.

### Formas

`div` com `data-shape="box"`, `"ellipse"`, `"arrow"` ou `"line"` e posição obrigatória. O texto dentro é o rótulo. Uma seta reta usa altura 16 e fica no meio da altura das caixas; deixe 10 unidades de folga em cada ponta. `data-direction` aceita `right` (padrão), `left`, `down`, `up` ou diagonais como `right-down`. `data-fill` e `data-stroke` aceitam uma cor do tema, como `surface` e `accent`, ou `#rrggbb`. Dê `aria-label` à seta sem texto.

## 4. Aplicativo do EEVL ou link

Um aplicativo funciona dentro do slide, com internet. Use-o para o aluno experimentar aquilo que o slide ensina.

1. **O original aponta para um aplicativo do EEVL:** use esse mesmo aplicativo.
2. **O original traz um simulador externo ou interativo:** procure no catálogo abaixo um que ensine **o mesmo conceito**. Se houver, use-o e avise ao professor da troca, com o endereço original.
3. **Não há equivalente:** deixe um link em um `p`, com o nome do material. Se faltar o endereço, só o nome.
4. **O original não tem simulador:** sugira um aplicativo fora do arquivo e só o inclua se o professor pediu.
5. Assunto parecido não basta. Na dúvida entre aplicativo e link, use link.

Um aplicativo por slide, sem outros textos, ocupa bem o espaço. Copie `id` e endereço exatamente do catálogo, sem parâmetros. Use `data-app-view="compact"` só nos marcados como compactos. O editor avisa quando `id` e endereço não combinam.

<!-- catálogo: início (npm run lecture:guide) -->

Endereço: `https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/` seguido do caminho.

| `id` | Título | O que ensina | Caminho |
| --- | --- | --- | --- |
| `siso-design` | Projeto de Controladores SISO | Investigue diagramas de Bode, lugar das raízes e respostas no tempo. Projete e explore controladores de uma entrada e uma saída. | `simulators/control-systems/siso/index.html` |
| `buck-steady` | Conversor Buck · Regime Permanente | Explore o conversor Buck chaveado ideal em CCM e DCM, com formas de onda em regime permanente e transitórios de partida. | `simulators/power-electronics/buck/index.html` |
| `buck-step` | Conversor Buck · Degrau de Razão Cíclica | Resposta transitória em malha aberta do conversor Buck chaveado ideal (CCM/DCM) e do modelo médio CCM a um degrau de razão cíclica, partindo do regime permanente. | `simulators/power-electronics/buck-step/index.html` |
| `dab-battery` | Dual Active Bridge · Interface de Bateria | Explore uma interface bidirecional de bateria com chaveamento, perdas ôhmicas e dinâmica do capacitor de saída. | `simulators/power-electronics/dab/index.html` |
| `opamp-lab` | Laboratório Virtual de Amplificadores Operacionais | Investigue topologias de amplificadores ideais, respostas temporais e resposta em frequência de pequenos sinais. | `simulators/analog-electronics/opamp/index.html` |
| `fet-lab` | Laboratório de FETs | Explore o JFET e os MOSFETs tipo depleção e tipo intensificação, de canal n e de canal p: seção transversal, depleção, pinch-off, portadores e curvas características. | `simulators/analog-electronics/fet-lab/index.html` |
| `bjt-lab` | Laboratório de TBJs | Explore o transistor bipolar de junção NPN e PNP: elétrons e lacunas, portadores majoritários e minoritários, injeção, difusão, recombinação, corrente de fuga, regiões de operação e curvas características em emissor comum. | `simulators/analog-electronics/bjt-lab/index.html` |
| `bjt-amp` | Amplificador Emissor-Comum com TBJ | Analise as polarizações fixa, estável do emissor, por divisor de tensão e por realimentação do coletor, com TBJ NPN e PNP: equivalentes CC e CA, análise passo a passo pelo modelo rₑ, retas de carga, ponto Q e formas de onda não lineares. | `simulators/analog-electronics/bjt-amp/index.html` |
| `fet-amp` | Amplificador Fonte-Comum com FET | Analise as polarizações fixa, autopolarização e por divisor de tensão com JFET e MOSFET tipo depleção e tipo intensificação, canal n ou p: equivalentes CC e CA, análise passo a passo de pequenos sinais (gₘ, r_d), curvas de transferência e de dreno com retas de carga, ponto Q e formas de onda não lineares. | `simulators/analog-electronics/fet-amp/index.html` |
| `buck-pid` | Conversor Buck · Controle PID | Investigue um conversor Buck chaveado com PID digital amostrado, PWM e condução descontínua. | `simulators/control-systems/buck-pid/index.html` |
| `mrac-design` | MRAC Design · Controle Adaptativo por Modelo de Referência | Neste laboratório de Rodrigo Varella Tambara (UFSM), compare a adaptação por gradiente e por mínimos quadrados e observe o efeito da normalização e da modificação σ no seguimento da referência. | `simulators/control-systems/mrac-design/index.html` |
| `nodal-analysis` | Análise Nodal · Circuitos Resistivos | Monte circuitos CC resistivos com fontes de corrente e tensão. Calcule tensões nodais, correntes de ramo, balanço de potência e a matriz nodal/MNA. | `simulators/electrical-circuits/nodal-analysis/index.html` |
| `rc-rl-first-order` | RC e RL · Circuitos de 1ª Ordem | Carga, descarga e resposta natural de circuitos RC e RL ideais, com dedução passo a passo, sobreposição analítica e exportações. | `simulators/electrical-circuits/rl-rc/index.html` |
| `rlc-second-order` | RLC · Circuitos de 2ª Ordem | RLC série e paralelo: respostas subamortecida, criticamente amortecida e superamortecida, troca de energia e dedução com KaTeX. | `simulators/electrical-circuits/rlc-series-parallel/index.html` |
| `nodal-analysis-ac` | Análise Nodal Fasorial · R, L, C | Monte circuitos CA com resistores, indutores, capacitores e fontes senoidais. Calcule fasores de tensão nodal e corrente de ramo, potência complexa e o sistema nodal/MNA complexo. | `simulators/electrical-circuits/nodal-analysis-ac/index.html` |
| `magnetostatics` | Campos Magnetostáticos | Explore campos B e H de fios infinitos, espira circular e solenoide finito, com linhas de campo, sonda, deduções e exportação. | `simulators/electromagnetics/magnetostatics/index.html` |
| `electrostatics` | Campo Eletrostático 2D | Explore o campo E e o potencial V de cargas pontuais, esfera carregada, fio infinito e placas paralelas, com sonda, linhas de campo, equipotenciais e deduções. | `simulators/electromagnetics/electrostatics/index.html` |
| `transmission-line` | Linha de transmissão: do quadripolo à carga | Qual tensão e corrente precisamos na origem para alimentar a carga? Explore uma linha trifásica equilibrada, conectando parâmetros distribuídos, quadripolo ABCD e circuito π equivalente. | `simulators/power-systems/transmission-line/index.html` |
| `digital-modulation` | Modulação digital M-ária e canal AWGN | Explore constelações I/Q, regiões de decisão ML, codificação Gray e curvas teóricas e Monte Carlo de BER/SER para BPSK, QPSK, 8-PSK, 16-QAM e 64-QAM. | `simulators/digital-communications/digital-modulation/index.html` |
| `entropy-coding` (compacto) | Codificação de entropia: Huffman e aritmética | Compare codificação de comprimento fixo, Huffman e aritmética com a entropia da fonte: árvore de Huffman, soma de Kraft, extensão em blocos e refinamento do intervalo aritmético. | `simulators/digital-communications/entropy-coding/index.html` |
| `adaptive-streaming` | Streaming adaptativo de vídeo (ABR) | Simule um player DASH/HLS sobre trilhas de vazão da rede e compare a adaptação de bitrate por vazão, por buffer (BBA-0) e BOLA: bitrate, buffer, travamentos, trocas e QoE. | `simulators/digital-communications/adaptive-streaming/index.html` |
| `minimum-search` | Busca de mínimos | Explore as iterações do BFGS em curvas e superfícies em 2D e 3D. | `simulators/numerical-methods/minimum-search/index.html` |
| `photovoltaic-curves` | Curvas de módulos e arranjos fotovoltaicos | Explore curvas I-V e P-V variando irradiância, temperatura da célula e associações em série e paralelo. | `simulators/renewable-energy/photovoltaic/index.html` |
| `dft-spectrum` | Transformada discreta de Fourier: espectro, ruído e filtragem | Monte somas de senoides, observe os espectros de amplitude e fase e remova ruído por limiar com a transformada inversa. | `simulators/signal-processing/dft-spectrum/index.html` |
| `script-studio` | Scripts | Ambiente de programação e computação numérica com linguagem inspirada no MATLAB e no GNU Octave, desenvolvido especialmente para professores e estudantes. Permite executar scripts, realizar cálculos matriciais, criar gráficos 2D e 3D e utilizar o modo apresentador para demonstrações interativas em sala de aula. | `experiments/scripts/index.html` |
| `adc-sampling-quantization` | ADC: Amostragem e quantização | Explore amostragem uniforme, aliasing, filtro anti-aliasing, quantização mid-tread/mid-rise, código binário e espectro FFT. | `simulators/signal-processing/adc-sampling-quantization/index.html` |
| `image-compression-dct` | Compressão de imagem com DCT (estilo JPEG) | Comprima uma imagem em tons de cinza com blocos DCT 8×8, tabelas de quantização JPEG e codificação por entropia: curva taxa–distorção, artefatos de bloco e de ringing e inspetor bloco a bloco. | `simulators/signal-processing/image-compression-dct/index.html` |
| `fast-sim` | EEVL FastSim | Simulador multidomínio para eletrônica de potência, máquinas elétricas, sistemas de energia e controle. Integre modelos elétricos, mecânicos e térmicos, programe controladores em C ou EEVL Scripts e analise a resposta dinâmica dos sistemas. | `experiments/fast-sim/index.html` |

<!-- catálogo: fim -->

## 5. Exemplo de conversão

A [aula de criptografia](../experiments/lecture-ai/criptografia.html) veio de uma página HTML comum, com 9 tópicos, e virou 15 slides. Um trecho do original:

```html
<div class="diagram"><div class="node">Arquivo original</div><span class="arrow">→</span><div class="node">SHA-256</div>…</div>
<p>Uma função de <strong>hash criptográfico</strong>, como <strong>SHA-256</strong>, produz um resumo de tamanho fixo. Pequenas alterações nos dados modificam esse resumo de maneira imprevisível.</p>
<p>Mas <strong>hash isolado não comprova a origem</strong>: um invasor pode alterar o arquivo e calcular outro hash. Na assinatura digital, o remetente assina com a chave privada…</p>
```

Decisões tomadas:

- O diagrama virou caixas e setas, nos dois modos.
- Os parágrafos foram inteiros para a leitura. No slide ficaram três itens: "O resumo tem tamanho fixo", "Pequenas alterações nos dados mudam o resumo de maneira imprevisível" e "Hash isolado não comprova a origem".
- A assinatura digital, que era o fim do mesmo tópico, ganhou slide próprio.
- As respostas atrás de botões "Ver resposta" foram para a leitura, e as perguntas ficaram no slide.
- Nenhum aplicativo do catálogo trata de criptografia, então nenhum foi usado.
- O "próximo passo" cita a aula prática sem link, porque o original não trazia o endereço. O professor foi avisado.

## 6. Antes de entregar

- [ ] Todo o conteúdo do original está nos slides ou na leitura, com exceção de menus e botões.
- [ ] Cada slide tem uma ideia, e os textos cabem pela tabela da seção 3.
- [ ] Todos os `id` são únicos e válidos, e cada `#id` de link existe.
- [ ] Nenhum elemento ou atributo fora da lista.
- [ ] Formas com os cinco atributos de posição, e texto de leitura sem nenhum.
- [ ] Aplicativos copiados do catálogo e realmente sobre o assunto.
- [ ] Resumos, trocas, dúvidas e faltas informados ao professor.
