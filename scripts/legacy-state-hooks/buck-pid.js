window.eevlLegacyState = {
  schema: {parameters:Object.fromEntries(Object.keys(DEF).map(k=>[k,{range:
    k==='fsw'?[1e3,200e3]:['dmax','dol'].includes(k)?[0,1]:['L','C','R','N'].includes(k)?[1e-12,1e9]:[0,1e9]}])),
    mult:{R:[1,.5],vref:[1,1.25],vin:[1,.75]},open:'boolean',running:'boolean',window:[.0005,.002,.01,.02,.05]},
  read: () => ({parameters:Object.fromEntries(Object.keys(DEF).map(k=>[k,p[k]])), mult:{...mult},open,running,window:win}),
  write: s => {
    p={...s.parameters};Object.assign(mult,s.mult);open=s.open;running=s.running;win=s.window;
    $('cOpen').checked=open;$('bRun').textContent=running?'Pausar':'Continuar';$('sWin').value=String(win*1000);
    for (const [id,key] of [['dR','R'],['dVr','vref'],['dVi','vin']]) $(id).classList.toggle('on',mult[key]!==1);
    fill();resetSim();resetBuf();resetPlotScale();
  },
  reset:'#bReset',
};
