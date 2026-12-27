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
- **`.evlm`:** `B1 = blackbox(inputs={adc: a}, outputs={est: o}, parameters={tau: 1e-3}, Ts=1e-4)` e o módulo em uma cerca de linguagem `wasm` com o nome do bloco, em base64 (quebras de linha ignoradas): ```` ```wasm B1 ````. Ver `docs/evlm/examples/buck_isr.evlm`.
- **Gerar módulos:** o C Code Block e a página `experiments/c-wasm/` (campos de pinos, nomes, parâmetros e tarefa lenta) geram módulos neste contrato.
