import {readFile} from 'node:fs/promises';

// Only an append to the original script (within its lexical scope) is allowed.
export async function integrateLegacyState(id, text) {
  const hook = await readFile(new URL('../../scripts/legacy-state-hooks/'+id+'.js', import.meta.url),'utf8');
  let anchor;
  if (['fet-lab','bjt-lab','fet-amp','bjt-amp'].includes(id)) anchor='\n})();';
  else if (id==='buck-pid') anchor='\n}\n</script>';
  else anchor='</script>';
  const at=text.lastIndexOf(anchor);
  if (at<0) throw new Error('Missing insertion anchor: '+id);
  return text.slice(0,at)+'\n/* EEVL portable state adapter */\n'+hook+text.slice(at);
}
