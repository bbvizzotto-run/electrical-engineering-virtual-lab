# Kernels numéricos em WebAssembly

Rotinas numéricas quentes podem rodar em WebAssembly (compilado de Rust), sempre com o JavaScript como referência e
fallback. O aplicativo continua estático: o navegador baixa um `.wasm` já compilado e versionado; nada é compilado no
navegador, e Rust é só ferramenta de desenvolvimento.

## Peças

| Caminho | Papel |
|---|---|
| `native/kernels/` | Crate Rust (`cdylib`, sem dependências e sem wasm-bindgen). Versão do compilador fixa em `rust-toolchain.toml`. |
| `native/network-simd/` | Crate do passo da rede do FastSim com SIMD de 128 bits, num arquivo à parte. Mesma versão do compilador. |
| `assets/wasm/eevl-kernels.wasm`, `assets/wasm/eevl-network-simd.wasm` | Binários versionados, usados pelos aplicativos. |
| `assets/js/core/wasm-kernels.js` | Carregador: `initKernels`, `activeKernels`, `kernelsStatus`, `useJavaScriptKernels`. |
| `scripts/build-wasm-kernels.mjs` | `npm run wasm:kernels` recompila e copia os dois; `--check` recompila e falha se um binário versionado for diferente. |
| `.github/workflows/wasm-kernels.yml` | CI: build reproduzível (`--check`) e testes de paridade quando `native/`, o binário ou o script mudam. |
| `tests/wasm-kernels.test.mjs`, `tests/fastsim-network-simd.test.mjs` | Carregador (fallback, bytes inválidos, interface errada) e paridade bit a bit JS × WASM. |

## Contrato

- **Fallback obrigatório.** `initKernels({mode:'auto'})` nunca lança: sem WebAssembly, com CSP que bloqueia a compilação
  (`script-src` sem `'wasm-unsafe-eval'`, na thread principal ou num Worker de Blob), arquivo ausente, exportação faltando ou interface
  (`kernels_abi()`) diferente de `KERNELS_ABI`, `activeKernels()` fica `null` e os consumidores usam o próprio JavaScript.
  `mode:'js'` força o JavaScript; `mode:'wasm'` exige o módulo e lança se não puder usá-lo (diagnóstico).
- **SIMD à parte.** Um motor sem SIMD recusa o arquivo inteiro que o usa. Por isso o passo da rede fica em `eevl-network-simd.wasm`, com interface própria
  (`network_abi()` e `NETWORK_ABI`): se ele falha, `activeKernels().network` é `null`, os demais kernels continuam e `kernelsStatus()` traz `simd: false` e o motivo.
  O mesmo vale se o download dele não termina em 2 s depois de o módulo principal estar pronto (`NETWORK_WAIT_MS`): é cancelado, e a simulação não espera.
- **Mesmo resultado.** Cada kernel repete a ordem das operações do JavaScript. WebAssembly não contrai `a*b+c` em FMA,
  então o resultado é idêntico bit a bit; os testes comparam os bytes, sem tolerância.
- **Memória.** Interface `extern "C"` sobre a memória linear: `kernels_alloc(n)`/`kernels_free(p, n)` reservam blocos de
  `n` f64. Matrizes constantes (por exemplo `Ad`, `Bd` do cache de topologias do FastSim) são copiadas uma vez e
  liberadas quando o `Float64Array` do JavaScript é coletado; o consumidor não pode alterá-las depois.
- **Build reproduzível.** Toolchain fixa, `Cargo.lock` versionado, `--locked`, `lto`, `codegen-units=1`, `strip`. O
  mesmo código gera o mesmo binário em outra pasta ou máquina; a CI confere o sha256.
- **Mudar a interface** (remover ou alterar uma exportação) exige incrementar `kernels_abi()` e `KERNELS_ABI` juntos.
  Acrescentar uma exportação não exige, mas o carregador deve passar a validá-la.

## Kernels

### `network_interval` e `network_affine` — trecho da rede com SIMD (FastSim)

Com a topologia fixa, um trecho do passo é só álgebra: as saídas do início (`y0`, que os diodos verificam), a propagação do estado, com os termos de inclinação das
entradas, e as saídas do fim. `network_interval` faz os três numa chamada; `network_affine` só as saídas (`evalOut`). Usado por `fastsim/network.js` em qualquer tamanho
de rede, no lugar de `ss_matvec` e `out_matvec`, que ficam para motores sem SIMD.

