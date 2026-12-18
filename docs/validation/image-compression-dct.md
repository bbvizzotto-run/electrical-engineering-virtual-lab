# Validação — Compressão de imagem com DCT (estilo JPEG)

- **Versão do modelo:** `1.0.0`
- **Ambiente de execução dos testes:** Node.js `v22+` (`node --test tests/transform-coding.test.mjs tests/image-compression-dct.test.mjs`)
- **Escopo:** verificação analítica e por propriedades dos algoritmos puros em `assets/js/core/transform-coding.js` e do experimento em `simulators/signal-processing/image-compression-dct/model.js`. A taxa é uma estimativa; não foi comparada byte a byte com arquivos de um codificador JPEG de produção.

## Casos verificados

| Caso | Critério / referência | Resultado |
|---|---|---|
| Matriz da DCT | $\mathbf{A}\mathbf{A}^\mathsf{T} = \mathbf{I}$ (tolerância $10^{-14}$) | Aprovado |
| DCT/IDCT | 50 blocos aleatórios: reconstrução perfeita ($10^{-9}$) e conservação de energia (Parseval) | Aprovado |
| Bloco constante | $X_{00} = 8c$ e demais coeficientes nulos | Aprovado |
| Funções de base | A DCT de cada base $(u, v)$ é o impulso unitário em $(u, v)$ | Aprovado |
| Zigue-zague | Primeiros 15 e últimos 4 índices iguais à Figura 5 da T.81; permutação de 64 | Aprovado |
| Escala por $Q$ | $Q = 50$ reproduz o Anexo K; $Q = 100$ dá $\Delta = 1$; valores de $Q = 10$ e $Q = 75$ conferidos à mão; limites $[1, 255]$ | Aprovado |
| Quantização | $|X - \hat{X}| \le \Delta/2$ | Aprovado |
| Categorias e símbolos | Categorias de $0$ a $-1023$; corrida de 18 zeros codificada como ZRL + corrida 2; EOB presente ou ausente conforme o último coeficiente | Aprovado |
| PSNR | Valor analítico para MSE = 5; $\infty$ para imagens idênticas | Aprovado |
| Quase sem perdas | $Q = 100$ (tabela JPEG): PSNR > 55 dB nas quatro imagens sintéticas | Aprovado |
| Monotonicidade taxa–distorção | Taxa não decrescente e MSE não crescente (tolerância 2 %) em $Q$, para as 4 imagens e as 2 tabelas | Aprovado |
| Conteúdo × taxa | Gradiente < cena < bordas e gradiente < textura em bits/pixel para $Q = 50$ | Aprovado |
| Imagem constante | Reconstrução exata e menos de 3 bits por bloco | Aprovado |
| Contagem de bits | Taxa igual à soma recontada de Huffman DC + Huffman AC + amplitudes | Aprovado |
| Tamanho não múltiplo de 8 | Preenchimento por repetição e recorte na reconstrução (21×13) | Aprovado |
| Inspetor | Níveis e reconstrução do bloco iguais aos do codificador | Aprovado |
| Entradas inválidas | Códigos `QUALITY`, `TABLE`, `IMAGE`, `IMAGE_SIZE`, `IMAGE_DATA`, `BLOCK` | Aprovado |
| Traduções | Mesmas chaves e marcadores em PT-BR, EN e ES; delimitadores `$` balanceados | Aprovado |

## Referências

- ITU-T T.81, Wallace (1991) e Ahmed, Natarajan e Rao (1974), conforme [IMAGE-COMPRESSION.md](../IMAGE-COMPRESSION.md).
