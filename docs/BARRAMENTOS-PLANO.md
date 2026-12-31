# Plano: barramentos, referências e retornos comuns no editor

**Estado:** proposta de planejamento, **sem alteração de comportamento**. Nada aqui está implementado; ao concluir cada etapa,
atualize este arquivo, o [ROADMAP](../ROADMAP.md) e [VISUAL-EDITOR.md](VISUAL-EDITOR.md). Este plano é a etapa seguinte da
[#1035](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1035) (regeneração, topologias CC-CC e
finalização tardia do Canvas), que o lista como "barramentos, referências e retornos comuns" e exige entrega própria para SEP/unifilar.

## 1. O que "barramento" significa aqui

A palavra cobre quatro coisas distintas no repositório. O plano trata de três e deixa a quarta de fora.

| Sentido | Situação hoje | Neste plano |
| --- | --- | --- |
| **Rede de potência compartilhada** (barramento CC `p`/`n`, retorno comum, referência) no esquema convencional | Só a *política* de fios e o reconhecimento de pontes/CC-CC (`routing-topology.js`, `findDcDcConverters`) tocam nisso; há corredores para barramentos CC nas pontes (VISUAL-EDITOR, "Posicionamento por topologia"), mas nenhum reconhecimento geral. ROADMAP: item aberto. | **Etapas B1–B3** |
| **Barramento trifásico** (fases A, B, C, neutro como faixas paralelas) | Feixes `ABC` por porta de grupo (`editor/conductors.js`); no convencional só há faixas dentro das montagens de retificadores em série. | **Etapa B3** |
| **Barra do unifilar SEP** (`busbar`) | Implementada como componente (`assets/js/editor/busbar-base.js`, `bar-clearance.js`, plano unifilar §6.3); a barra é só desenho, com pinos ocultos `U<n>t\|b`, e o posicionamento automático é manual. | **Etapa B4** |
| Barramento de **sinais** EVLM (`bus(...)`) | Outro conceito (nomes `bus.A`...). | Fora de escopo |

## 2. Restrições herdadas (valem para todas as etapas)

- Conectividade e netlist nunca mudam: reconhecimento por terminais, não por nome nem geometria; desenhos manuais e exemplos publicados não são refeitos.
- Perfil hierárquico segue só em desenvolvimento até haver decisão explícita; não afrouxar os tetos de `tests/editor-wire-quality.test.mjs`.
- Referências distintas **não** são unidas (um símbolo de terra não vira rede comum se a netlist não as liga).
- Orçamento determinístico: mesma entrada e mesmo perfil geram mesma geometria; sem busca combinatória nem relógio decidindo geometria.
- Um candidato só substitui o convencional se melhorar a função de qualidade sem defeito geométrico novo (política existente).
- Núcleo puro e compartilhado em `assets/js/editor/` (FastSim e Spice), com adaptador por editor; sem DOM nos módulos de reconhecimento.
- Sem legado: não há compatibilidade com `.evlm` antigos a manter.

## 3. Etapas (uma PR por etapa)

Dependência geral: partir da `main` já com a #1035 e as etapas 1 a 4 dela integradas (regeneração em cópia temporária,
reconhecimento CC-CC, reserva de medidores, finalização de widgets). B1 pode começar antes, pois só lê.

### B0. Evidências de partida (testes e fixtures, sem mudar código de produção)
- Fixtures de referência, com netlist e imagem do estado atual: buck-live, boost, buck-boost, conversor síncrono, ponte H com barramento CC, inversor trifásico `inverter_2l`/`npc` (ponto médio `o`), retificador de 12 pulsos, alimentador unifilar com barra.
- Métricas objetivas para "barramento legível": nº de cruzamentos, rótulos de potência, comprimento total, fios paralelos a menos de 20 px de uma barra, redes de referência com mais de um destino fora do mesmo eixo.
- **Aceitação:** `npm test` verde, baseline numérico registrado em `tests/` e imagens em `docs/img/`; zero mudança de comportamento.

### B1. Reconhecimento puro de barramentos e referências
- Novo `assets/js/editor/routing-rails.js`: dada a lista de componentes e redes, devolve `rails` (rede de potência com 3 ou mais pinos de potência de ramos distintos, com papel `positive`, `negative`/`return`, `phase`, `neutral`) e `references` (redes de terra/referência, mantidas separadas se a netlist as separa).
- Reutiliza `findPowerBridges`, `findPassiveBranches` e `findDcDcConverters` (que já recebem `references`); sem duplicar o reconhecimento de ramos.
- Saída determinística, ordenada por identificador, com motivo de recusa explícito (por exemplo, rede com um só ramo).
- **Aceitação:** classificação correta nas fixtures de B0, invariante a renomear componentes e a reordenar a lista; nenhuma chamada fora de testes e do modo de desenvolvimento. **Riscos:** baixo.