- **As decisões continuam no JavaScript:** diodos, tiristores, segmentos, eventos, cortes, cache de topologias e erros. `intervalAhead` calcula o trecho antes de saber se
  os diodos aceitam o início; se não aceitam, o resultado é descartado e nada do integrador mudou. O caminho por partes atende discretizações ainda não calculadas, o modo
  cuidadoso e o caso escalar da localização precisa.
- **Memória.** Cada integrador tem uma sessão, dona das suas cópias: a topologia ou discretização que sai do cache é liberada na hora, e o motor encerra a sessão no fim da
  simulação, também em erro ou interrupção (`stepper.dispose`). A coleta de lixo é só uma reserva para integradores abandonados. A memória linear não encolhe, mas é
  reaproveitada pelas simulações seguintes do mesmo Worker. Acima de 256 MiB por sessão (`NETWORK_BUDGET`), ou se a memória não puder crescer, a sessão é encerrada e a
  simulação segue com os outros kernels, com o mesmo resultado.
- **Fontes.** A função `sample(tau, left)` de `stepEvents` deve depender só dos seus argumentos: com SIMD, os três instantes são amostrados antes da conta, que pode ser descartada.
- **Painéis.** As matrizes são copiadas uma vez por topologia, em painéis de 16, 8, 4 e 2 linhas guardados por colunas. Cada linha soma as mesmas parcelas, na mesma ordem
  do JavaScript, e as linhas de um painel avançam juntas: daí o ganho, sem mudar um bit. A soma por linhas de `ss_matvec` não pode ser vetorizada sem mudar a ordem.

Tempo de simulação (Node 22, máquina de 2 núcleos, menor e maior de duas medianas de 5; sinais idênticos nos nove exemplos):

| Exemplo | JavaScript | Kernels sem SIMD | Com SIMD |
|---|---:|---:|---:|
| `inverter-motor` | 2,71 a 2,80 s | 2,87 a 2,96 s | 2,25 a 2,28 s |
| `rectifier-12-pulse` | 1,53 a 1,54 s | 0,97 a 1,00 s | 0,73 a 0,78 s |
| `rectifier-12-pulse-scr` | 1,84 a 1,85 s | 1,35 s | 0,94 a 0,96 s |
| `dab-battery` | 0,77 a 0,80 s | 0,63 a 0,65 s | 0,48 a 0,50 s |
| `synchronous-generators` | 2,87 a 2,92 s | 2,76 a 2,82 s | 2,47 a 2,50 s |
| `motor-afundamento-emt` | 0,28 a 0,30 s | 0,20 a 0,22 s | 0,16 a 0,17 s |
| `ieee30-gd-faltas` | 2,31 a 2,40 s | 0,58 a 0,59 s | 0,47 a 0,53 s |
| `buck_interleaved` | 0,16 a 0,17 s | 0,17 a 0,18 s | 0,14 a 0,16 s |

`buck_perdas` (2 estados) não muda além da variação da máquina.

### `ss_matvec` — passo do espaço de estados (FastSim)

`xn[i] = Bd[i, nu] + Σj Ad[i, j]·x[j] + Σj Bd[i, j]·u[j]`, com `Ad` nx×nx e `Bd` nx×(nu+1) por linhas (a última coluna
é o termo constante). Usado por `fastsim/network.js` (`step` e `subCore`) quando o módulo está ativo e
`nx·(nx + nu + 1) ≥ WASM_MIN_WORK` (100; `stepper(dt, {wasmMinWork})` substitui). Abaixo disso a cópia de `x` e `u`
para a memória linear custa mais que a conta.

Medição (`st.step`, escada RLC com chave, 200 mil passos, Node 22, mesma máquina, resultado idêntico):

| nx | JavaScript | WebAssembly |
|---:|---:|---:|
| 2 | 31 ms | 43 ms |
| 6 | 41 ms | 41 ms |
| 10 | 58 ms | 52 ms |
| 20 | 163 ms | 79 ms |
| 40 | 617 ms | 234 ms |

Os exemplos atuais do FastSim (`inverter-motor`, `buck-submodel`) têm poucos estados e ficam no JavaScript: nesses
não há ganho. O ganho aparece em redes maiores (conversores multinível, várias fases, linhas discretizadas).

