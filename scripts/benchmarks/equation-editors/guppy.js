// The page of guppy.mjs. The library comes from its npm package, under /lib/.
const violations = [], refused = event => violations.push(`${event.effectiveDirective} ${event.blockedURI}`);
document.addEventListener('securitypolicyviolation', refused);
const load = name => new Promise((done, fail) => {
  const script = document.createElement('script');
  script.src = `/lib/${name}`; script.onload = done; script.onerror = fail; document.head.append(script);
});
start();
function start() {
  const style = document.createElement('link');
  style.rel = 'stylesheet'; style.href = '/lib/guppy-default.min.css'; document.head.append(style);
  load('guppy.min.js').then(() => {
    globalThis.Guppy.init({ path: '/lib', symbols: '/lib/sym/symbols.json', callback: () => { globalThis.study = { field, violations }; } });
    const field = new globalThis.Guppy('field');
  });
}
