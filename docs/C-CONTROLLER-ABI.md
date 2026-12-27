# ABI v2 dos blocos de controlador compilado

Contrato entre o FastSim e o código compilado dos blocos **C Code Block** (`c_function`), **BlackBox Controller** (`blackbox`) e **Simulated DSP** (`dsp`). Plano e decisões: `docs/FASTSIM-PLANO-MELHORIAS.md` (itens 4 a 6). O `simple_c` continua na ABI v1 (`assets/js/fastsim/simple-c.js`) e não usa este contrato.

Executor: `assets/js/fastsim/c-controller.js` (`describeController`, `createController`). Roda no Worker da simulação, uma `WebAssembly.Instance` por bloco e por execução.

## Exports do módulo

Sem imports, sem seção `start` (ver `inspectBlackBoxModule`). Os endereços são de `double` (padrão) ou `float` (`prec` 4 no descritor), alinhados ao tamanho do tipo e dentro de `memory`.

| Export | Obrigatório | Função |
|---|---|---|
| `memory` | sim | memória linear |
| `int __eevl_abi(void)` | sim | devolve `2` |
| `const char *__eevl_desc(void)` | sim | endereço do descritor JSON (texto terminado em NUL) |
| `real *__eevl_inputs(void)` | sim | vetor das entradas, portas concatenadas na ordem do descritor |
| `real *__eevl_outputs(void)` | sim | idem para as saídas |
| `void __eevl_step(void)` | sim | tarefa rápida, a cada `Ts` |
| `void __eevl_step_slow(void)` | se `slow` | tarefa lenta, a cada `TsSlow` |
| `void __eevl_init(void)` | não | chamada uma vez por instância, depois de escritos `Ts` e os parâmetros |
| `real *__eevl_period(void)` | não | onde o motor escreve `Ts` (período efetivo) |
| `real *__eevl_period_slow(void)` | não | onde o motor escreve `TsSlow` |
| `real *__eevl_param(int i)` | se há parâmetros | endereço do parâmetro `i` (ordem do descritor) |

## Descritor

```json
{"abi": 2, "prec": 8,
 "inputs":  [{"name": "vo"}, {"name": "iabc", "width": 3}],
 "outputs": [{"name": "d"}],
 "params":  ["Kp", "Ki"],
 "slow": false}
```

Nomes são identificadores C (`[A-Za-z_][A-Za-z0-9_]*`), sem repetição; `Ts` não pode ser nome de parâmetro. No máximo 16 portas de entrada, 16 de saída e 16 parâmetros; largura de 1 a 4096 (padrão 1). `prec` é 8 (padrão) ou 4. O descritor permite ao FastSim listar pinos de um `.wasm` sem o código-fonte.

## Ciclo de vida

1. `createController(bytes, {values, Ts, TsSlow})` valida o módulo, lê o descritor, escreve `Ts`, `TsSlow` e os parâmetros (uma vez), chama `__eevl_init`.
2. A cada instante de amostragem: o motor escreve as entradas, chama `__eevl_step_slow` (se vence) e depois `__eevl_step`, e lê as saídas. **Em instante coincidente a tarefa lenta roda primeiro.** As saídas ficam seguradas entre instantes.
3. `reset()` cria uma instância nova do mesmo módulo (estado inicial do código). Toda nova execução faz o mesmo.
4. Um trap (divisão inteira por zero, `unreachable`, acesso fora da memória, estouro de pilha) vira `ControllerError` com `code: 'trap'` e o id do bloco no início da mensagem.

## `eevl.h`

`assets/js/c-compiler/eevl-header.js` fornece o texto do cabeçalho `eevl.h`, passado ao compilador junto com os arquivos do usuário.