### `out_matvec` — saídas da rede (FastSim)

`y[i] = D[i, nu] + Σj D[i, j]·u[j] + Σj C[i, j]·x[j]`, a conta de `evalOut` em `fastsim/network.js`, usada quando
`ny·(nx + nu + 1) ≥ WASM_MIN_WORK_OUT` (200). Por chamada, Node 22: 80 produtos 0,22 → 0,18 µs; 300, 0,71 → 0,36 µs;
3280, 6,5 → 2,5 µs. Com 36 produtos o JavaScript ganha (0,09 contra 0,13 µs).

### `expm_pade` — exponencial de matriz (discretização do FastSim, núcleo, Scripts)

O laço de `expm` de `core/matrix.js`: Padé(6), solução `D·E = N` por `gj_solve` e as quadraturas. O JavaScript valida a entrada,
escolhe o número de quadraturas e copia a matriz uma vez para dentro e uma vez para fora. Atende `c2d` e `c2dSlope`, chamadas a cada
topologia nova de chaves e diodos e a cada fração de passo nova, e tudo o que usa `expm`. A partir de `EXPM_WASM_MIN` (2).

Medição de `expm` (Node 22, mesma máquina, resultado idêntico):

| n | JavaScript | WebAssembly |
|---:|---:|---:|
| 2 | 6,9 µs | 0,8 µs |
| 4 | 20 µs | 1,8 µs |
| 8 | 44 µs | 7,6 µs |
| 20 | 519 µs | 82 µs |
| 40 | 3,3 ms | 0,50 ms |
| 80 | 22,9 ms | 4,2 ms |

Simulações completas, com `out_matvec` e `expm_pade` (tempo de simulação, mediana de 3, Node 22, máquina de 2 núcleos com variação
de cerca de 10%; sinais idênticos byte a byte nos doze exemplos medidos):

| Exemplo | JavaScript | Kernels anteriores | Com os novos |
|---|---:|---:|---:|
| `ieee30-gd-faltas` | 3,25 s | 3,26 s | 1,00 s |
| `rectifier-12-pulse-scr` | 2,65 s | 2,45 s | 1,49 s |
| `rectifier-12-pulse` | 1,77 s | 1,68 s | 1,12 s |
| `dab-battery` | 1,06 s | 0,99 s | 0,69 s |

No Chrome headless da mesma máquina, com o Worker do FastSim (`?engine=js` contra `auto`): `ieee30-gd-faltas` 3,57 → 0,88 s;
`rectifier-12-pulse-scr` 2,66 → 1,59 s, com os mesmos sinais.

Os demais exemplos medidos não mudam além da variação: circuitos com poucos estados e poucas topologias gastam o tempo em blocos,
eventos e testes de diodos, que continuam no JavaScript.

### `expm_taylor` — exponencial da discretização do FastSim

O laço de `expmTaylor` de `core/matrix.js`: Taylor de grau 16 por Paterson–Stockmeyer (6 produtos, sem sistema linear) com ‖X‖∞ ≤ 0,78, e
duas ou três quadraturas a menos que `expm`. `c2dWithSlope` (`core/control.js`) a usa para obter `Ad`, `Bd`, `Bs` e `Bq` de uma vez; antes eram
duas exponenciais. `expm` (Padé(6), igual bit a bit ao SISO original) continua nos demais usos.

As quadraturas dominam o custo: em redes com modos muito mais rápidos que o passo são 20 a 26 nos retificadores e 40 no IEEE 30 barras.
Nesses casos o erro também cresce com elas.

**Precisão.** Pior desvio relativo RMS entre os sinais de cada exemplo, contra a mesma simulação com a exponencial em aritmética dupla-dupla
(27/12/2026):

| Exemplo | Duas exponenciais, Padé(6) | `expmTaylor` |
|---|---:|---:|
| `motor-afundamento-rms` | 1,5e-4 | 3,6e-6 |
| `motor-afundamento-emt` | 1,1e-5 | 7,9e-7 |
| `synchronous-generators` | 7,3e-8 | 6,0e-9 |
| `dab-battery` | 9,4e-5 | 5,9e-5 |
| `rectifier-12-pulse-scr` | 1,9e-3 | 1,8e-3 |
| `rectifier-12-pulse` | 2,1e-2 | 2,2e-2 |
| `inverter-motor` | 8,4e-2 | 5,4e-2 |

