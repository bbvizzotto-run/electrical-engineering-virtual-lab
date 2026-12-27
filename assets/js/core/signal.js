/** Small signal-processing kernels: DFT/FFT, difference-equation filtering (lfilter, filtfilt) and Butterworth design (butter). */
import { msolve } from './matrix.js';

const isComplex=z=>z!==null&&typeof z==='object'&&typeof z.re==='number'&&typeof z.im==='number';
const c=z=>typeof z==='number'?{re:z,im:0}:{re:z.re,im:z.im};
const add=(a,b)=>({re:a.re+b.re,im:a.im+b.im});
const sub=(a,b)=>({re:a.re-b.re,im:a.im-b.im});
const mul=(a,b)=>({re:a.re*b.re-a.im*b.im,im:a.re*b.im+a.im*b.re});
const div=(a,b)=>{if(Math.abs(b.re)>=Math.abs(b.im)){if(b.re===0)throw new RangeError('Divisão por zero em lfilter.');const r=b.im/b.re,d=b.re+b.im*r;return {re:(a.re+a.im*r)/d,im:(a.im-a.re*r)/d};}const r=b.re/b.im,d=b.im+b.re*r;return {re:(a.re*r+a.im)/d,im:(a.im*r-a.re)/d};};
function vector(v,name){if(!Array.isArray(v))throw new TypeError(`${name} deve ser vetor.`);for(let i=0;i<v.length;i++){const z=v[i];if(!(typeof z==='number'&&Number.isFinite(z))&&!(isComplex(z)&&Number.isFinite(z.re)&&Number.isFinite(z.im)))throw new TypeError(`${name}[${i}] deve ser finito.`);}return v.map(c);}
const output=(z,complex)=>complex?z:z.re;

/* Vetores planos: partes real e imaginária em dois Float64Array. As contas são as mesmas da aritmética complexa acima, sem um objeto por amostra. */
function planar(v,name){
  if(!Array.isArray(v))throw new TypeError(`${name} deve ser vetor.`);
  const n=v.length,re=new Float64Array(n),im=new Float64Array(n);let complex=false;
  for(let i=0;i<n;i++){
    const z=v[i];
    if(typeof z==='number'&&Number.isFinite(z))re[i]=z;
    else if(isComplex(z)&&Number.isFinite(z.re)&&Number.isFinite(z.im)){re[i]=z.re;im[i]=z.im;complex=true;}
    else throw new TypeError(`${name}[${i}] deve ser finito.`);
  }
  return {re,im,complex};
}
function checkPlanar(re,im,name){
  if(!(re instanceof Float64Array)||!(im instanceof Float64Array)||re.length!==im.length)throw new TypeError(`${name} deve ter partes re e im em Float64Array de mesmo tamanho.`);
  for(let i=0;i<re.length;i++)if(!Number.isFinite(re[i])||!Number.isFinite(im[i]))throw new TypeError(`${name}[${i}] deve ser finito.`);
}
/** As transformadas escrevem nas duas partes: elas não podem ocupar a mesma memória. */
function checkDisjoint(re,im){
  if(re.length&&re.buffer===im.buffer&&re.byteOffset<im.byteOffset+im.byteLength&&im.byteOffset<re.byteOffset+re.byteLength)throw new TypeError('re e im não podem se sobrepor na memória.');
}
const boxed=(re,im)=>Array.from(re,(v,i)=>({re:v,im:im[i]}));

/** Radix-2, no próprio vetor; o tamanho é potência de 2. */
function radix2(re,im){
  const n=re.length,wr=new Float64Array(n>>1),wi=new Float64Array(n>>1);
  let j=0;for(let i=1;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let len=2;len<=n;len*=2){
    const half=len>>1,angle=-2*Math.PI/len,cr=Math.cos(angle),ci=Math.sin(angle);
    // Os fatores vêm da recorrência w ← w·wlen e valem para todos os blocos deste estágio.
    let w=1,v=0;for(let k=0;k<half;k++){wr[k]=w;wi[k]=v;const t=w*cr-v*ci;v=w*ci+v*cr;w=t;}
    for(let start=0;start<n;start+=len)for(let k=0;k<half;k++){
      const p=start+k,q=p+half,xr=re[q],xi=im[q],vr=xr*wr[k]-xi*wi[k],vi=xr*wi[k]+xi*wr[k],ur=re[p],ui=im[p];
      re[p]=ur+vr;im[p]=ui+vi;re[q]=ur-vr;im[q]=ui-vi;
    }
  }
}