### B2. Barramento CC e retorno comum no posicionamento (dev only)
- Usa B1 para reservar a faixa superior para o rail positivo e a inferior para retorno/referência comum, alinhando os ramos entre elas (convenções do plano da #1035: fonte à esquerda, carga à direita, fluxo horizontal, retorno abaixo).
- Entra como mais um candidato do mecanismo de comparação da regeneração, sob as mesmas guardas e o mesmo orçamento; mostra o candidato efetivo e o motivo da recusa.
- **Aceitação:** em buck-live, boost, buck-boost e síncrono, o retorno fica contínuo e abaixo, sem rótulos de potência a mais e sem cruzamentos novos; netlist e nomes idênticos antes e depois. **Riscos:** médio (calibração).

### B3. Barramentos trifásicos e pontes
- Faixas A/B/C (e neutro) como corredores paralelos entre fonte/rede, conversor e carga, com ordem de fases estável; generaliza o desenho já existente de retificadores em série e do inversor simples, em vez de criar um segundo.
- Ponto médio do NPC (`o`) como corredor próprio; barramento CC do inversor compartilhado entre braços.
- **Aceitação:** inversor 2L, NPC, retificador de 6 e de 12 pulsos sem cruzamento além do mínimo teórico (K3,3 já documentado) e sem regressão nos tetos de `editor-wire-quality`. **Riscos:** médio-alto (diagramas com muitos fios).

### B4. SEP/unifilar: barras (entrega própria)
- Posicionamento de `busbar` dentro da região SEP: alinhar barras da mesma tensão-base, ramais perpendiculares, ligação de 10 em 10 px, regra `BAR_CLEARANCE` (20 px) como critério de aceite.
- **Não** insere nem remove barras sozinho: barra é só desenho; só reposiciona as existentes, preservando associação de membros, `Vbase`, resultados e referência angular.
- Depende de B1 (reconhecimento) e das decisões de região em [SEP-REGION-CANVAS.md](SEP-REGION-CANVAS.md) e [plano de representação unifilar](evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md).
- **Aceitação:** alimentador e IEEE 30 barras redesenhados sem alterar resultados do fluxo de carga e do curto (igualdade numérica), `tests/bar-clearance.test.mjs` ampliado. **Riscos:** alto (núcleo compartilhado com o SEP).

### B5. Validação final e promoção
- Comparação antes/depois no navegador (desktop e celular), escala (mais de 100 componentes), determinismo e latência; decisão de ativar ou não em produção.
- **Aceitação:** critérios da seção 5.

## 4. Decisões que dependem do Lucas

1. **Escopo da palavra "barramentos":** confirmar que B1–B4 cobrem o que você tem em mente (rails/retornos, trifásico e barra SEP), sem o `bus(...)` de sinais. *Recomendação:* sim.
2. **Ordem:** B1→B2→B3→B4 (esquemas convencionais primeiro) ou B4 antes, já que o SEP/unifilar é o que você exercita mais? *Recomendação:* B1, B2, B4, B3 só se o SEP for prioridade; do contrário a ordem natural.
3. **Referências múltiplas:** manter terras distintos separados (e só desenhar a rede comum quando a netlist a une), como o plano da #1035 manda. *Recomendação:* sim, sem exceção.
4. **Rótulos × fio contínuo:** nos retornos longos, preferir fio contínuo (mais legível, mais cruzamentos) ou rótulo de rede? *Recomendação:* fio contínuo no retorno do mesmo conversor e rótulo só acima de um limite de comprimento definido em B0.
5. **Barra automática no SEP:** reposicionar barras existentes apenas (recomendado), ou também sugerir inserir barras onde há derivações? A segunda altera o desenho do usuário.
6. **Ativação:** B5 decide a ativação do perfil hierárquico em produção; fica a seu critério, após ver as imagens.

## 5. Critérios de aceitação gerais

- Netlist, nomes e conectividade idênticos; para SEP, resultados numéricos idênticos.
- Sem aumento dos tetos de legibilidade; sem desenho manual alterado; mesmo resultado em execuções repetidas.
- Testes unitários dos módulos puros, regressão do roteamento, verificação visual no navegador e `npm test` completo.
- Documentação e ROADMAP atualizados em cada PR; cada PR sem merge automático.
