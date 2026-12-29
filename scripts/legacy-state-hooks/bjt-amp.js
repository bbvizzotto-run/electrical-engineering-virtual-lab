{
  // Text entry accepts values beyond the displayed slider range. Keep that
  // capability (including presets), but reject nonfinite and extreme numbers.
  const fields=FIELDS.filter(f=>f.type!=='preset');
  window.eevlLegacyState = {
    schema: {parameters:{topo:Object.keys(TOPO),...Object.fromEntries(fields.map(f=>[f.k,
      f.type==='chk'?'boolean':f.type==='sel'?f.opts.map(o=>o[0]):{range:[f.k==='T'?-273.14:f.sg==='sgn'?-1e12:f.zero?0:1e-15,1e12]}
    ]))},view:['full','dc','ac'],explain:'boolean',playing:'boolean'},
    read: () => ({parameters:{topo:P.topo,...Object.fromEntries(fields.map(f=>[f.k,P[f.k]]))},
      view:['full','dc','ac'].includes(view)?view:'full',explain:document.documentElement.classList.contains('explain'),playing}),
    write: s => {
      Object.assign(P,s.parameters);
      history.replaceState(null,'','#'+P.topo);
      view=s.view;
      document.querySelectorAll('[data-v]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.v===view));
      document.documentElement.classList.toggle('explain',s.explain);
      document.querySelectorAll('[data-m]').forEach(b=>b.setAttribute('aria-pressed',(b.dataset.m==='ded')===s.explain));
      setPlay(s.playing);if(UI.preset)UI.preset.s.value='';sync();update();
    },
  };
}