/** `fft` de entradas já validadas; sobrescreve `re` e `im` com o resultado. */
function transform(re,im){
  const n=re.length;
  if(n===0)return;
  if((n&(n-1))===0){radix2(re,im);return;}
  // Bluestein expresses the DFT as a convolution padded to a power of two.
  let m=1;while(m<2*n-1)m*=2;
  const ar=new Float64Array(m),ai=new Float64Array(m),br=new Float64Array(m),bi=new Float64Array(m),cr=new Float64Array(n),ci=new Float64Array(n);
  for(let k=0;k<n;k++){
    const angle=Math.PI*((k*k)%(2*n))/n,x=Math.cos(angle),y=Math.sin(angle);
    cr[k]=x;ci[k]=-y;
    ar[k]=re[k]*x-im[k]*-y;ai[k]=re[k]*-y+im[k]*x;
    br[k]=x;bi[k]=y;if(k){br[m-k]=x;bi[m-k]=y;}
  }
  checkPlanar(ar,ai,'input');
  radix2(ar,ai);radix2(br,bi);
  for(let k=0;k<m;k++){const x=ar[k]*br[k]-ai[k]*bi[k],y=ar[k]*bi[k]+ai[k]*br[k];ar[k]=x;ai[k]=y;}
  checkPlanar(ar,ai,'input');
  inverse(ar,ai);
  for(let k=0;k<n;k++){re[k]=ar[k]*cr[k]-ai[k]*ci[k];im[k]=ar[k]*ci[k]+ai[k]*cr[k];}
}
/** `ifft` de entradas já validadas, no próprio vetor. Conjugation turns the inverse into a forward transform. */
function inverse(re,im){
  const n=re.length;
  for(let k=0;k<n;k++)im[k]=-im[k];
  transform(re,im);
  for(let k=0;k<n;k++){re[k]=re[k]/n;im[k]=-im[k]/n;}
}

/**
 * `fft` e `ifft` sobre partes re e im em Float64Array, no próprio vetor (o conteúdo é perdido se houver erro). Mesmo resultado de `fft`/`ifft`.
 * As partes podem ser vistas do mesmo ArrayBuffer, desde que não se sobreponham.
 * @param {Float64Array} re @param {Float64Array} im
 */
export function fftInPlace(re,im){checkPlanar(re,im,'input');checkDisjoint(re,im);transform(re,im);}
export function ifftInPlace(re,im){checkPlanar(re,im,'input');checkDisjoint(re,im);inverse(re,im);}

/** Discrete Fourier transform; radix-2 FFT and Bluestein for other lengths. */
export function fft(input){const {re,im}=planar(input,'input');transform(re,im);return boxed(re,im);}

/** Inverse DFT/FFT, normalized by 1/N like NumPy and MATLAB. */
export function ifft(input){const {re,im}=planar(input,'input');inverse(re,im);return boxed(re,im);}

/**
 * `lfilter` sobre vetores planos: `b`, `a`, `x` e `zi` são `{re, im}` com Float64Array finitos (`zi` opcional).
 * @returns {{y:{re:Float64Array,im:Float64Array}, zf:{re:Float64Array,im:Float64Array}}}
 */
