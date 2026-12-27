import test from 'node:test';
import assert from 'node:assert/strict';
import { fft, ifft, lfilter, filtfilt, butter, lfilterZi, fftInPlace, ifftInPlace, lfilterPlanar } from '../assets/js/core/signal.js';

// Os vetores planos de signal.js repetem as contas da versão com um objeto {re, im} por amostra, mantida aqui como referência: resultado idêntico, também em zeros com sinal, transbordamento e mensagens de erro.
const isComplex=z=>z!==null&&typeof z==='object'&&typeof z.re==='number'&&typeof z.im==='number';
const c=z=>typeof z==='number'?{re:z,im:0}:{re:z.re,im:z.im};
const add=(a,b)=>({re:a.re+b.re,im:a.im+b.im});
const sub=(a,b)=>({re:a.re-b.re,im:a.im-b.im});
const mul=(a,b)=>({re:a.re*b.re-a.im*b.im,im:a.re*b.im+a.im*b.re});
const div=(a,b)=>{if(Math.abs(b.re)>=Math.abs(b.im)){if(b.re===0)throw new RangeError('Divisão por zero em lfilter.');const r=b.im/b.re,d=b.re+b.im*r;return {re:(a.re+a.im*r)/d,im:(a.im-a.re*r)/d};}const r=b.re/b.im,d=b.im+b.re*r;return {re:(a.re*r+a.im)/d,im:(a.im*r-a.re)/d};};
function vector(v,name){if(!Array.isArray(v))throw new TypeError(`${name} deve ser vetor.`);for(let i=0;i<v.length;i++){const z=v[i];if(!(typeof z==='number'&&Number.isFinite(z))&&!(isComplex(z)&&Number.isFinite(z.re)&&Number.isFinite(z.im)))throw new TypeError(`${name}[${i}] deve ser finito.`);}return v.map(c);}
const output=(z,complex)=>complex?z:z.re;

function refFft(input) {
  const src=vector(input,'input'),n=src.length,out=Array.from({length:n},()=>({re:0,im:0}));
  if(n===0)return out;
  if((n&(n-1))===0){
    let j=0;for(let i=1;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[src[i],src[j]]=[src[j],src[i]];}
    for(let len=2;len<=n;len*=2){const angle=-2*Math.PI/len,wlen={re:Math.cos(angle),im:Math.sin(angle)};
      for(let start=0;start<n;start+=len){let w={re:1,im:0};for(let k=0;k<len/2;k++){const u=src[start+k],v=mul(src[start+k+len/2],w);src[start+k]=add(u,v);src[start+k+len/2]=sub(u,v);w=mul(w,wlen);}}
    }
    return src;
  }
  // Bluestein expresses the DFT as a convolution padded to a power of two.
  let m=1;while(m<2*n-1)m*=2;
  const a=Array.from({length:m},()=>({re:0,im:0})),b=Array.from({length:m},()=>({re:0,im:0}));
  for(let k=0;k<n;k++){
    const angle=Math.PI*((k*k)%(2*n))/n,chirp={re:Math.cos(angle),im:Math.sin(angle)};
    a[k]=mul(src[k],{re:chirp.re,im:-chirp.im});b[k]=chirp;if(k)b[m-k]=chirp;
  }
  const fa=refFft(a),fb=refFft(b),conv=refIfft(fa.map((z,k)=>mul(z,fb[k])));
  for(let k=0;k<n;k++){
    const angle=Math.PI*((k*k)%(2*n))/n;
    out[k]=mul(conv[k],{re:Math.cos(angle),im:-Math.sin(angle)});
  }
  return out;
}

function refIfft(input) {
  const src=vector(input,'input'),n=src.length;
  if(!n)return [];
  // Conjugation turns the inverse into a forward transform.
  const conj=src.map(z=>({re:z.re,im:-z.im}));
  const out=refFft(conj).map(z=>{const q=c(z);return {re:q.re/n,im:-q.im/n};});
  return out;
}

function refLfilter(b,a,x,zi) {
  const B=vector(b,'b'),A=vector(a,'a'),X=vector(x,'x');
  if(!B.length||!A.length)throw new RangeError('b e a devem ter ao menos um coeficiente.');
  if(A[0].re===0&&A[0].im===0)throw new RangeError('a[0] não pode ser zero.');
  const order=Math.max(A.length,B.length)-1,an=A.map(v=>div(v,A[0])),bn=B.map(v=>div(v,A[0]));
  while(an.length<=order)an.push({re:0,im:0});while(bn.length<=order)bn.push({re:0,im:0});
  let state=zi===undefined?Array.from({length:order},()=>({re:0,im:0})):vector(zi,'zi');
  if(state.length!==order)throw new RangeError(`zi deve ter ${order} elementos.`);
  const complex=[...b,...a,...x,...(zi||[])].some(isComplex),y=[];
  for(const sample of X){
    const value=order?add(mul(bn[0],sample),state[0]):mul(bn[0],sample);y.push(value);
    for(let i=0;i<order-1;i++)state[i]=add(state[i+1],sub(mul(bn[i+1],sample),mul(an[i+1],value)));
    if(order)state[order-1]=sub(mul(bn[order],sample),mul(an[order],value));
  }
  return {y:y.map(z=>output(z,complex)),zf:state.map(z=>output(z,complex))};
}

