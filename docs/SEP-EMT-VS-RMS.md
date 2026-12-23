# EMT trifásica × RMS fasorial no mesmo circuito

Rede de 13,8 kV (500 MVA, X/R 10) com duas linhas de 10 km em paralelo e uma máquina síncrona de campo externo de 3 MW (Sbase 10 MVA, H ≈ 5,3 s, Rs 0,01 Ω, Ld = Lq = 8 mH, Maf 0,05 H, Rf 2 Ω, Lf 1 H). Falta trifásica de 60 ms (Rf 2 Ω) no terminal da máquina, de 0,2 a 0,26 s; no segundo caso a linha B abre ao eliminar a falta.
A EMT parte do regime (`steadyStart`) com torque constante no eixo e campo em tensão constante; a RMS parte do fluxo com `flowPm = −3 MW` e `flowV = 13,8 kV`. A tensão de campo da EMT é a que dá 13,8 kV no terminal (busca por secante, só no ponto de partida); nada foi ajustado depois.
Da EMT se extrai a sequência positiva em 60 Hz (DFT de um ciclo, janela centrada) de tensão e corrente; P = 1,5·Re(V⁺·I⁺*); o ângulo do rotor é o ângulo elétrico menos ωt, e a tensão é referida à da fonte. Gráficos: `docs/img/emt-rms-falta.png` e `emt-rms-falta-abre.png`; refazer com `node scripts/emt-vs-rms/run.mjs` e `python3 scripts/emt-vs-rms/analyze.py` (matplotlib).

## O que bateu
- **Antes da falta** (0,05–0,19 s): tensão 13,8 kV com diferença de 7 V; potência 2,997 MW (EMT) contra 2,9995 (RMS), a diferença é a perda no Rs, que a RMS não tem; ângulo da barra a 0,6° (0,5° de ruído da DFT); velocidade e ângulo do rotor parados nos dois. Teste: `tests/sep-emt-vs-rms.test.mjs`.
- **Durante a falta** (0,21–0,25 s): queda de tensão (12,0 kV), aceleração do rotor e primeira inclinação de δ e de Δω iguais; erro máximo de 0,26 kV na tensão, 2,0° em δ, 0,003 pu em Δω.
- **Primeira oscilação**: o primeiro mínimo de δ aparece em 0,37 s nos dois, com a mesma amplitude (−43,5°) e o mesmo pico de velocidade (−2,0 a −2,3 %).

## O que não bateu
- **Frequência da oscilação depois da falta**: período de 0,60 s na EMT e 0,52 s na RMS (1,67 Hz contra 1,92 Hz), nos dois casos. O erro máximo de δ chega a 43° na janela de 2 s, quase todo defasagem. O erro de P e de ângulo da barra, 25–30 % da escala, vem do mesmo atraso.
- Não consegui explicar a causa; o que já foi testado:
  - A inclinação estática de P em δ da EMT (varredura de torque, com `steadyStart`) é 3,3 pu/rad, o valor de E_q atrás de Xd, como esperado em regime; o valor dinâmico implícito na frequência observada da EMT é igual a esse (3,3), enquanto o da RMS é 4,1 a 4,5 (E′ atrás de X′d). Ou seja, a EMT oscila como se a máquina estivesse em Xd.
  - A reatância transitória da EMT está certa: a corrente de curto da máquina sozinha tem pico de 12,7 kA no 1º ciclo, compatível com E/X′d ≈ 6,5 kA simétricos com a componente contínua (e 3,4 kA em regime, E/Xd).
  - O fluxo congelado (Lf = 100 H, Maf = 0,5 H, mesma X′d, T′do = 50 s) deixa o período em 0,58 s, não em 0,52 s; portanto a queda de fluxo de campo, de T′do = 0,5 s, não explica a diferença sozinha.
- Na RMS o `Tdo` da máquina de campo externo só tem efeito com AVR; sem controlador E′ fica constante (`dE′/dt = (Efd − E′)/T′do` com Efd igual a E′ inicial, sem o termo (Xd − X′d)·Id). Pode ser parte do motivo, mas a EMT com fluxo congelado indica que não é tudo.

## Diferenças esperadas
Componente contínua e transitório de rede (nos primeiros ciclos da falta e logo depois de religar), perda no Rs, ausência de saliência na RMS (aqui Ld = Lq, sem efeito), amortecimento por enrolamento de campo que a RMS não representa, e a janela de um ciclo da DFT (picos de ±1 ciclo na eliminação da falta, vistos nos gráficos de tensão e potência da EMT, não são física).

Segundo caso previsto (inversor com fonte shunt e controle): ainda não feito.