export function lfilterPlanar(b,a,x,zi){
  for(const [v,name] of [[b,'b'],[a,'a'],[x,'x'],[zi,'zi']])if(v!==undefined)checkPlanar(v.re,v.im,name);
  return filterCore(b,a,x,zi);
}
function checkCoefficients(b,a){
  if(!b.re.length||!a.re.length)throw new RangeError('b e a devem ter ao menos um coeficiente.');
  if(a.re[0]===0&&a.im[0]===0)throw new RangeError('a[0] não pode ser zero.');
}
function filterCore(b,a,x,zi){
  checkCoefficients(b,a);
  const nb=b.re.length,na=a.re.length,n=x.re.length;
  const order=Math.max(na,nb)-1,a0={re:a.re[0],im:a.im[0]};
  const normalized=(v)=>{const re=new Float64Array(order+1),im=new Float64Array(order+1);for(let i=0;i<v.re.length;i++){const q=div({re:v.re[i],im:v.im[i]},a0);re[i]=q.re;im[i]=q.im;}return [re,im];};
  const [ar,ai]=normalized(a),[br,bi]=normalized(b);
  const sr=new Float64Array(order),si=new Float64Array(order),yr=new Float64Array(n),yi=new Float64Array(n);
  if(zi!==undefined){if(zi.re.length!==order)throw new RangeError(`zi deve ter ${order} elementos.`);sr.set(zi.re);si.set(zi.im);}
  // A parte imaginária é calculada também com dados reais: assim os zeros com sinal e o transbordamento de filtros instáveis seguem uma regra só.
  for(let k=0;k<n;k++){
    const xr=x.re[k],xi=x.im[k];
    let vr=br[0]*xr-bi[0]*xi,vi=br[0]*xi+bi[0]*xr;
    if(order){vr+=sr[0];vi+=si[0];}
    yr[k]=vr;yi[k]=vi;
    for(let i=1;i<=order;i++){
      const dr=(br[i]*xr-bi[i]*xi)-(ar[i]*vr-ai[i]*vi),di=(br[i]*xi+bi[i]*xr)-(ar[i]*vi+ai[i]*vr);
      if(i<order){sr[i-1]=sr[i]+dr;si[i-1]=si[i]+di;}else{sr[i-1]=dr;si[i-1]=di;}
    }
  }
  return {y:{re:yr,im:yi},zf:{re:sr,im:si}};
}

/**
 * Direct Form II transposed filter, matching scipy.signal.lfilter for 1-D data.
 * Returns {y,zf}; coefficients are normalized by a[0].
 */
export function lfilter(b,a,x,zi) {
  const B=planar(b,'b'),A=planar(a,'a'),X=planar(x,'x');
  checkCoefficients(B,A);   // antes de `zi`: com os dois inválidos, a mensagem é a dos coeficientes
  const Z=zi===undefined?undefined:planar(zi,'zi');
  const {y,zf}=filterCore(B,A,X,Z),out=B.complex||A.complex||X.complex||Z?.complex?(v)=>boxed(v.re,v.im):(v)=>Array.from(v.re);
  return {y:out(y),zf:out(zf)};
}

/** MATLAB/Octave name for the same direct-form-II transposed kernel. */
export const filter=lfilter;

/* ---- fftshift / ifftshift e janelas (semântica do MATLAB) ---- */

function shiftBy(input,shiftFn){
  vector(input,'input');
  const n=input.length,s=shiftFn(n);
  const out=new Array(n);
  for(let i=0;i<n;i++){const z=input[i];out[(i+s)%n]=typeof z==='number'?z:{re:z.re,im:z.im};}
  return out;
}

/**
 * Move a componente de frequência zero para o centro: troca circularmente por
 * floor(N/2) posições, como o fftshift do MATLAB (N par: troca as metades;
 * N ímpar: o elemento 0 vai para o índice (N-1)/2). Só vetores (reais ou
 * `{re,im}`); preserva o tipo de cada elemento e não altera a entrada.
 */
export function fftshift(x){return shiftBy(x,n=>Math.floor(n/2));}

/** Inversa de `fftshift` (deslocamento por ceil(N/2)); idêntica a fftshift para N par. */
export function ifftshift(x){return shiftBy(x,n=>Math.ceil(n/2));}

function windowLength(L,name){
  if(typeof L!=='number'||!Number.isFinite(L))throw new TypeError(`${name}: L deve ser um número finito.`);
  if(!Number.isInteger(L)||L<0)throw new RangeError(`${name}: L deve ser inteiro ≥ 0.`);
}
function windowFlag(flag,name){
  if(flag===undefined)return 'symmetric';
  const f=typeof flag==='string'?flag.toLowerCase():flag;
  if(f!=='symmetric'&&f!=='periodic')throw new RangeError(`${name}: flag deve ser 'symmetric' ou 'periodic'.`);
  return f;
}
// Janela simétrica de soma de cossenos Σ a[k]·cos(2πkn/(L-1)): calcula a primeira
// metade e espelha, garantindo simetria exata (w[i] === w[L-1-i]).
function symmetricCosineWindow(L,terms){
  if(L===0)return [];
  if(L===1)return [1];
  const half=Math.ceil(L/2),w=new Array(L);
  for(let i=0;i<half;i++){
    let v=0;for(let k=0;k<terms.length;k++)v+=terms[k]*Math.cos(2*Math.PI*k*i/(L-1));
    w[i]=v;w[L-1-i]=v;
  }
  return w;
}
function cosineWindow(L,flag,terms,name){
  windowLength(L,name);
  const f=windowFlag(flag,name);
  if(L<=1)return L===0?[]:[1];
  // Periódica = simétrica de comprimento L+1 sem a última amostra (como o MATLAB).
  return f==='periodic'?symmetricCosineWindow(L+1,terms).slice(0,L):symmetricCosineWindow(L,terms);
}

