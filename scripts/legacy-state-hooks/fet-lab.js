window.eevlLegacyState = {
  schema: {device:Object.keys(DEV),channel:['n','p'],vgs:{range:[-100,100]},vds:{range:[-100,100]}},
  valid: s => s.vgs>=DEV[s.device].vgs[0]&&s.vgs<=DEV[s.device].vgs[1]&&s.vds>=DEV[s.device].vds[0]&&s.vds<=DEV[s.device].vds[1],
  read: () => ({device:dk,channel:ch,...S}),
  write: s => {
    history.replaceState(null,'','#'+s.device+(s.channel==='p'?'-p':''));
    setDevice(s.device,s.channel);S.vgs=s.vgs;S.vds=s.vds;syncSliders();readouts();
  },
  reset:'#bReset',
};
