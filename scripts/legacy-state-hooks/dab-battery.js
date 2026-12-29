window.eevlLegacyState = {
  schema: {parameters:Object.fromEntries(defs.map(([k,,,min,max])=>[k,{range:[min,max]}])),
    center:{range:[-1000,1000]},width:{range:[1,50]},view:['avg','raw']},
  read: () => ({
    parameters:Object.fromEntries(defs.map(([k])=>[k,$(k).value.trim()===''?null:Number($(k).value)])),
    center:Number($('center').value), width:Math.max(1,Math.min(50,Number($('width').value)||6)),
    view:$('view').value,
  }),
  write: s => {
    for (const [k] of defs) $(k).value=s.parameters[k];
    $('center').value=s.center; $('width').value=s.width; $('view').value=s.view;
    run();
  },
  reset:'#reset',
};