- **Math.** O sysroot do WCC tem `exp log sqrt atan atan2 fmod floor fabs sinh cosh tanh log10` em `double` com erro relativo menor que 1e-13, mas `sin`, `cos`, `tan` (erro ~1e-8), `asin` (~1e-10) e `pow` (~1e-4) são imprecisas. O cabeçalho as substitui por versões próprias (redução de argumento em três partes e série de Taylor; `pow` por multiplicação para expoente inteiro até 1024 e `exp(y·log x)` nos demais casos). Argumentos acima de 1e6 passam antes por `fmod`, com perda de precisão. Os nomes `sinf`, `cosf`, `sqrtf`, `powf`, `floorf` etc. (ausentes do sysroot) calculam em `double` e arredondam para `float`.
- Verificação: `tests/c-controller.test.mjs` compara com `Math` do JavaScript (erro relativo máximo 1e-13) em grade que inclui argumentos negativos e grandes.

## Segurança

Código de usuário ou de terceiros roda dentro do Worker da simulação, sem imports (só enxerga a própria memória).

- **Memória.** O WCC declara só o mínimo (1 página). `limitMemory` (`assets/js/fastsim/wasm-limits.js`) reescreve a seção de memória do binário para que o máximo seja o teto (padrão 16 MiB) ou o máximo menor que o módulo já declare; `memory.grow` além disso falha. Mínimo acima do teto, memória compartilhada, ausente ou mais de uma: módulo recusado (`ControllerError` `memory` ou `module`). `createController` e `describeController` aplicam o teto (`maxMemory`). O `.wasm` guardado no modelo não é alterado; o teto vale no módulo que roda.
- **Laço infinito.** O Worker não processa eventos enquanto executa Wasm, então nenhum temporizador interno o interrompe. `assets/js/workers/heartbeat.js` (`superviseWorker`) vigia de fora: toda mensagem do Worker (`progress`, `chunk`, `log`, que o motor já envia quando cede) renova um prazo, e sem mensagem em 5 s o Worker é terminado (`terminate()` interrompe até `while(1)` em Wasm). Custo por passo: zero. A pausa só suspende o prazo depois que o próprio Worker confirma (`pausedWait`, enviado de dentro do laço de pausa): se o código está preso, o Worker nunca confirma e Pausar não impede a parada (testado: laço infinito, Pausar, Parar). A página só o liga em modelos com blocos de código (`simple_c`, `c_function`, `blackbox`, `dsp`; `programmableBlocks`) e informa os ids desses blocos. Limite conhecido: um trabalho legítimo que fique mais de 5 s sem nenhuma mensagem (por exemplo, um script `init` muito pesado) seria interrompido; o prazo ainda não é configurável na janela da simulação. **Cobertura:** a vigilância existe só na página do FastSim (`experiments/fast-sim/app.js`). Fora dela (scripts EEVL, CLI, testes em Node), nada interrompe um laço infinito em Wasm; quem usa o motor diretamente precisa de seu próprio limite (por exemplo `superviseWorker` ou um Worker com `terminate()`).
- **Traps** viram erro do bloco (ver Ciclo de vida). Instrumentação com combustível (contar instruções) fica para depois, se a vigilância por batimento se mostrar insuficiente.

## BlackBox Controller (`blackbox`)

O bloco **BlackBox Controller (Wasm)** da categoria Scripts executa um módulo já compilado neste contrato, sem fonte (`assets/js/fastsim/blackbox.js`, painel em `experiments/fast-sim/blackbox-panel.js`).

