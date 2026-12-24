import json, cmath, math
from dss import DSS
DSS.Text.Command = 'Clear'
DSS.Text.Command = 'Compile "IEEE13Nodeckt.dss"'
DSS.Text.Command = 'Transformer.Reg1.Taps=[1.0 1.0625]'
DSS.Text.Command = 'Transformer.Reg2.Taps=[1.0 1.0500]'
DSS.Text.Command = 'Transformer.Reg3.Taps=[1.0 1.06875]'
DSS.Text.Command = 'Set Controlmode=OFF'
DSS.Text.Command = 'BatchEdit Load..* Vminpu=0.5 Vmaxpu=2'
DSS.Text.Command = 'Solve'
c = DSS.ActiveCircuit
print('converged', c.Solution.Converged, 'iter', c.Solution.Iterations)
out = {}
names = c.AllNodeNames; v = c.AllBusVolts
for k, n in enumerate(names):
    out[n] = [v[2*k], v[2*k+1]]
json.dump(out, open('./dss_volts_si.json','w'), indent=0)
line={}
for n in c.Lines.AllNames:
    c.SetActiveElement('Line.'+n); e=c.ActiveCktElement; line[n]=list(e.Powers)
json.dump(line, open('./dss_line_powers.json','w'))
pu = c.AllBusVmagPu
print(min(pu), max(pu))
for n,p in zip(names, pu): print(n, round(p,4))
print('losses', c.Losses, 'tot power', c.TotalPower)