Nos três últimos o erro das matrizes, amplificado pelas quadraturas em redes rígidas, muda a sequência de trocas dos diodos em alguns passos, e as duas exponenciais têm
desvio parecido. Método, convergência com o passo e limites em [fastsim-expm.md](validation/fastsim-expm.md). A simulação no tempo do IEEE 30
barras não serve de comparação ([SEP-IEEE30.md](SEP-IEEE30.md): ressonâncias sem amortecimento, dependentes do passo).

### `mm_real` — produto de matrizes reais (Scripts)

`A*B` real × real (nenhum escalar, nenhum complexo) com pelo menos 64 multiplicações (`MM_WASM_MIN` em `script/runtime/ops.js`)
roda em WebAssembly quando os kernels estão ativos (`activeKernels().matmulReal`). Mesma ordem de laços e de somas do
`mtimes` em JavaScript (`out[i,j] += A[i,l]·B[l,j]`, l crescente, a partir de zero): idêntico bit a bit, inclusive NaN,
Inf e -0 (`tests/wasm-kernels.test.mjs`). Os operandos são copiados para uma área reutilizada da memória linear e o
resultado volta; no exemplo da RNN (matrizes 12×12) isso já compensa. Medição de uma chamada (Node 22): 12×12·12×1
0,35 → 0,25 µs; 64×64·64×1 7,2 → 3,2 µs; 64×64·64×64 429 → 125 µs; 200×200·200×200 12,5 → 3,7 ms.

### `gj_solve` — `msolve` denso (núcleo, Scripts, controle)

Gauss–Jordan com pivotamento parcial de `kmsolve` (`core/matrix.js`), com as mesmas trocas de linha, o mesmo teste
de pivô (`máx|pivô| ≤ tol` ⇒ singular) e o mesmo salto de fator nulo. Atende `msolve`, `inv`, `expm`, `logm` e tudo o
que os usa (por exemplo `A\B` e `inv` do EEVL Scripts, `sys.js`, `fn-control.js`) quando o módulo está ativo e
`n ≥ MSOLVE_WASM_MIN` (3). A validação, a tolerância e a conversão de arrays continuam no JavaScript; o erro de matriz
singular é o mesmo (`code = 'SINGULAR_MATRIX'`).

Medição de `msolve(A, B)`, A aleatória, mediana por chamada (máquina de desenvolvimento; Node 22 e Chromium headless
da mesma máquina; resultado idêntico):

| n × m | Node JS | Node WASM | Chromium JS | Chromium WASM |
|---|---:|---:|---:|---:|
| 2 × 1 | 0,17 µs | 0,12 µs | 0,11 µs | 0,10 µs |
| 3 × 1 | 0,83 µs | 0,17 µs | 1,2 µs | 0,17 µs |
| 8 × 1 | 2,4 µs | 0,74 µs | 2,6 µs | 1,1 µs |
| 16 × 1 | 9,9 µs | 5,1 µs | 8,5 µs | 3,3 µs |
| 32 × 1 | 62 µs | 27 µs | 27 µs | 15 µs |
| 64 × 64 | 976 µs | 300 µs | 945 µs | 590 µs |
| 128 × 1 | 1,8 ms | 0,73 ms | 1,3 ms | 0,77 ms |

Em n = 1 e 2 o JavaScript empata ou ganha (daí o limiar 3). O salto do JavaScript a partir de n = 3 vem da matriz de
trabalho `Float64Array` com mais de 8 elementos, que o V8 aloca fora do heap. No EEVL Scripts (modo rápido, laço com
`x = A\b`, Node 22): n = 4, 151 mil resoluções: 339 → 122 ms; n = 10: 111 → 81 ms; n = 30: 62 → 40 ms; n = 100:
40 → 22 ms; mesma saída impressa com 17 dígitos.

### `sp_refactor` e `sp_solve` — LU esparsa (`core/sparse.js`)