/**
 * Janela de Hamming: w[n] = 0,54 − 0,46·cos(2πn/(L−1)), n = 0…L−1. `flag`:
 * 'symmetric' (padrão) ou 'periodic' (= simétrica de L+1 sem a última amostra).
 * L = 0 → []; L = 1 → [1]. L deve ser inteiro ≥ 0 (o MATLAB arredonda com aviso;
 * aqui lança RangeError).
 */
export function hamming(L,flag){return cosineWindow(L,flag,[0.54,-0.46],'hamming');}

/**
 * Janela de Hann como no MATLAB (`hann`): w[n] = 0,5·(1 − cos(2πn/(L−1))). No caso
 * simétrico as extremidades são exatamente zero (diferente de `hanning`, que exclui
 * os zeros e equivale a hann(L+2) sem as pontas). 'periodic': hann(L+1) sem o último.
 * L = 0 → []; L = 1 → [1].
 */
export function hann(L,flag){return cosineWindow(L,flag,[0.5,-0.5],'hann');}

/**
 * Janela de Blackman: w[n] = 0,42 − 0,5·cos(2πn/(L−1)) + 0,08·cos(4πn/(L−1)).
 * Calculada pela primeira metade e espelhada (simetria exata). Os valores das
 * pontas não são exatamente zero, e sim ruído de arredondamento (~ −1,4e−17),
 * como no MATLAB. L = 0 → []; L = 1 → [1].
 */
export function blackman(L,flag){return cosineWindow(L,flag,[0.42,-0.5,0.08],'blackman');}

/* ---- correlação cruzada e resposta em frequência de filtros digitais (semântica do MATLAB) ---- */

/** Número de operações (lags × N) acima do qual xcorr usa a FFT em vez da soma direta. */
const XCORR_FFT_THRESHOLD=2e6;

/**
 * Correlação cruzada (≈ xcorr do MATLAB). Para cada atraso m (inteiro):
 *
 *     r_xy(m) = Σ_n x(n+m)·conj(y(n)),     n = 0…N−1, com x e y estendidos por zeros fora de [0, N−1],
 *
 * em que N = max(length(x), length(y)) (o menor é completado com zeros no fim). Atraso positivo: x adiantado em
 * relação a y (o pico de xcorr(x, y) fica em m > 0 quando x(n) = y(n − m)). Sem y é a autocorrelação r_xx (simétrica
 * hermitiana: r(−m) = conj(r(m))).
 *
 * Opções: { maxlag, scale }
 *   maxlag  inteiro ≥ 0 (padrão N − 1): devolve os atrasos −maxlag…maxlag (2·maxlag + 1 valores; fora de ±(N−1) o valor é 0)
 *   scale   'none' (padrão) | 'biased' (r/N) | 'unbiased' (r(m)/(N − |m|), com divisor 1 quando N − |m| ≤ 0) |
 *           'coeff' (r/√(Σ|x|²·Σ|y|²): autocorrelação em m = 0 igual a 1; 0/0 dá NaN)
 *
 * Retorno: { r, lags }; r tem 2·maxlag + 1 elementos (número, ou {re, im} se alguma entrada é complexa) e lags os
 * inteiros −maxlag…maxlag em ordem crescente. Soma direta (exata, O(N·atrasos)) até XCORR_FFT_THRESHOLD operações e
 * FFT acima disso (erro de arredondamento da ordem de ε·‖x‖·‖y‖, não relativo a cada atraso).
 *
 * Erros: TypeError/RangeError de validação (vetores vazios ou com valores não finitos, maxlag não inteiro ou negativo,
 * scale desconhecida).
 *
 * @param {Array<number|{re:number,im:number}>} x
 * @param {Array<number|{re:number,im:number}>|null} [y]
 * @param {{maxlag?:number, scale?:string}} [opts]
 */
