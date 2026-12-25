#!/usr/bin/env python3
"""IEEE 30 barras no OpenDSS (dss-python, BSD-3), a partir dos mesmos números em pu do exemplo, montado de forma independente do motor do FastSim.
Uso: node scripts/validacao-ieee30/ieee30-dados.mjs > /tmp/ieee30_dados.json && python3 scripts/validacao-ieee30/ieee30-opendss.py /tmp/ieee30_dados.json scripts/validacao-ieee30/dss_ieee30.json
Rede: ramos com tap = 0 e os de mesma tensão são Line (R, X em ohms da tensão da zona); os de tensões diferentes são Transformer de dois enrolamentos (%XHL = x·100 na base de 100 MVA, tap no enrolamento do lado "de",
convenção do MATPOWER: V_para = V_de / tap); a carga de linha (b) entra como capacitor metade em cada ponta; Bs da barra, como capacitor; cargas PQ constantes (Model=1, sem troca para impedância
abaixo de 0,95 pu); geradores PV (Generator Model=3, Vpu), GD como gerador PQ (Q = 0), barra 1 como Vsource. Estudo de falta: máquinas por X'd = 0,3 pu (a hipótese do exemplo), GD aberta, fonte ideal; correntes trifásicas em A. Sem limite de Q nos geradores: os limites do exemplo são conferidos depois, na comparação."""
import json, sys, math
import dss
from dss import DSS