Porta das duas rotinas quentes da LU esparsa Gilbert–Peierls do spice-ts (MIT; o código vendor em
`assets/vendor/spice-ts/` continua intacto e é o fallback): `refactorWithPivots` (refatoração com a sequência de pivôs
da última fatoração completa) e `solve` (substituições com L e U). A análise do padrão, a fatoração completa com
pivotamento e as decisões de troca de pivôs continuam no JavaScript do vendor: depois de cada fatoração completa o
adaptador `createSparseFactorization` copia a estrutura e os fatores para a memória do módulo, e as refatorações
seguintes rodam lá enquanto os pivôs valerem. Fatores, soluções, erros (`SingularMatrixError` na mesma coluna) e
`statistics` são os mesmos de uma execução sem WebAssembly. Usado só a partir de `SPARSE_WASM_MIN` (64) incógnitas; a
LU complexa (análise AC) continua no JavaScript.

Medição (refatoração + solução, malha 2D, Node 22, mesma máquina; resultado idêntico):

| n | nnz | JavaScript | WebAssembly |
|---:|---:|---:|---:|
| 25 | 105 | 3,6 µs | 2,8 µs |
| 64 | 288 | 9,8 µs | 6,3 µs |
| 225 | 1065 | 60 µs | 30 µs |
| 900 | 4380 | 469 µs | 222 µs |
| 3600 | 17760 | 3,8 ms | 1,7 ms |

No transiente do Spice a LU é uma parte pequena do tempo (cerca de 8% numa escada de 300 seções com diodos; o resto é
avaliação de dispositivos e montagem), então o ganho total fica dentro do ruído da medição. Os exemplos atuais têm
menos de 64 incógnitas e continuam inteiramente no JavaScript. Estas rotinas são a base do laço de Newton em Rust
(próxima fase), onde a montagem e a LU ficam no módulo sem cópias a cada iteração.

## Newton do Spice em Rust (fase 5a)

`solveNonlinearTransient` (`circuits/nonlinear-transient.js`) roda o laço de Newton inteiro em Rust (`native/kernels/src/newton.rs`,
`nt_run`) para circuitos **lineares com diodos, chaves, MOSFETs e BJTs** (fases 5a, 5s, 5b e 5c): montagem de G e do vetor, avaliação dos diodos, refatoração LU com os
pivôs já escolhidos, solução, limitação de junção e teste de convergência, sem cópias entre iterações.

- **Escolha por circuito.** Se houver BJT ou MOSFET do modelo de laboratório, BJT Gummel-Poon com capacitâncias (CJE/CJC/TF/TR), BJT com CJS ou IRB, fonte comportamental ou diodo do modelo simples com `CJO`/`TT` ≠ 0,
  o circuito inteiro roda no JavaScript, como antes. Entram no Rust os BJTs (Ebers-Moll e Gummel-Poon de corrente contínua, resistência de base, capacitâncias de junção e difusão do Ebers-Moll, limitação com amortecimento no domínio GP), os MOSFETs de nível 1 (com as capacitâncias constantes de porta CGS/CGD, inclusive as de CGSO/CGDO), as chaves (`SW` e `VSWITCH`, `switch-model.js`) e a
  capacitância de junção e de difusão dos diodos (`diodeCharge`). Fica no JavaScript também se o WebAssembly não carregou.
- **Pivôs.** Na primeira iteração (ou quando os pivôs deixam de servir) o Rust devolve `NEED_SYNC`; o JavaScript faz a
  fatoração do spice-ts (`createSparseKernelSession().sync`), recarrega o espelho e o Rust continua.
- **Overflow/NaN.** O Rust devolve `BAILOUT` e o passo é refeito inteiro no JavaScript, que reproduz o erro exato.
- **exp e log.** Para dar o mesmo resultado, `exp` e `log` do Rust replicam os do V8 (`exp(1) = Math.E`; `log` é o fdlibm
  portado). Conferido em ~25 milhões de amostras sem diferença. Em outros navegadores o `Math.exp/log` pode diferir em
  ulps; nesse caso o resultado difere nesse nível. O teste verifica isso com `probeExpLog`.
- **Funções do motor.** `tanh` e `expm1` (chaves) são portas do fdlibm, conferidas em 12 milhões de amostras sem diferença.
  O `Math.pow` do V8 usa a `pow` da libc da plataforma, que nenhuma porta reproduz (a `powf` do Rust difere em ~4% dos
  casos); por isso o módulo **importa** `env.pow` (= `Math.pow`) para a capacitância de depleção do diodo. O carregador
  fornece o import; quem instanciar o `.wasm` por conta própria precisa passar `{env:{pow:Math.pow}}`.