function refFiltfilt(b,a,x,opts={}){
  if(!Array.isArray(x))throw new TypeError('x deve ser vetor.');
  const X=vector(x,'x');
  if(X.some(z=>z.im!==0))throw new TypeError('x deve ser real.');
  const xr=X.map(z=>z.re),N=xr.length;
  const order=Math.max(vector(a,'a').length,vector(b,'b').length)-1;
  const padlen=opts.padlen===undefined?3*order:opts.padlen;
  if(!Number.isInteger(padlen)||padlen<0)throw new RangeError('padlen deve ser inteiro ≥ 0.');
  if(N<=padlen)throw new RangeError(`x deve ter mais de ${padlen} amostras (3 vezes a ordem do filtro); recebido ${N}.`);
  const zi=lfilterZi(b,a);
  let ext=xr;
  if(padlen>0){
    const head=[],tail=[];
    for(let i=padlen;i>=1;i--)head.push(2*xr[0]-xr[i]);
    for(let i=N-2;i>=N-1-padlen;i--)tail.push(2*xr[N-1]-xr[i]);
    ext=[...head,...xr,...tail];
  }
  const fwd=refLfilter(b,a,ext,zi.map(v=>v*ext[0])).y;
  const rev=fwd.slice().reverse();
  const back=refLfilter(b,a,rev,zi.map(v=>v*rev[0])).y.reverse();
  return back.slice(padlen,padlen+N);
}

let seed = 9; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };
const run = (f) => { try { return { ok: f() }; } catch (e) { return { error: `${e.constructor.name}: ${e.message}` }; } };
// comuns, com zeros dos dois sinais, enormes (transbordam) e inteiros pequenos
const value = (kind) => { const q = Math.floor((rnd() + 0.5) * 10); return kind === 0 ? (q < 2 ? 0 : q < 4 ? -0 : rnd()) : kind === 1 ? rnd() * 1e308 : kind === 2 ? Math.round(rnd() * 4) : rnd(); };
const vec = (n, kind, complex) => Array.from({ length: n }, () => (complex && rnd() > -0.2 ? { re: value(kind), im: value(kind) } : value(kind)));

test('fft e ifft: idênticas à referência (radix-2, Bluestein, reais, complexas, zeros e transbordamento)', () => {
  let errors = 0;
  for (let k = 0; k < 1600; k++) {
    const x = vec(k % 67, k % 4, k % 3 === 0);
    const want = run(() => refFft(x)); if (want.error) errors++;
    assert.deepStrictEqual(run(() => fft(x)), want, `fft ${k}`);
    assert.deepStrictEqual(run(() => ifft(x)), run(() => refIfft(x)), `ifft ${k}`);
  }
  assert.ok(errors > 0, 'o transbordamento no Bluestein precisa aparecer');
  for (const n of [1000, 1021, 2048]) { const x = vec(n, 3, false); assert.deepStrictEqual(fft(x), refFft(x)); }
});

test('lfilter: idêntica à referência, com zi, coeficientes complexos e filtros instáveis', () => {
  for (let k = 0; k < 3000; k++) {
    const b = vec(1 + k % 6, k % 2 * 3, k % 5 === 0), a = vec(1 + (k >> 2) % 7, (k >> 3) % 4, k % 7 === 0), x = vec(k % 90, (k >> 1) % 4, k % 11 === 0);
    const zi = k % 4 === 0 ? vec(Math.max(a.length, b.length) - 1 + (k % 64 === 0 ? 1 : 0), k % 3, k % 13 === 0) : undefined;
    assert.deepStrictEqual(run(() => lfilter(b, a, x, zi)), run(() => refLfilter(b, a, x, zi)), `caso ${k}`);
  }
});

test('filtfilt: idêntica à referência, com padlen, transbordamento e recusas', () => {
  let errors = 0;
  for (let k = 0; k < 1200; k++) {
    const { b, a } = k % 3 ? butter(1 + k % 5, 0.05 + (k % 90) / 100) : { b: vec(1 + k % 5, 3, false), a: vec(1 + k % 4, 3, false) };
    const x = vec(k % 80, k % 4, false), opts = k % 6 === 0 ? { padlen: k % 12 ? k % 9 : 0 } : undefined;
    if (k % 50 === 7) x[2] = k % 100 === 7 ? NaN : { re: 1, im: 1 };
    const want = run(() => refFiltfilt(b, a, x, opts)); if (want.error) errors++;
    assert.deepStrictEqual(run(() => filtfilt(b, a, x, opts)), want, `caso ${k}`);
  }
  assert.ok(errors > 0 && errors < 900);
});

