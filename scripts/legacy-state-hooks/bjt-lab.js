window.eevlLegacyState = {
  schema: {type:['npn','pnp'],mode:['both','be','cb'],v1:{range:[-1,.76]},
    v2:{range:[0,12]},beta:{range:[40,300]},T:{range:[-20,125]},paused:'boolean'},
  read: () => ({...S,paused}),
  write: s => {
    history.replaceState(null,'','#'+s.type);
    setType(s.type);S.v1=s.v1;S.v2=s.v2;S.beta=s.beta;S.T=s.T;
    $('preset').value='';syncSliders();setMode(s.mode);
    paused=s.paused;$('bPause').textContent=paused?'Continuar':'Pausar';$('bPause').setAttribute('aria-pressed',paused);
  },
};
