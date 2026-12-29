window.eevlLegacyState = {
  schema: {parameters:Object.fromEntries(defs.map(([k,,,min,max]) => [k,{range:[min,max]}])), mode:['sw','avg']},
  read: () => ({parameters:{...p},mode:$('mode').value}),
  write: s => {
    Object.assign(p,s.parameters);
    for (const [k] of defs) $(k+'s').value=$(k+'n').value=p[k];
    $('mode').value=s.mode;
    schedule();
  },
  reset:'#reset',
};