export function xcorr(x,y,opts={}){
  if(opts===null||typeof opts!=='object')throw new TypeError('opts deve ser um objeto');
  const X=vector(x,'x');
  const hasY=y!==undefined&&y!==null;
  const Y=hasY?vector(y,'y'):X;
  if(!X.length||!Y.length)throw new RangeError('x e y não podem ser vazios.');
  const complex=[...x,...(hasY?y:[])].some(isComplex);
  const N=Math.max(X.length,Y.length);
  const L=opts.maxlag===undefined?N-1:opts.maxlag;
  if(typeof L!=='number'||!Number.isInteger(L)||L<0)throw new RangeError('maxlag deve ser um inteiro ≥ 0.');
  const scale=opts.scale===undefined?'none':opts.scale;
  if(!['none','biased','unbiased','coeff'].includes(scale))throw new RangeError("scale deve ser 'none', 'biased', 'unbiased' ou 'coeff'.");
  const xs=Array.from({length:N},(_,i)=>X[i]||{re:0,im:0}),ys=hasY?Array.from({length:N},(_,i)=>Y[i]||{re:0,im:0}):xs;
  const lags=Array.from({length:2*L+1},(_,i)=>i-L);
  let r;
  if(lags.length*N<=XCORR_FFT_THRESHOLD){
    r=lags.map(m=>{let re=0,im=0;const lo=Math.max(0,-m),hi=Math.min(N,N-m);
      for(let n=lo;n<hi;n++){const a=xs[n+m],b=ys[n];re+=a.re*b.re+a.im*b.im;im+=a.im*b.re-a.re*b.im;}
      return {re,im};});
  }else{
    // Correlação circular com zeros suficientes (P ≥ 2N−1) = correlação linear; ifft(X·conj(Y)).
    let P=1;while(P<2*N-1)P*=2;
    const pad=v=>v.concat(Array.from({length:P-N},()=>({re:0,im:0})));
    const FX=fft(pad(xs)),FY=hasY?fft(pad(ys)):FX;
    const c=ifft(FX.map((z,k)=>{const w=FY[k];return {re:z.re*w.re+z.im*w.im,im:z.im*w.re-z.re*w.im};}));
    r=lags.map(m=>Math.abs(m)>=N?{re:0,im:0}:c[(m+P)%P]); // |m| ≥ N: sem sobreposição (e evita o aliasing circular)
  }
  let div;
  if(scale==='biased')div=()=>N;
  else if(scale==='unbiased')div=m=>(N-Math.abs(m)>0?N-Math.abs(m):1);
  else if(scale==='coeff'){
    const e=v=>v.reduce((s,z)=>s+z.re*z.re+z.im*z.im,0),d=Math.sqrt(e(xs)*(hasY?e(ys):e(xs)));
    div=()=>d;
  }
  if(div)r=r.map((z,i)=>{const d=div(lags[i]);return {re:z.re/d,im:z.im/d};});
  return {r:r.map(z=>output(z,complex)),lags};
}

/**
 * Resposta em frequência de um filtro digital (≈ freqz do MATLAB):
 *
 *     H(e^{jω}) = B(e^{jω}) / A(e^{jω}),   B(e^{jω}) = Σ_k b[k]·e^{−jωk},   A(e^{jω}) = Σ_k a[k]·e^{−jωk},
 *
 * com b e a em potências crescentes de z⁻¹ (como filter) e ω em rad/amostra. Avaliação direta por Horner em
 * u = e^{−jω} (exata em ω = 0, sem FFT), O(n·(length(b)+length(a))). a não é normalizada por a[0] (H = B/A literal).
 *
 *   freqz(b, a, n)  n inteiro ≥ 1 (padrão 512): n pontos igualmente espaçados em [0, π): ω_k = π·k/n, k = 0…n−1
 *                   (o ponto ω = π não é incluído, como no MATLAB sem 'whole')
 *   freqz(b, a, w)  w: vetor de frequências (rad/amostra) com ≥ 2 elementos, qualquer valor real finito
 *
 * Quando A(e^{jω}) = 0 exatamente (polo sobre o círculo unitário numa frequência avaliada) o quociente segue a
 * aritmética IEEE (±Inf, ou NaN se B também é 0). a = [1] por padrão. b e a podem ter coeficientes complexos.
 *
 * Retorno: { h: Array<{re, im}>, w: number[] }.
 * Erros: TypeError/RangeError (vetores vazios ou não finitos, n não inteiro, w com não finitos).
 *
 * @param {Array<number|{re:number,im:number}>} b @param {Array<number|{re:number,im:number}>} [a=[1]]
 * @param {number|number[]} [n=512]
 */
