# Regras de desenho do unifilar da região SEP

Regras para o desenho dos fios de potência de uma região SEP (símbolos, barras, fios), e a verificação delas nos exemplos.
Implementação: `assets/js/editor/sep-drawing-rules.js` (funções puras). Teste: `tests/sep-drawing-rules.test.mjs`, que confere todos os exemplos com região SEP.
Os exemplos gerados por script (IEEE 30 barras, máquina na rede EMT e RMS) usam o roteador em grade do editor (`GridRouter`) com todos os símbolos e barras como obstáculos.

## As regras

Valem para os fios de **potência** (pinos elétricos ou de grupo de fases). Os fios de **sinal** (controle) ficam fora das regras e mantêm suas junções.

| # | Regra | Obrigatória |
|---|-------|-------------|
| R1 | O fio não passa por dentro nem rente ao corpo de um símbolo (transformador, linha, máquina, carga, banco, falta). Só a ponta do próprio fio toca o símbolo ao qual está ligado, e sempre pelo lado de fora. | sim |
| R2 | O fio não corre ao longo nem atravessa uma barra a que não está ligado. Liga-se à barra só numa derivação (tap). | sim |
| R3 | O fio não passa sobre texto (nome, valor). A verificação precisa da medida do texto no navegador: `analyzeSepDrawing` aceita `labelsOf`, e o roteador do editor já trata os rótulos como obstáculos; o teste em Node não a exercita. | opcional |
| R4 | **Ligação só em barra.** Não há junção em T entre fios de potência, e dois fios de grupo de fases não dividem um pino: onde um ramo se divide, há uma barra. Fio que cruza fio nunca liga: cruza a 90°, sem ponto de ligação (o editor hoje desenha o salto/arco nos cruzamentos de redes diferentes; esta regra não o exige nem o proíbe). Um pino de condutor único (neutro, terra, medição) pode receber mais de um fio. | sim |
| R5 | Nenhum cruzamento a menos de 20 px de um pino, derivação ou junção. Nenhum vértice ou ponta de um fio sobre outro fio. Nenhum fio de uma ligação sobre outro. Nenhum pino sobre fio alheio. Fios de derivações diferentes de uma mesma barra contam como fios diferentes, embora sejam a mesma rede. | sim |
| R6 | Roteamento ortogonal, com poucas dobras, poucos cruzamentos e sem "U". | só contados, com teto por exemplo que só diminui |

O transformador fica no meio do ramo entre as duas barras, para evitar cruzamentos (gerador do IEEE 30).

**Ângulos.** As regras acima supõem fios ortogonais, que é o que o editor aceita hoje (o documento recusa fio que não seja horizontal ou vertical, erro `wire-not-orthogonal`). Fios a 45°, só na região SEP, são uma extensão prevista, a fazer em outra mudança.

## De onde vem cada regra

Confirmado:
- **R1, R5 (parcial) e R6:** são os critérios que o repositório já usava para os exemplos SPICE e FastSim (`assets/js/editor/wire-quality.js`, `tests/editor-wire-quality.test.mjs`): fio por dentro de corpo, pino sobre fio, fios sobrepostos, cruzamento junto a pino, "U".
- **Meta de evitar sobreposição de componentes e minimizar cruzamentos; transformador no meio do ramo; "não há regra padrão":** Substation One-Line Diagram Automatic Generation and Visualization, arXiv 1903.09495.
- **Barra horizontal ou vertical, linhas ortogonais, ligações pelas bordas da barra, derivações ordenadas pela posição do outro extremo:** Meira e Wu, VisciPower (Unicamp), https://dca.fee.unicamp.br/projects/prosim_root/publications/congress/meira-wu-2007-vdx.pdf. O artigo não fixa objetivo de minimização de cruzamentos e não trata de fio sobre símbolo.
- **Cruzamento sem ponto não é ligação, ponto é ligação:** convenção geral de esquemas elétricos (All About Circuits, https://www.allaboutcircuits.com/textbook/reference/chpt-9/wires-and-connections/). Não é específica de sistemas de potência.

Não foi possível confirmar:
- **Anarede, PowerWorld, DIgSILENT PowerFactory e ETAP:** não achei regra publicada sobre cruzamento de linhas, fio sobre símbolo ou junção em T. As páginas de ajuda consultadas descrevem ferramentas (o PowerFactory tem uma ferramenta de layout automático; o PowerWorld insere linhas entre barras já posicionadas) e nada sobre estas regras. Nenhuma das regras acima é atribuída a esses programas. Um texto citado de um assistente de IA, sem fonte, afirma que esses programas permitem linhas diagonais: não foi verificado.
- **R2, R3 e a parte de R4 sobre pinos de grupo de fases:** são decisão deste projeto, por legibilidade e para que o ponto de ligação seja sempre a barra. Não foram encontradas como regra em outra fonte.

## Antes e depois (TR6_10, IEEE 30 barras)

![Antes: fio passando sobre TR6_10](images/sep-desenho/tr6_10-antes.png)

![Depois: fios contornam o símbolo](images/sep-desenho/tr6_10-depois.png)

Limitação atual: o editor desenha o salto (arco) nos cruzamentos de redes diferentes; não há ponto de conexão. Fios com extremo comum (por exemplo, dois fios no mesmo pino de condutor único) são comparados por inteiro: só o contato no próprio extremo é permitido; trecho comum conta como sobreposição.
