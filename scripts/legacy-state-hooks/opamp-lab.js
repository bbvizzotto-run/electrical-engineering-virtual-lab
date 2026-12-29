window.eevlLegacyState = {
  schema: {parameters:Object.fromEntries(Object.entries(defs).map(([k,[, ,min]])=>[k,{range:[min,1e9]}])),
    topology:configs.map((_,i)=>String(i)), wave:['seno','quad','tri']},
  valid: s => s.parameters.neg<s.parameters.pos,
  read: () => ({parameters:{...values},topology:$('top').value,wave}),
  write: s => {values={...s.parameters};$('top').value=s.topology;wave=s.wave;build();},
  reset:'#reset',
};