export function freqz(b,a=[1],n=512){
  const B=vector(b,'b'),A=vector(a,'a');
  if(!B.length||!A.length)throw new RangeError('b e a devem ter ao menos um coeficiente.');
  let w;
  if(Array.isArray(n)){
    if(n.length<2)throw new RangeError('w deve ter pelo menos 2 frequências (para um só ponto use n = 1 ou xcorr de vetor).');
    w=n.map((v,i)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new TypeError(`w[${i}] deve ser um número finito.`);return v;});
  }else{
    if(typeof n!=='number'||!Number.isInteger(n)||n<1)throw new RangeError('n deve ser um inteiro ≥ 1.');
    w=Array.from({length:n},(_,k)=>Math.PI*k/n);
  }
  const horner=(co,ur,ui)=>{ // Σ co[k]·u^k, u = ur + j·ui
    let re=co[co.length-1].re,im=co[co.length-1].im;
    for(let k=co.length-2;k>=0;k--){const t=re*ur-im*ui+co[k].re;im=re*ui+im*ur+co[k].im;re=t;}
    return {re,im};
  };
  const h=w.map(x=>{
    const ur=Math.cos(x),ui=-Math.sin(x),num=horner(B,ur,ui),den=horner(A,ur,ui);
    if(den.re===0&&den.im===0)return {re:num.re/0,im:num.im/0};
    return div(num,den);
  });
  return {h,w};
}

/* ---- filtros: condições iniciais, filtfilt e projeto de Butterworth ---- */

/**
 * Estado inicial de regime para degrau unitário (scipy.signal.lfilter_zi): zi tal que lfilter(b, a, ones, zi) tem
 * saída constante B(1)/A(1) desde a primeira amostra. Resolve (I - Aᵀ)·zi = b[1:] - a[1:]·b[0], com A a matriz companheira
 * de a normalizada por a[0]. Reais apenas. Erro se sum(a) = 0 (polo em z = 1: não há regime para degrau).
 * @param {number[]} b @param {number[]} a @returns {number[]} zi com max(length(a), length(b)) - 1 elementos
 */
export function lfilterZi(b,a){
  const B=vector(b,'b'),A=vector(a,'a');
  if(B.some(z=>z.im!==0)||A.some(z=>z.im!==0))throw new TypeError('b e a devem ser reais.');
  if(!B.length||!A.length)throw new RangeError('b e a devem ter ao menos um coeficiente.');
  if(A[0].re===0)throw new RangeError('a[0] não pode ser zero.');
  const a0=A[0].re,n=Math.max(A.length,B.length),order=n-1;
  const an=Array.from({length:n},(_,i)=>(i<A.length?A[i].re:0)/a0),bn=Array.from({length:n},(_,i)=>(i<B.length?B[i].re:0)/a0);
  if(!order)return [];
  if(an.reduce((s,v)=>s+v,0)===0)throw new RangeError('lfilterZi: a tem soma zero (polo em z = 1); não há estado de regime.');
  const M=Array.from({length:order},(_,i)=>Array.from({length:order},(_,j)=>(i===j?1:0)));
  for(let i=0;i<order;i++){M[i][0]+=an[i+1];if(i+1<order)M[i][i+1]-=1;}
  const rhs=Array.from({length:order},(_,i)=>[bn[i+1]-an[i+1]*bn[0]]);
  return msolve(M,rhs).map(r=>r[0]);
}

/**
 * Filtragem de fase zero de um vetor real (scipy.signal.filtfilt, método 'pad'): estende o sinal por reflexão ímpar
 * (2·x[0] - x[padlen..1] antes, 2·x[N-1] - x[N-2..N-1-padlen] depois), filtra para frente com condições iniciais de
 * regime zi·x_ext[0] (lfilterZi, o método de Gustafsson simplificado do scipy), inverte, filtra de novo com
 * zi·y[último] e inverte. padlen padrão 3·(max(length(a), length(b)) - 1) (convenção do MATLAB; o scipy usa 3·max(...)).
 * Exige length(x) > padlen. `b`, `a` e `x` são reais; um elemento `{re, im:0}` conta como real e a saída é sempre de números. A resposta efetiva é |H|² (ordem 2n, fase nula).
 * @param {number[]} b @param {number[]} a @param {number[]} x @param {{padlen?:number}} [opts] @returns {number[]}
 */
