# Compressão de imagem com DCT (estilo JPEG) / Image compression with the DCT (JPEG style)

Aplicativo v1.0.0 em [Processamento Digital de Sinais](../simulators/signal-processing/image-compression-dct/index.html).
Interface, explicações, erros e equações disponíveis em PT-BR, EN e ES.
Modelo do experimento: [model.js](../simulators/signal-processing/image-compression-dct/model.js).
Algoritmos gerais na biblioteca compartilhada: [transform-coding.js](../assets/js/core/transform-coding.js) e,
para a estimativa de taxa, [source-coding.js](../assets/js/core/source-coding.js).
Contratos em [API.md](API.md); evidências em [validation/image-compression-dct.md](validation/image-compression-dct.md).

## Objetivo e experiências

Mostrar a cadeia de um codificador por transformada em blocos, como o JPEG baseline: blocos 8×8, DCT, quantização com tabela escalada por um fator de qualidade $Q$, leitura em zigue-zague, símbolos (corrida, categoria) e codificação por entropia. O aplicativo exibe a imagem original, a reconstruída e o erro, a curva taxa–distorção (PSNR × bits/pixel) para a tabela JPEG e para uma tabela uniforme, um inspetor que segue um bloco por todas as etapas e as 64 funções de base da DCT.

Experiências guiadas:

1. **Qualidade típica** (cena, $Q = 75$): menos de 0,5 bit/pixel com erro quase invisível.
2. **Artefatos de bloco** (cena, $Q = 8$): a maioria dos blocos mantém só o DC; o degradê vira degraus.
3. **Bordas e ringing** (bordas, $Q = 25$): listras inclinadas, tabuleiro de 11 pixels, disco e linha fina, fora da grade 8×8.
4. **Gradiente suave** ($Q = 50$): energia concentrada em baixas frequências e taxa muito menor.
5. **Tabela uniforme** (cena, $Q = 50$): mesmo passo para todas as frequências. Com o PSNR, a tabela uniforme costuma ficar acima da JPEG, porque o MSE pesa igualmente todas as frequências; a tabela JPEG é desenhada para a percepção visual, que o PSNR não mede.

## Imagens

- Quatro imagens sintéticas determinísticas de 256×256 pixels em 8 bits (cena, gradiente, bordas, textura de ruído filtrado com semente fixa). Nenhuma fotografia de terceiros é distribuída.
- **Sua imagem:** arquivo local convertido para luminância $Y = 0{,}299R + 0{,}587G + 0{,}114B$ e reduzido para no máximo 256 pixels no maior lado. Tudo roda no navegador; nada é enviado.

## Equações e métodos

1. **DCT ortonormal 8×8** (DCT-II): $\mathbf{X} = \mathbf{A}(\mathbf{x} - 128)\mathbf{A}^\mathsf{T}$ com $A_{kn} = a_k \cos\frac{(2n+1)k\pi}{16}$, $a_0 = \sqrt{1/8}$, $a_k = \sqrt{2/8}$. É ortonormal, então preserva energia e a inversa é $\mathbf{A}^\mathsf{T}\mathbf{X}\mathbf{A}$. Para um bloco constante $c$, $X_{00} = 8(c - 128)$.
2. **Quantização:** $q_{uv} = \operatorname{round}(X_{uv}/\Delta_{uv})$ e $\hat{X}_{uv} = q_{uv}\Delta_{uv}$. A tabela base é a de luminância do Anexo K da ITU-T T.81 (ou 16 constante, na opção uniforme) escalada pela convenção da IJG libjpeg: $S = 5000/Q$ para $Q < 50$ e $S = 200 - 2Q$ caso contrário; $\Delta = \operatorname{clip}(\lfloor (S\,T + 50)/100 \rfloor, 1, 255)$. $Q = 50$ reproduz a tabela base e $Q = 100$ dá $\Delta = 1$.
3. **Reconstrução:** IDCT, soma de 128, arredondamento e saturação em $[0, 255]$.
4. **Símbolos:** DC codificado como diferença ao bloco anterior (ordem de varredura por linhas de blocos, preditor inicial 0) e categoria $s = \lceil \log_2(|d| + 1) \rceil$. AC em zigue-zague (Figura 5 da T.81) como símbolo $16r + s$, com ZRL (0xF0) para 16 zeros e EOB (0x00) quando o último coeficiente não nulo vem antes da posição 63.
5. **Taxa estimada:** bits = soma dos comprimentos de Huffman ótimos para as categorias DC e para os símbolos AC (contagens da própria imagem, com `huffmanCode` de `source-coding.js`) mais os bits de amplitude $\sum s$. Corresponde ao JPEG baseline com tabelas otimizadas, **sem** cabeçalhos, sem a transmissão das tabelas e sem o limite de 16 bits por palavra-código.
6. **Distorção:** $\mathrm{MSE} = \frac{1}{WH}\sum (x - \hat{x})^2$ e $\mathrm{PSNR} = 10\log_{10}(255^2/\mathrm{MSE})$ dB ($\infty$ para $\mathrm{MSE} = 0$).
7. **Bordas:** dimensões não múltiplas de 8 são completadas por repetição do último pixel; métricas e reconstrução usam só a área original.

## Domínio, limites e erros

- $Q$ inteiro em $[1, 100]$ (`QUALITY`); tabela `jpeg` ou `uniform` (`TABLE`); imagem com lados entre 8 e 512 pixels (`IMAGE_SIZE`) e pixels em $[0, 255]$ (`IMAGE_DATA`); imagem sintética desconhecida (`IMAGE`); bloco fora da imagem no inspetor (`BLOCK`). Os erros são `RangeError` com a propriedade `code`.
- Apenas luminância: sem componentes de cor nem subamostragem 4:2:0; sem modo progressivo, codificação aritmética do JPEG ou reinícios.
- O PSNR não mede a qualidade percebida; a comparação JPEG × uniforme deve ser avaliada também visualmente.

## Referências gerais

- ITU-T Recommendation T.81 | ISO/IEC 10918-1, *Digital compression and coding of continuous-tone still images*, 1992 (Anexo K, Figura 5, F.1.2).
- Wallace, G. K. "The JPEG still picture compression standard", *Commun. ACM*, vol. 34, no. 4, pp. 30–44, 1991.
- Ahmed, N.; Natarajan, T.; Rao, K. R. "Discrete cosine transform", *IEEE Trans. Computers*, vol. C-23, no. 1, pp. 90–93, 1974.
- Independent JPEG Group, libjpeg (`jpeg_quality_scaling`), para a convenção de escala por $Q$.

## English

The application models baseline-JPEG-style coding of a grayscale image: orthonormal 8×8 DCT, the T.81 Annex K luminance table (or a flat table of 16) scaled with the IJG quality convention, zigzag scan, (run, size) symbols with ZRL/EOB, differential DC and a rate estimate with optimal Huffman codes plus amplitude bits (no headers, table cost or 16-bit length limit). It shows the original, reconstruction and error images, a rate–distortion curve for both tables, a block inspector and the DCT basis. Shared algorithms live in `assets/js/core/transform-coding.js`.

## Español

La aplicación modela la codificación estilo JPEG baseline de una imagen en escala de grises: DCT ortonormal 8×8, tabla de luminancia del Anexo K de la T.81 (o una tabla plana de 16) escalada con la convención de calidad de la IJG, lectura en zigzag, símbolos (racha, categoría) con ZRL/EOB, DC diferencial y una estimación de tasa con códigos de Huffman óptimos más bits de amplitud (sin cabeceras, costo de tablas ni límite de 16 bits).