// Diferença deliberada: antes, um coeficiente {re, im:0} dava TypeError de zi (ordem > 0) ou uma saída de objetos (ordem 0). O contrato é de filtro real.
test('filtfilt: {re, im:0} conta como real e a saída é de números', () => {
  const x = [1, 2, 3, 4, 5, 4, 3], want = filtfilt([0.5, 0.5], [1], x);
  assert.deepStrictEqual(filtfilt([{ re: 0.5, im: 0 }, 0.5], [1], x), want);
  assert.deepStrictEqual(filtfilt([0.5, 0.5], [{ re: 1, im: 0 }], x), want);
  assert.deepStrictEqual(filtfilt([{ re: 2, im: 0 }], [1], [1, 2]), [4, 8]);
  assert.throws(() => filtfilt([{ re: 0.5, im: 1 }, 0.5], [1], x), TypeError);
  assert.throws(() => filtfilt([0.5, 0.5], [1], [{ re: 1, im: 1 }, ...x]), TypeError);
});

test('entradas inválidas: mesmos erros', () => {
  for (const x of [null, 'a', [NaN], [1, Infinity], [{ re: 1 }], [1, , 2], ['1'], new Float64Array(2)]) {
    assert.deepStrictEqual(run(() => fft(x)), run(() => refFft(x)));
    assert.deepStrictEqual(run(() => ifft(x)), run(() => refIfft(x)));
  }
  for (const args of [[[], [1], [1]], [[1], [], [1]], [[1], [0, 1], [1]], [[1], [1], [1], [2]], [[1], [1, 2], [1], null], [[1], [1], [NaN]], [[1], [0, 1], [1], [NaN]], [[], [1], [1], [NaN]], [[1], [1, 2], [1], [NaN]]]) assert.deepStrictEqual(run(() => lfilter(...args)), run(() => refLfilter(...args)));
});

test('funções sobre Float64Array: mesmo resultado, sem alterar as entradas do filtro, e recusas', () => {
  const x = vec(100, 3, true), planar = (v) => ({ re: Float64Array.from(v, (z) => z.re ?? z), im: Float64Array.from(v, (z) => z.im ?? 0) });
  const box = (v) => Array.from(v.re, (re, i) => ({ re, im: v.im[i] }));
  let v = planar(x); fftInPlace(v.re, v.im); assert.deepStrictEqual(box(v), fft(x));
  v = planar(x); ifftInPlace(v.re, v.im); assert.deepStrictEqual(box(v), ifft(x));
  const b = [0.2, 0.3], a = [2, -0.5, 0.1], zi = [1, -1], P = [b, a, x, zi].map(planar), before = structuredClone(P);
  const got = lfilterPlanar(...P), want = lfilter(b, a, x, zi);
  assert.deepStrictEqual([box(got.y), box(got.zf)], [want.y, want.zf]);
  assert.deepStrictEqual(P, before);
  // vistas do mesmo buffer: separadas valem, em qualquer ordem; sobrepostas são recusadas
  for (const n of [8, 7]) for (const [r, i] of [[0, n], [n, 0]]) {
    const data = vec(n, 3, true), buf = new Float64Array(2 * n), re = buf.subarray(r, r + n), im = buf.subarray(i, i + n), p = planar(data);
    re.set(p.re); im.set(p.im); fftInPlace(re, im); assert.deepStrictEqual(box({ re, im }), fft(data));
    ifftInPlace(re, im); assert.deepStrictEqual(box({ re, im }), ifft(fft(data)));
  }
  const shared = new Float64Array(12);
  for (const f of [fftInPlace, ifftInPlace]) for (const [re, im] of [[shared, shared], [shared.subarray(0, 8), shared.subarray(4, 12)], [shared.subarray(4, 12), shared.subarray(0, 8)], [shared.subarray(0, 4), shared.subarray(3, 7)]]) assert.throws(() => f(re, im), /sobrepor/);
  assert.doesNotThrow(() => fftInPlace(shared.subarray(0, 0), shared.subarray(0, 0)));
  assert.throws(() => fftInPlace([1], [0]), TypeError);
  assert.throws(() => fftInPlace(new Float64Array(2), new Float64Array(1)), TypeError);
  assert.throws(() => ifftInPlace(Float64Array.of(NaN), new Float64Array(1)), TypeError);
  assert.throws(() => lfilterPlanar(planar([]), planar([1]), planar([1])), RangeError);
});