export function filtfilt(b,a,x,opts={}){
  if(!Array.isArray(x))throw new TypeError('x deve ser vetor.');
  const X=planar(x,'x');
  if(X.im.some(v=>v!==0))throw new TypeError('x deve ser real.');
  const xr=X.re,N=xr.length,A=planar(a,'a'),B=planar(b,'b');
  const order=Math.max(A.re.length,B.re.length)-1;
  const padlen=opts.padlen===undefined?3*order:opts.padlen;
  if(!Number.isInteger(padlen)||padlen<0)throw new RangeError('padlen deve ser inteiro ≥ 0.');
  if(N<=padlen)throw new RangeError(`x deve ter mais de ${padlen} amostras (3 vezes a ordem do filtro); recebido ${N}.`);
  const zi=lfilterZi(b,a);
  const ext=new Float64Array(N+2*padlen);
  ext.set(xr,padlen);
  for(let i=1;i<=padlen;i++){ext[padlen-i]=2*xr[0]-xr[i];ext[padlen+N-1+i]=2*xr[N-1]-xr[N-1-i];}
  const pass=v=>{   // filtra a partir do regime de v[0]; o estado e a extensão podem transbordar
    const im=new Float64Array(v.length),z={re:Float64Array.from(zi,q=>q*v[0]),im:new Float64Array(zi.length)};
    checkPlanar(v,im,'x');checkPlanar(z.re,z.im,'zi');
    return filterCore(B,A,{re:v,im},z).y.re.reverse();
  };
  const back=pass(pass(ext));
  return Array.from(back.subarray(padlen,padlen+N));
}

const cx={
  mul:(p,q)=>({re:p.re*q.re-p.im*q.im,im:p.re*q.im+p.im*q.re}),
  div:(p,q)=>div(p,q),
  sqrt:p=>{const m=Math.hypot(p.re,p.im);if(m===0)return {re:0,im:0};const r=Math.sqrt((m+Math.abs(p.re))/2);return p.re>=0?{re:r,im:p.im/(2*r)}:{re:Math.abs(p.im)/(2*r),im:(p.im>=0?1:-1)*r};},
};
const cprod=l=>l.reduce((s,z)=>cx.mul(s,z),{re:1,im:0});
const polyOf=roots=>{ // coeficientes de ∏(s - r), maior potência primeiro; parte real (as raízes vêm em pares conjugados)
  let co=[{re:1,im:0}];
  for(const r of roots){const nx=Array.from({length:co.length+1},()=>({re:0,im:0}));for(let i=0;i<co.length;i++){nx[i]=add(nx[i],co[i]);nx[i+1]=sub(nx[i+1],cx.mul(co[i],r));}co=nx;}
  return co.map(z=>z.re);
};

/**
 * Filtro de Butterworth (como scipy.signal.butter / MATLAB / Octave): protótipo analógico passa-baixas de polos
 * p_m = -exp(jπm/(2n)), m = -n+1, -n+3, ..., n-1 (sem zeros, ganho 1), transformado em zpk para passa-baixas/altas/faixa/
 * rejeita-faixa (lp2lp, lp2hp, lp2bp, lp2bs) e, no caso digital, pela transformação bilinear com pré-distorção
 * ω = 2·fs·tan(π·Wn/fs) com fs = 2 (Wn normalizado à frequência de Nyquist, 0 < Wn < 1). O ganho do passa-baixas vale 1 em
 * ω = 0, o do passa-altas 1 em z = -1 e o das faixas 1 no centro, por construção do protótipo (|H| = 1/√2 em Wn).
 * @param {number} n ordem (inteiro 1..500; faixa e rejeita-faixa têm ordem 2n)
 * @param {number|number[]} Wn corte (rad/s se analog) ou [W1, W2] com W1 < W2
 * @param {{type?:'low'|'high'|'bandpass'|'stop', analog?:boolean}} [opts]
 *   type padrão: 'low' com escalar, 'bandpass' com par
 * @returns {{b:number[], a:number[], z:number[][], p:number[][], k:number}} z e p em pares [re, im]
 */