- **Importar:** o botão "Importar .wasm" lê o arquivo (até 4 MiB), inspeciona-o num Worker (`controller-inspect-worker.js`: `describeController`, SHA-256) e grava, numa única transação desfazível, o módulo em base64 (`cWasm`), o nome e o SHA-256 (`bbName`, `bbHash`) e os pinos que o descritor declara (`nin`, `nout`, `inNames`, `outNames`, `parNames`, e `slowRatio` conforme o módulo tenha ou não tarefa lenta). O desenho não precisa de WebAssembly.
- **Simulação:** os pinos do bloco devem ser os do módulo; se alguém os editar à mão, a simulação para com "import the module again". Os limites de memória (16 MiB) e a vigilância contra travamento valem como no C Code Block. O módulo é caixa-preta: o bloco mostra tamanho e SHA-256, e nada mais é auditável.
- **`.evlm`:** `B1 = blackbox(inputs={adc: a}, outputs={est: o}, parameters={tau: 1e-3}, Ts=1e-4)` com `file='controladores/observador.wasm'`: o módulo só existe na pasta do projeto, o `.evlm` nunca o carrega. Ver `docs/evlm/examples/buck_isr.evlm`.
- **Gerar módulos:** o C Code Block e a página `experiments/c-wasm/` (campos de pinos, nomes, parâmetros e tarefa lenta) geram módulos neste contrato.

## DSP simulado (`sim_dsp`)

O bloco **DSP simulado** (categoria Scripts) modela, de forma genérica e sem presets de chip, um processador digital que executa um controlador: canais analógicos → **ADC** → programa → **DAC** → saídas, disparado a cada `Ts` (a interrupção). Os periféricos são funções puras em `assets/js/fastsim/dsp-peripherals.js`; o bloco está em `assets/js/fastsim/blocks.js` (`BLOCKS.sim_dsp`).

