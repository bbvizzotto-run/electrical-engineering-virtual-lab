# Plano: barramentos, referências e retornos comuns no editor

**Estado:** plano com etapas em implementação (B0 parcial, B1 e B4 parte 1 em PRs empilhadas); **nenhuma etapa altera o comportamento do editor**. Ao concluir cada etapa,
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

**Parcial** (`tests/helpers/rails-fixtures.mjs`, `tests/helpers/rails-measure.mjs`, `tests/editor-rails-baseline.test.mjs`, `tests/fixtures/rails-baseline.json`): três tipos de verificação separados. **Duras** (sempre zero): violações de domínio (cruzamento proibido, eixo dobrado), fio atravessando corpo, corpos sobrepostos, pino sobre fio, fios sobrepostos e fio paralelo a barra a menos de 20 px. **Tetos que só descem**: cruzamentos totais (inclusive os permitidos, como os 6 do retificador de 12 pulsos), cruzamentos junto a pino, U-turns, curvas, comprimento, fios, rótulos de todas as classes e orçamento de roteamento (`expansions`) por fixture e perfil. **Candidato**: o ensaio hierárquico é registrado à parte do fallback (avaliado, selecionado, pulado ou recusado, motivos e as medidas do próprio candidato; por exemplo, `inverter-motor` recusado com 3 cruzamentos e 46 curvas contra 1 e 20 do desenho efetivo); uma promoção deliberada é permitida desde que as verificações duras e os tetos valham. Fixtures: CC-CC, `buck-live`, `dab-battery`, `inverter-motor`, retificador de 12 pulsos, inversor 2L e NPC (peças discretas, ponto médio `o`), Spice (retificador, zener, chave, transformador) e sete negativas/ambíguas com expectativa por rede (`rails`, `unknown`, `notRails` ⊆ `unknown`, `notGroupable`); os positivos trazem `roles` esperados para B1 e `pending` com a etapa responsável (fase, neutro e ponto médio: B3). Registrado: a regeneração **recusa** hoje o `distribution-feeder` (barras e regiões SEP); o desenho armazenado dele é medido (inclusive a folga de barra) e a regeneração fica para a B4. **Pendências da B0:** expectativas de papéis para Spice (adaptador da B1) e as imagens de referência, que dependem de validação visual no navegador (B2/B5); por isso a B0 fica **parcial**, sem declarar validação visual.
- Fixtures de referência, com netlist e imagem do estado atual: buck-live, boost, buck-boost, conversor síncrono, ponte H com barramento CC, inversor trifásico `inverter_2l`/`npc` (ponto médio `o`), retificador de 12 pulsos, alimentador unifilar com barra.
- Fixtures também do **Spice** (o compartilhamento entre editores é objetivo explícito), além de FastSim; reutilizar `tests/helpers/dcdc-fixtures.mjs` (`FIX.buck()`, `FIX.boost()` etc.).
- **Casos negativos e ambíguos** (conversor isolado, dupla alimentação, nó comutado, nó de filtro ou derivação comum, referências de domínios ou ilhas distintas, circuito sem terra, ponte H com fonte flutuante). O que se recusa é a **classificação indevida ou ambígua** e a **inferência de retorno comum entre redes independentes**, não todo rail do circuito: rails locais identificáveis (os dois rails de uma ponte H flutuante, por exemplo) continuam reconhecidos sem referência à terra. Cada fixture declara quais redes são reconhecidas, quais ficam `unknown` e quais não podem ser agrupadas. A heurística CC-CC legada que exige referência pode continuar recusando o candidato.
- Métricas objetivas por fixture, com **baseline próprio** (não há limite universal): rótulos por classe, cruzamentos proibidos (meta zero), curvas, comprimento total, colisões, fios paralelos a menos de 20 px de uma barra, consumo do orçamento; registrar também os candidatos recusados.
- **Aceitação:** `npm test` verde, baseline numérico registrado em `tests/` e imagens em `docs/img/`; zero mudança de comportamento.