export function butter(n,Wn,opts={}){
  if(typeof n!=='number'||!Number.isInteger(n)||n<1||n>500)throw new RangeError('n deve ser um inteiro entre 1 e 500.');
  const w=Array.isArray(Wn)?Wn:[Wn];
  if(!w.every(v=>typeof v==='number'&&Number.isFinite(v)))throw new TypeError('Wn deve ser número finito (ou par de números).');
  const analog=!!opts.analog,type=opts.type||(w.length===2?'bandpass':'low');
  if(!['low','high','bandpass','stop'].includes(type))throw new RangeError("tipo deve ser 'low', 'high', 'bandpass' ou 'stop'.");
  const band=type==='bandpass'||type==='stop';
  if(band&&w.length!==2)throw new RangeError(`o tipo '${type}' exige Wn = [W1 W2].`);
  if(!band&&w.length!==1)throw new RangeError(`o tipo '${type}' exige Wn escalar.`);
  if(w.length===2&&!(w[0]<w[1]))throw new RangeError('Wn deve ser crescente: W1 < W2.');
  for(const v of w){
    if(analog){if(!(v>0))throw new RangeError('Wn (analógico) deve ser positivo, em rad/s.');}
    else if(!(v>0&&v<1))throw new RangeError('Wn digital deve estar em (0, 1), normalizado pela frequência de Nyquist.');
  }
  const fs2=4; // 2·fs, fs = 2
  const f=analog?w.slice():w.map(v=>fs2*Math.tan(Math.PI*v/2)); // pré-distorção: 2·fs·tan(π·Wn/fs) = 4·tan(π·Wn/2), fs = 2
  let z=[],p=[],k=1;
  for(let m=-n+1;m<n;m+=2){const t=Math.PI*m/(2*n);p.push({re:-Math.cos(t),im:-Math.sin(t)});}
  const deg=p.length-z.length;
  if(type==='low'){p=p.map(q=>({re:q.re*f[0],im:q.im*f[0]}));k*=Math.pow(f[0],deg);}
  else if(type==='high'){
    const wo=f[0],kk=cprod(p.map(q=>({re:-q.re,im:-q.im})));
    p=p.map(q=>cx.div({re:wo,im:0},q));z=Array.from({length:deg},()=>({re:0,im:0}));
    k*=cx.div({re:1,im:0},kk).re;
  }else if(type==='bandpass'){
    const bw=f[1]-f[0],wo=Math.sqrt(f[0]*f[1]),h=q=>({re:q.re*bw/2,im:q.im*bw/2});
    const split=l=>{const o=[],o2=[];for(const q of l.map(h)){const r=cx.sqrt(sub(cx.mul(q,q),{re:wo*wo,im:0}));o.push(add(q,r));o2.push(sub(q,r));}return [...o,...o2];};
    p=split(p);z=Array.from({length:deg},()=>({re:0,im:0}));k*=Math.pow(bw,deg);
  }else{
    const bw=f[1]-f[0],wo=Math.sqrt(f[0]*f[1]),kk=cprod(p.map(q=>({re:-q.re,im:-q.im})));
    const hp=p.map(q=>cx.div({re:bw/2,im:0},q)),o=[],o2=[];
    for(const q of hp){const r=cx.sqrt(sub(cx.mul(q,q),{re:wo*wo,im:0}));o.push(add(q,r));o2.push(sub(q,r));}
    p=[...o,...o2];
    z=[...Array.from({length:deg},()=>({re:0,im:wo})),...Array.from({length:deg},()=>({re:0,im:-wo}))];
    k*=cx.div({re:1,im:0},kk).re;
  }
  if(!analog){ // transformação bilinear (s = 2·fs·(z-1)/(z+1)), zeros extras em z = -1
    const d=p.length-z.length;
    const kz=cx.div(cprod(z.map(q=>({re:fs2-q.re,im:-q.im}))),cprod(p.map(q=>({re:fs2-q.re,im:-q.im})))).re;
    z=[...z.map(q=>cx.div({re:fs2+q.re,im:q.im},{re:fs2-q.re,im:-q.im})),...Array.from({length:d},()=>({re:-1,im:0}))];
    p=p.map(q=>cx.div({re:fs2+q.re,im:q.im},{re:fs2-q.re,im:-q.im}));
    k*=kz;
  }
  const clean=l=>l.map(q=>[q.re,Math.abs(q.im)<=1e-14*Math.max(1,Math.abs(q.re))?0:q.im]);
  const b=polyOf(z).map(v=>v*k),a=polyOf(p);
  return {b,a,z:clean(z),p:clean(p),k};
}