- **Verificação 5c** (BJT, Node 22): 9 netlists (Ebers-Moll, com capacitâncias, PNP, Gummel-Poon com VAF/IKF, com RB/RBM, par diferencial,
  amplificador) e 600 circuitos aleatórios com BJT, MOSFET, chave e diodo, sem nenhuma diferença; exemplos do editor idênticos. Usa
  `exp` (já verificado) e `sqrt`, que é exata. Tempo (JS → WASM): chave com BJT 41 → 18 ms, com capacitâncias 47 → 22, Gummel-Poon com RB
  79 → 38, amplificador emissor comum 27 → 11 ms (2,1–2,4×).
- **Verificação 5b** (MOSFET, Node 22): 8 netlists (chave NMOS, inversor CMOS, amplificador do editor, VDS reverso, PMOS de lado alto,
  meia ponte, MOSFET com chave) e 600 circuitos aleatórios com MOSFET, chave e diodos, sem nenhuma diferença; os exemplos do editor
  idênticos. As contas do MOSFET só usam +, −, ×, ÷ (sem funções transcendentes), então a paridade é exata. Tempo (JS → WASM):
  amplificador do editor 16 → 9 ms, inversor 24 → 12 ms, meia ponte 183 → 89 ms, PMOS de lado alto 92 → 43 ms (1,8–2,1×).
- **Verificação 5s** (Node 22): 8 netlists de buck (SW, VSWITCH, retificador síncrono, passo fixo, diodo com CJO/TT) e 600
  circuitos aleatórios com chaves e diodos com capacitância, sem nenhuma diferença; buck do editor 286 → 172 ms (1,7×),
  mesmo buck sem CJO 29 → 16 ms. Com chaves os pivôs mudam com mais frequência (a condutância varia 1e6×), então há mais
  sincronizações com o JavaScript do que nos circuitos só com diodos.
- **Verificação** (Node 22): 15 netlists nomeadas e 1150 circuitos aleatórios sem nenhuma diferença entre JavaScript e
  WebAssembly (resultado completo, inclusive estatísticas e falhas); 11 netlists extremas, 4 delas com bailout.
- **Medição** (escada RC com diodos, mesma máquina): 20 seções 27 → 10–17 ms; 100 seções 76–117 → 42–47 ms; 300 seções
  308–325 → 126–141 ms (1,7–2,5× mais rápido). Circuitos pequenos (retificador) ganham pouco.

O Worker `circuits/analysis-worker.js` chama `initKernels()` em segundo plano. `kernelsUsage()` conta sessões, passos,
sincronizações e bailouts do Rust (para testes e diagnóstico).

## Onde é carregado

- `fastsim/sim-worker.js` chama `initKernels` uma vez por modo pedido (`msg.engine`: `'auto'` padrão, `'js'`,
  `'wasm'`) e escreve o motor em uso no log. Num Worker de módulo carregado de arquivo, a compilação é permitida mesmo
  com `script-src 'self'`.
- `script/exec/runtime-worker.js` (EEVL Scripts) chama `initKernels()` em segundo plano ao iniciar, inclusive nos Workers das iterações do
  `parfor`. O Worker nasce de um Blob URL e herda a CSP da página: `experiments/scripts/index.html` tem `'wasm-unsafe-eval'` (decisão do
  autor, 27/12/2026), que só permite compilar WebAssembly; `eval` e `Function` continuam bloqueados. O Worker desliga `WebAssembly` e
  `fetch` para o código gerado; o carregador usa as referências que guardou ao ser importado. Uma página que hospede o Scripts sem essa
  permissão (AI Connection, por exemplo) roda em JavaScript.
- `circuits/analysis-worker.js` (Spice) chama `initKernels()` em segundo plano ao iniciar.
- Fora de Workers (thread principal) nada chama `initKernels`: `msolve` continua em JavaScript.
- `experiments/fast-sim/` aceita `?engine=js` ou `?engine=wasm` na URL, para comparar e diagnosticar.

Próximas etapas (MOSFET, BJT, capacitâncias, chaves no Newton em Rust) estão fora deste documento até serem implementadas.

## Fora do escopo: bloco `nlss`

O bloco Non-linear state space do FastSim ([FAST-SIM.md](FAST-SIM.md), seção 18) executa funções de usuário em EEVL Scripts; elas não são kernels fixos e **permanecem em JavaScript** (sem caminho Rust/WASM). Os kernels deste documento continuam valendo para as partes numéricas do motor ao redor.