### B1. Reconhecimento puro de barramentos e referências

**Implementada** (`assets/js/editor/routing-rails.js`, `tests/editor-routing-rails.test.mjs`): `analyzeRails(components, {references})` devolve, por rede, `role` (`supply`, `return`, `reference`, `unknown`), `polarity` (só por evidência), `evidence`, `pins` e `island`; `rails`, `unknown`, `canGroup(a, b)` (só a mesma rede canônica: incidência nunca une duas redes) e `canAlign(a, b)` (redes diferentes da mesma ilha, ambas com função, que podem ser desenhadas lado a lado sem serem conectadas). `nets` não tem protótipo (identificadores como `__proto__` são redes comuns). `reference` só qualifica um retorno; polaridade é a orientação nominal da evidência, não o sinal de uma tensão parametrizada. As ilhas são um grafo estrutural de caminhos possíveis, não o estado físico de chaves ou capacitores. Faltam o adaptador Spice, os condutores ABC/N e fase/neutro/ponto médio (B3). Evidências: terminais de fonte CC, saída de conversor CC-CC reconhecido (`findDcDcConverters`) e elo CC de ponte (`findPowerBridges`). Ilhas galvânicas: transformador não une as redes dos dois lados. Fases, ponto médio e neutro ficam para B3; as expectativas das fixtures negativas de B0 foram refinadas (uma fonte dá evidência aos seus dois terminais). Nenhum editor chama o módulo ainda.
- Novo `assets/js/editor/routing-rails.js`, em duas camadas separadas:
  1. **Candidatos por incidência de ramos:** redes de potência e seus ramos, sem atribuir função. O grau do nó não basta: um nó de grau 3 ou mais pode ser nó comutado, nó de filtro ou derivação comum. Aceita rails de **dois pinos** (`in` do buck tem só `Vs.p` e `Sx.d`; o do boost, `Vs.p` e `Lx.p`) quando a função for justificada pela camada 2.
  2. **Reconhecimento funcional**, a partir da topologia e da função reconhecida (`findDcDcConverters`, `findPowerBridges`, `findPassiveBranches`), com papel `supply`, `return`, `reference`, `negative-pole`, `midpoint`, `phase`, `neutral` ou **`unknown`**. Um retorno pode estar flutuante; a saída do buck-boost inversor é negativa em relação ao retorno mesmo se desenhada acima dele. **A posição escolhida no desenho não impõe polaridade física.**
- Evidência explícita por papel; caso ambíguo vira `unknown`, nunca por heurística de nomes. Referências de domínios ou ilhas distintas ficam separadas.
- Saída determinística, ordenada por correspondência de terminais (não por identificadores literais), com motivo de recusa.
- **Aceitação:** os testes verificam, por fixture, as redes reconhecidas, as `unknown` e as que não podem ser agrupadas, conforme declarado em B0 (recusa de classificação indevida e de retorno comum entre redes independentes, sem recusar rails locais legítimos); invariância testada por **renomeação e permutação de componentes pela correspondência de terminais**, não por igualdade de IDs (a ordem em `findPowerBridges`, `routing-topology.js`, usa a ordem dos terminais disponíveis e, sem evidência de fase, conserva a ordem original dos dispositivos: a invariância não vem de graça pela reutilização); nenhuma chamada fora de testes e do modo de desenvolvimento. **Riscos:** baixo.

### B2. Barramento CC e retorno comum no posicionamento (dev only)

**Achado ao preparar a B2 (a escopo precisa de decisão antes de implementar):** para os conversores CC-CC que `findDcDcConverters` já reconhece, `planConverterLadder` (`routing-converters.js`) **já** coloca a linha série no alto e um retorno comum abaixo (`railY`, `returnY`), e o baseline da B0 mostra 0 cruzamentos e 0 rótulos de potência em buck, boost, buck-boost, síncronos e buck-live. Reservar corredores a partir de `analyzeRails` não melhoraria esses casos. O ganho real da B2 está nos circuitos que a escada **não** reconhece (conversor isolado, dupla alimentação, ponte H flutuante, filtros em cascata) e em unificar o retorno entre a escada e as pontes. Proposta: reduzir a B2 a esse conjunto, medido contra o baseline da B0, em vez de refazer a escada.

