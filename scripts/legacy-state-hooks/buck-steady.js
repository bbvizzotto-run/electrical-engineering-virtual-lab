window.eevlLegacyState = {
  schema: {parameters: Object.fromEntries(defs.map(([k,,,min,max]) => [k,{range:[min,max]}])), transient:'boolean'},
  read: () => ({parameters:{...p}, transient:trans}),
  write: s => {
    Object.assign(p,s.parameters);
    for (const [k] of defs) $(k+'s').value=$(k+'n').value=p[k];
    trans=s.transient;
    $('mode').textContent=trans?'Ver regime permanente':'Ver transitório';
    schedule();
  },
  reset:'#reset',
};
