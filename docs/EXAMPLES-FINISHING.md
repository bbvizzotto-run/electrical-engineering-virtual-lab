# Acabamento dos exemplos: pontas soltas e rótulos de rede

Requisito do Lucas ([comentário na PR 1021](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1021#issuecomment-8224592729)): exemplos com fios aparentemente soltos e rótulos de rede que não parecem necessários. Esta etapa **mede**, **cria regressões reproduzíveis** e **propõe um candidato opcional** de limpeza local; nenhum peso, teto ou heurística do roteador foi alterado e nenhum exemplo foi modificado.

## O que existe

| Peça | Arquivo | Papel |
|---|---|---|
| Auditoria | `assets/js/editor/wire-finish.js` | Funções puras: ilhas de fios (rótulos não as unem), pontas livres, grupos de fios órfãos, curvas desenhadas como junção, pinos abertos e rótulos por classe. Só mede. |
| Candidato | `assets/js/editor-tools/wire-cleanup.js` | `finishCandidate({registry, document, bodyOf, settle})` devolve um documento **novo** (ou o mesmo, se nada vale a pena) com o que fez e o que recusou e por quê. Nunca altera o documento recebido. |
| Inventário | `scripts/audit-wire-finish.mjs` | Gera a tabela abaixo (`--json`, `--out`). Somente leitura. |
| Capturas | `scripts/capture-wire-finish.mjs` | Antes e depois, no editor FastSim real (Chromium). |
| Testes | `tests/editor-wire-finish.test.mjs` | Um caso pequeno por regra, e a auditoria de todos os exemplos FastSim e SPICE. |

## Definições (o que conta como o quê)

- **Ilha:** fios, junções e pinos ligados por fios ou por pinos no mesmo ponto, **sem** a união que nomes iguais de rótulos fazem. Uma rede (`computeNets`) é uma ou mais ilhas.
- **Ponta livre:** junção em que termina um só fio (ou nenhum), ou extremidade de fio num ponto livre. **Fio órfão:** fios de uma ilha sem nenhum pino de componente. **Curva em junção:** junção em que só dois fios se encontram (desenha um ponto de derivação onde nada deriva).
- **Pino aberto:** pino sem nada ligado nem encostado. É informativo e **não** presume intenção: muitos são saídas opcionais (`theta` de máquina, `p2` de eixo), mas cada exemplo precisa de decisão de autoria.
- **Rótulo na mesma ilha:** o nome também está em outro rótulo da mesma ilha, logo não acrescenta ligação. **Rótulo remoto:** o mesmo nome em ilhas diferentes; é o rótulo que liga. **Rótulo único:** nomeia uma rede sozinho (intenção do usuário). Aterramentos e símbolos de referência nunca entram.
- Desconexões intencionais não são tocadas: nada é ligado por proximidade e nenhum fio que represente intenção do usuário é apagado.

## O candidato

Cada passo é verificado sozinho e só é mantido se (1) a partição dos pinos de componentes em redes for **idêntica** (rótulos fora), (2) nenhum defeito obrigatório crescer (fio pelo corpo, pino sobre fio, sobreposição, cruzamento junto a pino, corpos sobrepostos, violação nova de domínio) e (3), para rótulo trocado por fio, a legibilidade ponderada (mesmos pesos do layout automático, rótulos incluídos) diminuir.

1. Remove pontas livres, grupos de fios órfãos (sem rótulo) e funde junções de grau 2. A conectividade é a do próprio documento (`computeNets`, com os nomes de rótulos desligados), e fio com ponta em ponto livre, e toda a sua ilha, nunca é tocado.
2. Rótulos da mesma ilha: mantém um, remove os demais.
3. Par de rótulos que une duas ilhas: troca por um fio roteado pelo próprio roteador (`settleDiagram` no FastSim, `settleDrawing` no resto) se o fio for curto (padrão: 260 px) e limpo. **Um rótulo sempre fica** (só o rótulo mostra o nome, e nada distingue por si só um nome do usuário de um gerado, como `n1`); os dois só saem se o chamador disser quais nomes o editor gerou (`generatedNames`; o inventário SPICE usa a regra da própria netlist, `!isUserNodeName`, que não prova proveniência e **não** deve ser copiada para um documento de usuário genérico). Nenhum fio de outra rede se move, e defeitos de ramificação (`branchReport`) contam como defeito obrigatório. O rótulo é precificado pela classe da rede: FastSim, pelos pinos de componentes; SPICE, por `spiceNetClass` (rede só de pinos de controle: sinal; qualquer outra: potência), como o roteador analógico. Junção sobre pino conta o pino (incidência do documento, sem ligar por proximidade), e ponta que cai sobre pino não é livre.

Não toca: rótulo com mais de um fio, rede unida por mais de dois rótulos, aterramentos e referências, fios com ponta em ponto livre. É um **candidato opcional**, hoje sem ligação na interface (como o reconhecimento série/paralelo, ele compete com o desenho atual; não se aplica a documentos existentes sem pedido).

## Inventário dos exemplos (desenho como o editor abre)

"Candidato aplica" é quantas mudanças o candidato aceita. Gerado por `node scripts/audit-wire-finish.mjs`.

Gerado por `node scripts/audit-wire-finish.mjs` (limite de fio que substitui um par de rótulos: 260 px). Desenho como o editor abre o exemplo (FastSim: desenho guardado; SPICE: layout automático da netlist).

| Tipo | Exemplo | Comp. | Fios | Pontas livres | Fios órfãos | Curvas em junção | Pinos abertos | Rótulos na mesma ilha | Rótulos remotos | Rótulos únicos | Candidato aplica | Recusas |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| FastSim | anti-windup.evlm | 46 | 44 | 0 | 0 | 0 | 0 | 0 | 20 | 0 | 0 | more-than-two-labels×4, too-far×4 |
| FastSim | buck-live.evlm | 43 | 30 | 0 | 0 | 0 | 2 | 0 | 18 | 0 | 0 | more-than-two-labels×3, too-far×2 |
| FastSim | buck-submodel.json | 21 | 18 | 0 | 0 | 0 | 1 | 0 | 8 | 0 | 0 | more-than-two-labels×2, too-far×1 |
| FastSim | dab-battery.json | 68 | 117 | 0 | 0 | 0 | 2 | 0 | 18 | 0 | 0 | more-than-two-labels×4, too-far×1 |
| FastSim | distribution-feeder.evlm | 23 | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | filtros-medicao.evlm | 13 | 13 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | too-far×1 |
| FastSim | hvdc-elo-emt.evlm | 8 | 6 | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 0 |  |
| FastSim | hvdc-elo-fluxo.evlm | 8 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | ieee30-gd-faltas.evlm | 138 | 148 | 0 | 0 | 0 | 10 | 0 | 0 | 0 | 0 |  |
| FastSim | ieee33-contingencias.evlm | 105 | 108 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | inverter-motor-live.json | 78 | 82 | 0 | 0 | 0 | 1 | 0 | 35 | 0 | 0 | more-than-two-labels×4, too-long×1, too-far×7 |
| FastSim | inverter-motor.json | 75 | 80 | 0 | 0 | 0 | 1 | 0 | 33 | 0 | 0 | more-than-two-labels×3, too-long×1, too-far×8 |
| FastSim | inverter-pll-pq.evlm | 44 | 40 | 0 | 0 | 0 | 6 | 0 | 19 | 0 | 0 | more-than-two-labels×3, too-far×4 |
| FastSim | maquina-rede-falta-emt.evlm | 29 | 21 | 0 | 0 | 0 | 2 | 0 | 7 | 0 | 0 | more-than-two-labels×2 |
| FastSim | maquina-rede-falta-rms.evlm | 20 | 12 | 0 | 0 | 0 | 2 | 0 | 7 | 0 | 0 | more-than-two-labels×2 |
| FastSim | motor-afundamento-emt.evlm | 14 | 12 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |  |
| FastSim | motor-afundamento-rms.evlm | 8 | 6 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |  |
| FastSim | nlss-dc-motor-coulomb.evlm | 7 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | nlss-pendulum.evlm | 5 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | nlss-van-der-pol.evlm | 4 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | pendulum-observer.evlm | 33 | 22 | 0 | 0 | 0 | 2 | 0 | 21 | 0 | 0 | more-than-two-labels×5, too-far×3 |
| FastSim | pv-boost-mrac.evlm | 92 | 93 | 0 | 0 | 0 | 6 | 0 | 41 | 0 | 0 | more-than-two-labels×7, too-far×8 |
| FastSim | pv-generator-live.evlm | 33 | 24 | 0 | 0 | 0 | 0 | 0 | 16 | 0 | 0 | more-than-two-labels×4, too-far×1 |
| FastSim | pv-generator.evlm | 22 | 17 | 0 | 0 | 0 | 0 | 0 | 9 | 0 | 0 | more-than-two-labels×3 |
| FastSim | rectifier-12-pulse-scr.json | 53 | 72 | 0 | 0 | 0 | 4 | 0 | 26 | 0 | 0 | too-far×13 |
| FastSim | rectifier-12-pulse.json | 22 | 42 | 0 | 0 | 0 | 5 | 0 | 0 | 0 | 0 |  |
| FastSim | rl-pi.evlm | 17 | 16 | 0 | 0 | 0 | 0 | 0 | 5 | 0 | 0 | more-than-two-labels×1, too-far×1 |
| FastSim | swer-line.evlm | 21 | 19 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | synchronous-generators.evlm | 104 | 102 | 0 | 0 | 0 | 4 | 0 | 47 | 0 | 0 | more-than-two-labels×8, too-far×3 |
| FastSim | voltage-regulator.evlm | 10 | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| FastSim | widgets-xy.evlm | 23 | 24 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | too-far×1 |
| Spice | rc-lowpass | 5 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | divider-meters | 8 | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | rectifier | 7 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | rlc-step | 6 | 5 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | bjt-bias | 6 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | opamp-inverting | 6 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | zener-regulator | 8 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | transformer | 8 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | switch | 13 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | controlled-sources | 21 | 18 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  |
| Spice | lab-bjt-emitter | 21 | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 0 |  |
| Spice | lab-bjt-pnp | 23 | 23 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 0 |  |
| Spice | lab-fet-mosfet | 24 | 24 | 0 | 0 | 0 | 0 | 0 | 2 | 5 | 0 | hard-defect×1 |
| Spice | lab-fet-depletion | 22 | 21 | 0 | 0 | 0 | 0 | 0 | 0 | 6 | 0 |  |
| Spice | logic-sr-latch | 12 | 14 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |  |
| Spice | logic-d-flipflop | 67 | 58 | 0 | 0 | 0 | 0 | 0 | 28 | 11 | 0 | more-than-two-labels×2, hard-defect×1, too-long×1, too-far×9 |
| Spice | logic-latch-block | 11 | 12 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |  |
| Spice | logic-flipflop-block | 10 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 4 | 0 |  |

**Totais antes → depois do candidato.** FastSim: pontas livres 0, fios órfãos 0, curvas em junção 0, rótulos remotos 334 → 334. SPICE: pontas livres 0, fios órfãos 0, curvas em junção 0, rótulos remotos 30 → 30.

### Leitura

- **Nenhuma ponta livre, fio órfão, curva em junção ou rótulo redundante** em 31 exemplos FastSim e 18 SPICE: o que parece "solto" no desenho não é fio solto na estrutura. As duas causas prováveis são (a) **pinos abertos** (56 no FastSim, de máquinas, medidores e blocos, a decidir um a um; ver `rectifier-12-pulse`, onde o neutro `TR2.n`, os pinos de sinal dos amperímetros e do voltímetro e o terra `GND2` aparecem como pontas) e (b) **rótulos de rede** (334 remotos no FastSim, 30 no SPICE).
- **Rótulos:** nenhum par é trocado por fio hoje. Em todos os exemplos o par está longe (em geral mais de 400 px) ou o fio roteado sai mais longo que o limite ou piora a legibilidade; 57 redes têm três ou mais rótulos, que o candidato não trata. O caso SPICE mais próximo do limite (`qmb_g`, flip-flop D, 240 px) é recusado: o fio roteado passa de 260 px e o outro par próximo (`qmb`) criaria defeito de ramificação ou de roteamento. Ou seja, os rótulos que os exemplos têm são os que o roteador já preferiu a um fio longo ou com defeito.
- **Pinos abertos** ficam como pendência para decisão de autoria, exemplo a exemplo (marcar como "saída não usada", ligar a um terminal ou a um símbolo de fim): é conteúdo do exemplo, não roteamento, e não se mexe sem revisão visual.

## Capturas

- Antes e depois no editor FastSim, par com nome automático (os dois rótulos saem): `docs/img/acabamento-automatic-name-antes.png` e `docs/img/acabamento-automatic-name-depois.png`. Legibilidade ponderada 268 → 28.
- Par com nome do usuário (um rótulo fica): `docs/img/acabamento-user-name-antes.png` e `docs/img/acabamento-user-name-depois.png`. 268 → 120.
- Exemplos representativos, como abrem: `docs/img/acabamento-exemplo-fastsim-inverter-motor.png`, `docs/img/acabamento-exemplo-fastsim-retificador-12-pulsos.png` e `docs/img/acabamento-exemplo-spice-flipflop-d.png`.

## Pendências registradas

- Decidir, exemplo a exemplo, os pinos abertos (acima); regenerar com revisão visual só os que mudarem, preservando netlist e metadados.
- Redes de três ou mais rótulos: candidato de ligação parcial (um fio entre os dois rótulos mais próximos) sem perder o nome.
- Ligar o candidato a um comando opcional do editor (desfazível, um passo) depois de inspeção visual dos exemplos SPICE; hoje é biblioteca e relatório.
- Antes de integrar à interface: testar a netlist serializada (nomes, medidas e referências) do FastSim e do SPICE com mudança efetiva, e validar visualmente o resultado.
- Verificação visual em navegador de uma bateria de casos propostos pelo candidato (até aqui só os dois casos pequenos acima).