d = json.load(open(sys.argv[1])); out = sys.argv[2]
S = d['sbaseMVA']; kv = {int(k): v for k, v in d['kv'].items()}
D = DSS; D.AllowForms = False
def rodar(gd):
    T = D.Text; T.Command = 'Clear'
    T.Command = 'New Circuit.ieee30 basekv=132 pu=1.06 phases=3 bus1=b1 angle=0 MVAsc3=1e9 MVAsc1=1e9'   # barra 1: fonte ideal (a fonte do circuito é a única Vsource)
    T.Command = 'Set DefaultBaseFrequency=60'
    for b, kvb in kv.items():
        pass
    cnt = 0
    for f, t, r, x, bsh, tap in d['branch']:
        kf, kt = kv[f], kv[t]
        if kf == kt:   # linha: pu na base da zona
            Zb = kf * kf / S
            T.Command = f'New Line.L{f}_{t} bus1=b{f} bus2=b{t} phases=3 R1={r*Zb} X1={x*Zb} R0={r*Zb} X0={x*Zb} C1=0 C0=0 length=1 units=none'
        else:   # transformador: x em pu na base de S; sem perdas no núcleo
            T.Command = f'New Transformer.T{f}_{t} phases=3 windings=2 buses=[b{f} b{t}] conns=[wye wye] kVs=[{kf} {kt}] kVAs=[{S*1000} {S*1000}] %Rs=[{r*100/2} {r*100/2}] xhl={x*100} wdg=1 tap={tap if tap else 1} %noloadloss=0 %imag=0'
        if bsh:
            for b in (f, t):
                T.Command = f'New Capacitor.CL{f}_{t}_{b} bus1=b{b} phases=3 kV={kv[b]} kvar={bsh/2*S*1000*(1)} conn=wye'
    for row in d['bus']:
        b, _, pd, qd, gs, bs = row[:6]
        if pd or qd:
            T.Command = f'New Load.LD{b} bus1=b{b} phases=3 kV={kv[b]} kW={pd*1000} kvar={qd*1000} model=1 Vminpu=0.5 Vmaxpu=2.0 status=fixed'
        if bs:
            T.Command = f'New Capacitor.SH{b} bus1=b{b} phases=3 kV={kv[b]} kvar={bs*1000} conn=wye'
    for b, p, qg, qmax, qmin, vg in d['gen'][1:]:
        T.Command = f'New Generator.G{b} bus1=b{b} phases=3 kV={kv[b]} kW={p*1000} Model=3 Vpu={vg} maxkvar=1e6 minkvar=-1e6 kVA=1e6 status=fixed'
    for b, p in (d['gd'].items() if gd else []):
        T.Command = f'New Generator.DG{b} bus1=b{b} phases=3 kV={kv[int(b)]} kW={p*1000} kvar=0 Model=1 kVA=1e6 status=fixed'
    T.Command = 'Set VoltageBases=[132 33 11]'
    T.Command = 'CalcVoltageBases'
    T.Command = 'Set Mode=Snapshot'
    T.Command = 'Set MaxControlIter=100'
    T.Command = 'Set Maxiterations=200'
    T.Command = 'Solve'
    C = D.ActiveCircuit
    assert C.Solution.Converged, 'o OpenDSS não convergiu'
    names = [n.lower() for n in C.AllBusNames]; mag = C.AllBusVmagPu
    res = {}
    for b in kv:
        C.SetActiveBus(f'b{b}')
        v = C.ActiveBus.Voltages   # re, im por nó (1, 2, 3)
        va = complex(v[0], v[1]); vb = complex(v[2], v[3]); vc = complex(v[4], v[5])
        base = kv[b] * 1000 / math.sqrt(3)
        res[str(b)] = {'pu': abs(va) / base, 'angle': math.degrees(math.atan2(va.imag, va.real)),
                       'pu_b': abs(vb) / base, 'pu_c': abs(vc) / base}
    gens = {}
    for g in C.Generators.AllNames:
        C.Generators.Name = g; gens[g] = {'kW': C.Generators.kW, 'kvar': C.Generators.kvar}
    C.Vsources.First if hasattr(C, 'Vsources') else None
    C.SetActiveElement('Vsource.source'); pw = C.ActiveCktElement.TotalPowers   # kW, kvar por fase
    slack = {'kW': -sum(pw[0::2]), 'kvar': -sum(pw[1::2])}
    loss = C.Losses   # W, var
    
    iters = C.Solution.Iterations
    isc3 = None
    if gd:   # estudo de falta (Mode=FaultStudy) depois do fluxo: máquinas pela reatância transitória X'd = 0,3 pu na própria base, GD como circuito aberto (Xdp enorme), fonte da barra 1 ideal
        MVA = {2: 60, 5: 50, 8: 50, 11: 30, 13: 30}   # potências nominais das máquinas do exemplo (MVA)
        for b, m in MVA.items():
            T.Command = f'Generator.G{b}.kVA={m*1000} Xdp=0.3 Xdpp=0.3 Xd=0.3'
        for b in d['gd']:
            T.Command = f'Generator.DG{b}.Xdp=1e5 Xdpp=1e5 Xd=1e5'
        T.Command = 'Set Mode=FaultStudy'; T.Command = 'Solve'
        import tempfile, os, csv
        fd, path = tempfile.mkstemp(suffix='.csv'); os.close(fd)
        T.Command = f'Export FaultStudy {path}'
        rows = [r for r in csv.reader(open(path)) if r and r[0].strip().upper().startswith('B')]
        isc3 = {r[0].strip()[1:]: float(r[1]) for r in rows if r[0].strip()[1:].isdigit()}
        os.remove(path)
    return {'isc3': isc3, 'converged': True, 'iterations': iters, 'bus': res, 'generators': gens, 'slack': slack, 'losses_kW': loss[0] / 1000, 'losses_kvar': loss[1] / 1000}

resultado = {'dss': dss.__version__, 'com_gd': rodar(True), 'sem_gd': rodar(False)}
json.dump(resultado, open(out, 'w'), indent=1)
for k in ('com_gd', 'sem_gd'):
    r = resultado[k]; print(k, 'ok', r['iterations'], 'it; perdas', round(r['losses_kW'], 1), 'kW; fonte', {a: round(b, 1) for a, b in r['slack'].items()})
