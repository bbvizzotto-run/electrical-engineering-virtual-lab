import json,numpy as np,matplotlib;matplotlib.use('Agg');import matplotlib.pyplot as plt
d=json.load(open('emt-rms.json'));W=2*np.pi*60;DT=5e-5;N=int(round(1/60/DT))
arr=lambda x:np.array([x[str(i)] for i in range(len(x))]) if isinstance(x,dict) else np.array(x)
def ph(x):
    t=np.arange(len(x))*DT;return np.convolve(x*np.exp(-1j*W*t),np.ones(N)/N*2,'valid')
def pos(a,b,c):
    A,B,C=ph(a),ph(b),ph(c);r=np.exp(2j*np.pi/3);return (A+r*B+r*r*C)/3
res={}
for name,title in [('falta','Falta trifásica de 60 ms no terminal da máquina (duas linhas em paralelo)'),('falta_abre','Mesma falta, com a linha B aberta ao eliminar a falta')]:
    e=d[name]['emt'];r=d[name]['rms'];S={k:arr(v) for k,v in e['signals'].items()}
    Vs=pos(S['vsa'],S['vsb'],S['vsc']);V=pos(S['va'],S['vb'],S['vc']);I=pos(S['ia'],S['ib'],S['ic']);t=np.arange(len(V))*DT+(N-1)/2*DT
    Vm=np.abs(V)*np.sqrt(3/2);Va=np.angle(V*np.conj(Vs[0]/abs(Vs[0])),deg=True);Sc=1.5*V*np.conj(I);P=Sc.real/1e6;Q=Sc.imag/1e6
    th=np.unwrap(S['M.theta']);w=S['M.w'];tt=np.arange(len(th))*DT
    de=np.degrees(th-W*tt);de-=de[0];dw=w/w[0]-1
    rt=np.array(r['time']);sg={k:np.array(v) for k,v in r['signals'].items()}
    rd=np.degrees(sg['M.delta']);rd-=rd[0]
    series=[('Tensão de linha no terminal (kV)',t,Vm/1e3,rt,sg['M.Vt']/1e3),('Ângulo da tensão no terminal (°)',t,Va,rt,sg['LA.a2.angle']),
      ('Potência ativa da máquina (MW)',t,P,rt,sg['M.Pe']/1e6),('Velocidade do rotor (pu − 1)',tt,dw,rt,sg['M.speed']),('Ângulo do rotor, variação (°)',tt,de,rt,rd)]
    fig,ax=plt.subplots(len(series),1,figsize=(9,13),sharex=True)
    m=(rt>=0.05)&(rt<=TS) if (TS:=1.9) else None
    print(name)
    for a,(lab,t1,y1,t2,y2) in zip(ax,series):
        a.plot(t1,y1,lw=1.3,label='EMT trifásica (seq. positiva, DFT 60 Hz)');a.plot(t2,y2,'--',lw=1.3,label='RMS fasorial');a.set_ylabel(lab,fontsize=8);a.grid(alpha=.3)
        ev=np.interp(rt,t1,y1);err=(ev-y2)[m];print(f'  {lab:36s} máx|erro| {np.max(np.abs(err)):.4g}  eficaz {np.sqrt(np.mean(err**2)):.4g}  escala {np.max(np.abs(y2[m])-0):.4g}')
    ax[0].legend(fontsize=8);ax[0].set_title(title,fontsize=10);ax[-1].set_xlabel('t (s)');fig.tight_layout();fig.savefig(f'emt_rms_{name}.png',dpi=110)