**Resultado da B2 reduzida (medido, sem alterar código de produção):** nos sete circuitos que a escada não cobre, a regeneração atual já dá zero rótulo de potência e zero pino sobre fio; só a ponte H flutuante tem 1 cruzamento (25 fios, 10 curvas) e as duas ilhas independentes têm 16 curvas em 4 fios. Ganho possível pequeno e em circuitos de teste, com risco de regredir os desenhos existentes. **B2 adiada, sem implementação nesta fase**, sujeita à decisão do Lucas e à comparação visual: a ausência de rótulos de potência e de pinos sobre fios não prova ausência de ganho de posicionamento (as duas ilhas independentes têm 16 curvas em 4 fios, e a ponte H flutuante, 1 cruzamento). Os critérios e os números ficam no baseline da B0 (`tests/fixtures/rails-baseline.json`, tetos que só descem) e o trabalho passa para a B3, cujo alvo é mensurável: `inverter-motor` regenerado tem 18 rótulos de potência (Vbus, Va, Vb...) contra 8 no desenho manual publicado.
- Usa B1 para reservar a faixa superior para o rail positivo e a inferior para retorno/referência comum, alinhando os ramos entre elas (convenções do plano da #1035: fonte à esquerda, carga à direita, fluxo horizontal, retorno abaixo).
- Entra como mais um candidato do mecanismo de comparação da regeneração, sob as mesmas guardas e o mesmo orçamento; mostra o candidato efetivo e o motivo da recusa. Reutiliza as guardas existentes de `converterWireRelations` (retorno contínuo, referência única quando aplicável, ausência de rótulos de potência na escada) para não promover alternativa inferior; em caso de recusa, mantém o fallback e o circuito original.
- **Aceitação:** em buck-live, boost, buck-boost e síncrono, o retorno fica contínuo e abaixo, sem rótulos de potência a mais e sem cruzamentos novos; netlist e nomes idênticos antes e depois. **Riscos:** médio (calibração).

### B3. Barramentos trifásicos e pontes

**Achado ao preparar a B3 (não implementada; mudança de núcleo, com efeito em produção):** `placePowerTopology` (`auto-layout.js`) **já** desenha barramento CC, corredores de fase e saída para pontes e retificadores, e está ligada por padrão (`topology !== false`). No `inverter-motor` o candidato é tentado e **recusado**: `cruzamento proibido (thermal/power, W16/W89)`, um fio térmico do IGBT cruza um fio de potência (a mesma família da recusa hierárquica registrada na #1049: pino térmico cercado por fios de potência). Por isso o regenerado tem 18 rótulos de potência (Vbus, Va, Vb...) contra 8 no desenho manual. A correção está no roteamento do pino térmico dos IGBTs dentro desse candidato, não em reservar faixas novas; mexe no caminho de produção e exige validação visual (`scripts/measure-canvas-text.mjs`, Chrome headless). O registro está em `tests/editor-rails-baseline.test.mjs`. Proposta: PR própria, com a validação visual do Lucas, depois da B4.
- Faixas A/B/C (e neutro) como corredores paralelos entre fonte/rede, conversor e carga; generaliza o desenho já existente de retificadores em série e do inversor simples, em vez de criar um segundo.
- **Identidade de condutor, não só posição:** a ordem ABC/N/CC vem dos metadados de grupo e de permutações; sem evidência de fase, a ordem é **indeterminada** e o desenho conserva a original. Testes por renomeação e permutação via correspondência de terminais.
- Ponto médio do NPC (`o`) como corredor próprio; barramento CC do inversor compartilhado entre braços.
- **Aceitação:** inversor 2L, NPC, retificador de 6 e de 12 pulsos com cruzamentos proibidos = 0 e, nos demais, no baseline de B0 por fixture, sem regressão nos tetos de `editor-wire-quality`. O K3,3 de `VISUAL-EDITOR.md` vale **apenas** para a montagem de duas pontes retificadoras em série; não é limite universal. **Riscos:** médio-alto (diagramas com muitos fios).

### B4. SEP/unifilar: barras (entrega própria)

**Parte 1 implementada** (`assets/js/editor/busbar-identity.js`, `tests/editor-busbar-identity.test.mjs`): `busbarSignature` e `busbarIdentityDiff` fixam o que um reposicionamento de barras deve preservar: conjunto de condutores, o que cada pino oculto alcança (seguindo fios e junções, sem nomear junções, de modo que um roteador que as recrie não muda a assinatura), barras que compartilham rede (inclusive barras sem terminal externo) e terminais na rede da barra. Mover barra, cargas ou rota não muda a identidade; trocar de pino oculto só é tolerado com `allowPinMove`, que ainda compara o que o pino alcança; trocar de barra, fundir ou separar barras (por fio direto, junção ou rótulo), mudar condutores, perder ou criar barra são apontados. Os pinos ocultos de uma barra são **uma só rede**, então o pino usado vem do fio. Verificado nos exemplos SEP e com conjuntos ABCN, PN, PR e PMN. **Limite:** a assinatura não protege sozinha a partição elétrica expandida por condutor, os membros das regiões SEP, o valor e a âncora de `bases`, os parâmetros nem a referência angular; o adaptador da parte 2 verifica isso por condutor no documento real. Ainda sem reposicionamento: a regeneração recusa desenhos com barras (`unsupported-drawing`), e a parte 2 precisa decidir como ampliá-la (decisão 5 da seção 4).
- Posicionamento de `busbar` dentro da região SEP: alinhar barras da mesma tensão-base, ramais perpendiculares, ligação de 10 em 10 px, regra `BAR_CLEARANCE` (20 px) como critério de aceite.
- **Não** insere nem remove barras sozinho: barra é só desenho; só reposiciona as existentes, preservando associação de membros, resultados e referência angular.
- **Condutores e identidade:** preservar a associação de cada pino oculto `U<n>t|b` e de cada condutor, e os conjuntos `ABC[N]`, `PN`, `PR`, `PMN` já suportados pelo SEP. Mesma Vbase **não** implica mesma rede ou zona: barras de mesma tensão permanecem distintas, e transformadores, ilhas, permutação de fases e AC/CC são testados. Preservar os dados `bases` ancorados em pinos físicos (`busbar-base.js`).
- **Escopo inicial:** só barras **CA** são reposicionadas; as CC (HVDC) ficam intocadas até haver decisão e suporte de análise.
- `BAR_CLEARANCE` é critério de legibilidade e **não** substitui as verificações de conectividade e colisão.
- Depende de B1 (reconhecimento) e das decisões de região em [SEP-REGION-CANVAS.md](SEP-REGION-CANVAS.md) e [plano de representação unifilar](evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md).
- **Aceitação:** alimentador e IEEE 30 barras redesenhados com **equivalência de partição das redes por condutor, parâmetros e referências** e resultados do fluxo de carga e do curto iguais dentro de tolerância documentada; sem exigir curto em fixtures HVDC cuja análise não é suportada; `tests/bar-clearance.test.mjs` ampliado. **Riscos:** alto (núcleo compartilhado com o SEP).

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

- Netlist, nomes e conectividade idênticos; para SEP, partição das redes idêntica e resultados numéricos iguais dentro de tolerância documentada.
- Sem aumento dos tetos de legibilidade; sem desenho manual alterado; mesmo resultado em execuções repetidas.
- Testes unitários dos módulos puros, regressão do roteamento, verificação visual no navegador e `npm test` completo.
- Documentação e ROADMAP atualizados em cada PR; cada PR sem merge automático.