- **Programa** (`prog`): `c` (o projeto C do bloco, o mesmo painel do C Code Block), `blackbox` (módulo `.wasm` importado, como no BlackBox Controller) ou `none` (cada código do ADC vai direto ao canal do DAC de mesmo número, para estudar só os conversores). Fast/slow, parâmetros e limites de memória como nos outros blocos de controlador. Os pinos são canais escalares (sem vetores).
- **ADC** (`adcBits`, `adcMin`, `adcMax`, `adcRule` = `round` | `floor`, `adcGain`, `adcOffset`, `adcPhys`): L = 2^N níveis igualmente espaçados em [min, max] (código 0 ↔ min, código 2^N−1 ↔ max), a mesma curva do bloco quantizador no modo faixa; fora da faixa satura. Erro máximo meio passo com `round` e um passo com `floor`; SQNR ≈ 6,02·N + 1,76 dB para um seno de fundo de escala (testado). Ganho e offset são erros do conversor: converte-se `gain·v + offset`. Cada parâmetro aceita um valor (todos os canais) ou um por canal.
- **O que o programa vê:** o **código inteiro** (como `double`) por padrão; nos canais com `adcPhys = 1`, os volts que o código representa. Na saída, `dacPhys = 1` faz o programa escrever volts (o DAC arredonda para seus códigos); com 0, escreve códigos (arredondados e limitados ao DAC).
- **DAC** (`dacBits`, `dacMin`, `dacMax`, `dacRule`, `dacGain`, `dacOffset`, `dacPhys`): mesma conversão no sentido inverso; a saída é mantida até a próxima atualização. Valor inicial: o código mais próximo de 0 V.
- **Atraso computacional** (`tConv` + `tComp`): tempo do disparo à atualização das saídas. Número inteiro de passos `dt` e menor que `Ts` (senão erro com a conta). Com atraso o bloco **não tem ação direta**: uma malha fechada por ele não é laço algébrico. Exige o passo fixo (erro com o relógio por eventos).
- **PWM:** ver a seção seguinte. Disparo do ADC: `adcTrigger` = `valley` (vale da portadora, padrão), `peak` (pico da triangular, meio período depois) ou `offset` (`trigOffset`); amostrar no pico com recarga no vale reduz à metade a latência do PWM. O instante precisa estar em [0, Ts). Eventos no mesmo instante: a recarga do registrador PWM acontece primeiro e só então o ADC lê e o programa roda; logo, com atraso zero, uma escrita num vale de recarga vale a partir da portadora seguinte, e um disparo meio período antes (ex.: `offset` ou `peak` com recarga no vale) vale já na próxima recarga.
- **`.evlm`:** `D1 = sim_dsp(inputs={v: a}, outputs={q: o}, prog=c, Ts=1e-4, adcBits=12, adcMax=3.3, ...)` com o programa na cerca ```` ```c D1 ```` (e `file=x.h`), ou `file='…'` para o `.c` ou o `.wasm` da pasta do projeto.

### PWM do DSP simulado

Com `npwm` ≥ 1, as **últimas** `npwm` saídas do programa são canais de PWM por contador (`assets/js/fastsim/dsp-pwm.js`); as primeiras vão ao DAC. Cada canal tem os pinos `g` e `gn` (complementares, com tempo morto `pwmDead`, como o bloco PWM) e `pwmActive = low` os inverte.

- **Temporizador:** `pwmFreq` (portadora) e `pwmCounts` N (resolução em contagens por rampa). `pwmType`: `saw` (dente de serra, período = uma rampa, a saída fica alta desde o início do período enquanto contagem < CMP) ou `triangle` (sobe/desce, pulso centrado no vale). CMP ≥ N dá 100 %, CMP ≤ 0 dá 0 %.
- **Registrador sombra:** o programa escreve a cada interrupção (contagens, ou fração de 0 a 1 com `pwmPhys = 1`); o valor passa ao registrador ativo na recarga `pwmReload` (`valley`, `peak`, `both`, `immediate`). Na dente de serra vale e pico coincidem. A latência usual é de um período; o primeiro período fica em 0 %.
- **Bordas exatas:** o temporizador é de forma fechada, então os instantes das bordas independem do passo; com `switchingEvents` ligado elas chegam às chaves no instante exato (`events` do bloco, mesma via do bloco PWM, `pairEdge`); desligado, o gate muda na grade de passos. `Ts` (a interrupção) deve ser múltiplo inteiro do período da portadora.
- **`.evlm`:** `D1 = sim_dsp(inputs={i: a}, outputs={}, pwm={ph: ga}, pwmn={ph: gan}, ...)`: `pwm` lista as redes dos `g` e `pwmn` as dos `gn` (nomes = nomes das saídas do programa).
- Sem programa (`prog = none`), o canal de PWM j usa a fração de fundo de escala do canal de ADC de mesmo índice como razão cíclica (para ver a cadeia ADC → PWM sozinha).

## Fonte do código: pasta do projeto ou incorporado

A pasta do projeto (a mesma do EEVL Scripts e dos modelos) é a fonte principal dos programas. Um bloco com `file` preenchido lê o programa da pasta a cada simulação; o documento guarda só o caminho:

```
C1 = c_function(inputs={v: vout}, outputs={d: duty}, Ts=1e-5, file='controladores/principal.c')
B1 = blackbox(inputs={v: vout}, outputs={x: est}, Ts=1e-5, file='controladores/observador.wasm')
```

- **C Code Block e DSP com `prog=c`:** `file` é o `.c` principal. Os `#include "x.h"` são seguidos recursivamente, primeiro ao lado do arquivo que inclui e depois na raiz da pasta (caminho absoluto, com esquema, com `\` ou com `..` que saia da pasta é recusado; no máximo 32 arquivos). Um `#include` que não está na pasta não é erro do coletor: pode estar num `#if 0` ou num `#ifdef` que a compilação não toma; se a compilação precisar dele, o compilador para na linha do `#include`. Só o ramo de um `#if 0` literal é ignorado (o `#else` dele vale); qualquer outra condição mantém os dois ramos, porque um arquivo a mais é inofensivo e um a menos não é. Para saber quais funções o projeto define (`eevl_init`, `eevl_step_fast`, `eevl_step_slow`), um módulo pequeno (`c-conditionals.js`) lê `#if/#ifdef/#elif/#else` com os `#define` do próprio projeto; uma função em ramo que o projeto mostra que não compila (`#if 0`, `#if MODE == 1` com `MODE` definido como 2) não é tarefa, e o que ele não consegue decidir (por exemplo nomes do compilador) fica como está. Nomes só com letras, dígitos, `_`, `.` e `-`.
- **BlackBox e DSP com `prog=blackbox`:** `file` é o `.wasm` (até 4 MiB). O módulo **só** vem da pasta; o `.evlm` não o carrega. O vínculo é ao **caminho**, não aos bytes: a simulação usa o arquivo que está na pasta agora, registra seu SHA-256 no console (e em `modules` do resultado de `runEvlm`) e avisa quando ele difere do SHA registrado ao escolher o módulo (`bbHash`); «Reler da pasta» atualiza os pinos e o SHA registrado.
- **Sem `file`**, o código C continua incorporado no modelo (cercas ` ```c `), para distribuir um modelo autocontido.
- Sem pasta aberta, um bloco com `file` interrompe a simulação pedindo para abrir a pasta. O módulo compilado fica em cache pelo selo do projeto (`cStamp`), então só recompila quando um arquivo muda.
- **Quem resolve a pasta:** o núcleo compartilhado `runEvlm` (`assets/js/evlm/run.js`) chama `resolveFolderSources` antes de compilar, então a página do FastSim, `simulate` do EEVL Scripts e a AI Connection usam a mesma regra. A fonte é a opção `folder` (leitor da pasta aberta: C e `.wasm`) ou, sem ela, os arquivos de texto entregues em `files` (só C e cabeçalhos). Sem nenhuma das duas, a execução responde `ok: false` com o problema "abra a pasta". **EEVL Scripts:** `simulate` num `for` (ou fora de laço) roda esses modelos. A pré-passagem que reúne os `.evlm` de `component('x.evlm')` (`assets/js/evlm/files.js`) reúne também os programas dos blocos: cada `file='x.c'` ou `file='x.wasm'` do texto de um `.evlm` lido (caminho relativo à raiz da pasta), mais os `#include "x.h"` do C (ao lado do arquivo e na raiz; só `.c` e `.h` são seguidos, um projeto C é só isso). A página os lê da pasta aberta (`prepareRunFiles`); um `.wasm` viaja como base64 dos bytes em texto, porque o mapa de arquivos é de textos, inclusive quando o nome do modelo é calculado (a leitura genérica não toca em `.wasm`). Limites: 64 leituras de programa por modelo, 4 MiB por `.wasm`, e o orçamento total de 20 MB da execução vale também para esses arquivos (o que não cabe vira "não enviado", diferente de "não está na pasta" e de "maior que 4 MiB"). **`parfor` roda esses blocos:** antes da região a página compila o C uma vez (`compileProgramsOf` em `assets/js/evlm/run.js`, via `prepare` do `evlm-host`) e leva os módulos prontos (selo → base64) junto com os arquivos aos Workers de cálculo, que semeiam o cache de `buildCFunction` (`seedCFunctionCache`) e instanciam com o WebAssembly que o motor guardou ao iniciar (`assets/js/fastsim/wasm-host.js`, `holdWebAssembly`). O global `WebAssembly` continua desativado para o código do script: só o motor tem a referência. Um erro de compilação do C não derruba a região: viaja por selo (`compileErrors`) e só a simulação que usa o bloco o recebe, com o diagnóstico do compilador como num `for` (um `validate`, ou uma alternativa que não usa o bloco, não é afetado). Um C cujo código ou pinos dependem do parâmetro da iteração não pôde ser compilado antes e para com a mensagem de `parforPrograms` (use `for`). Parar durante a compilação não dispara a tarefa antiga nem cria Workers de cálculo. A verificação em navegador real (`scripts/check-parfor-programs-browser.mjs`) roda o parfor com C de arquivo e confirma que Parar encerra um laço infinito no C. Um laço infinito no C não tem vigia dentro do Worker: o botão Parar termina os Workers, e o prazo por bloco também. Só os `.evlm` citados em texto (ou pedidos por descritor) são varridos: um nome de `.evlm` montado em tempo de execução não é.
