// Prototype of the study: a visual field over the LaTeX that the lesson keeps. build-prototype.mjs puts everything in one file.
import { MathfieldElement } from 'mathlive';
import { createCspMarkup } from './csp-markup.js';
import { tooDeep, visualEditable } from './visual-source.js';

const PALETTE = [['a/b', String.raw`\frac{#@}{#?}`, 'Fração'], ['√', String.raw`\sqrt{#@}`, 'Raiz'], ['ⁿ√', String.raw`\sqrt[#?]{#@}`, 'Raiz de índice n'], ['xⁿ', '#@^{#?}', 'Expoente'], ['xₙ', '#@_{#?}', 'Índice'],
  ['( )', String.raw`\left(#@\right)`, 'Parênteses'], ['|x|', String.raw`\left|#@\right|`, 'Módulo'], ['Σ', String.raw`\sum_{#?}^{#?}#@`, 'Somatório'], ['∫', String.raw`\int_{#?}^{#?}#@\,d#?`, 'Integral'], ['∮', String.raw`\oint_{#?}#@`, 'Integral de linha'],
  ['lim', String.raw`\lim_{#?\to #?}#@`, 'Limite'], ['d/dt', String.raw`\frac{d#@}{dt}`, 'Derivada'], ['∂', String.raw`\frac{\partial #@}{\partial #?}`, 'Derivada parcial'], ['vet', String.raw`\vec{#@}`, 'Vetor'], ['fasor', String.raw`\dot{#@}`, 'Fasor'], ['est', String.raw`\hat{#@}`, 'Estimativa'],
  ['[2×2]', String.raw`\begin{bmatrix}#?&#?\\#?&#?\end{bmatrix}`, 'Matriz 2 por 2'], ['[2×1]', String.raw`\begin{bmatrix}#?\\#?\end{bmatrix}`, 'Vetor coluna'], ['{', String.raw`\begin{cases}#?,&#?\\#?,&#?\end{cases}`, 'Casos'], ['Abc', String.raw`\text{#?}`, 'Texto']];
const SYMBOLS = [['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['Δ', 'Delta'], ['ε', 'varepsilon'], ['ζ', 'zeta'], ['η', 'eta'], ['θ', 'theta'], ['λ', 'lambda'], ['μ', 'mu'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'], ['τ', 'tau'], ['φ', 'varphi'], ['ω', 'omega'], ['Ω', 'Omega'], ['∞', 'infty'], ['∠', 'angle'], ['±', 'pm'], ['·', 'cdot'], ['×', 'times'], ['≈', 'approx'], ['≠', 'ne'], ['≤', 'le'], ['≥', 'ge'], ['→', 'to'], ['∇', 'nabla'], ['∥', 'parallel']];
const EXAMPLES = [['Ganho do buck-boost', String.raw`\frac{V_o}{V_i}=-\frac{D}{1-D}`], ['Impedância RLC', String.raw`\left|Z\right|=\sqrt{R^2+\left(\omega L-\frac{1}{\omega C}\right)^2}`], ['Transformada de Laplace', String.raw`F(s)=\int_{0}^{\infty}f(t)\,e^{-st}\,dt`], ['DFT', String.raw`X[k]=\sum_{n=0}^{N-1}x[n]\,e^{-\mathrm{j}\frac{2\pi}{N}kn}`],
  ['Espaço de estados', String.raw`\begin{bmatrix}\dot{x}_1\\\dot{x}_2\end{bmatrix}=\begin{bmatrix}0&1\\-2&-3\end{bmatrix}\begin{bmatrix}x_1\\x_2\end{bmatrix}`], ['Função por partes', String.raw`f(t)=\begin{cases}1,&t\ge 0\\0,&t<0\end{cases}`], ['Comando desconhecido', String.raw`P=\SI{5}{\watt}`], ['Só em LaTeX: definição', String.raw`\def\a{x}\a+1`], ['Só em LaTeX: negrito \\bm', String.raw`\bm{x}=\bm{A}\bm{b}`]];

const $ = id => document.getElementById(id);
let refused = 0;
const policy = () => { $('policy').textContent = refused ? `A política de segurança recusou ${refused} estilos.` : 'Política de segurança do EEVL ativa: nenhuma recusa até agora.'; };
document.addEventListener('securitypolicyviolation', () => { refused++; policy(); });
policy();

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.locale = 'pt-BR';
const adapter = createCspMarkup(document);
MathfieldElement.createHTML = adapter.markup;
adapter.adopt(document);
const field = adapter.prepare(new MathfieldElement());
field.setAttribute('aria-label', 'Equação');
$('stage').append(field);
field.menuItems = [];
// MathLive selects the whole equation when Tab leaves the last box, and the next key would erase it. Here Tab goes to the next box, then
// to the end of the equation, and from there out of the field, as in any other field.
field.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const { position, lastOffset } = field;
  if (!event.shiftKey && field.getValue(position, lastOffset).includes('\\placeholder')) return;
  event.stopImmediatePropagation();
  if (event.shiftKey || position === lastOffset) return;
  event.preventDefault();
  field.position = lastOffset;
}, { capture: true });

// The LaTeX is the source. The visual field writes over it only when it can give back everything that is there.
const trial = adapter.prepare(new MathfieldElement());
$('trial').append(trial);
let visual = true;
function show() {
  const unknown = [...new Set(field.errors.filter(error => error.code === 'unknown-command').map(error => error.arg))];
  $('notice').textContent = unknown.length ? `O editor visual não conhece ${unknown.join(', ')}. Eles ficam guardados como estão.` : '';
  if (!visual) $('notice').textContent = 'Esta equação só pode ser mudada no LaTeX: a edição visual perderia parte dela.';
}
/** Shows this LaTeX in the visual field, and lets it be edited there or not. */
function open(latex) {
  visual = visualEditable(trial, latex);
  field.readOnly = false;
  field.value = tooDeep(latex) ? '' : latex;
  field.readOnly = !visual;
  document.querySelectorAll('#palette button, #tray button, #undo, #redo').forEach(item => { item.disabled = !visual; });
  show();
}
/** After a change in the visual field. */
function keep() { if (visual) { $('latex').value = field.value; show(); } }
field.addEventListener('input', keep);
$('latex').addEventListener('input', () => open($('latex').value));
const button = (text, name, run) => {
  const element = document.createElement('button');
  element.type = 'button'; element.textContent = text; element.title = name; element.setAttribute('aria-label', name);
  // The field keeps the focus and the selection.
  element.addEventListener('pointerdown', event => event.preventDefault());
  element.addEventListener('click', run);
  return element;
};
const insert = latex => () => { if (visual) field.insert(latex, { focus: true, format: 'latex', selectionMode: 'placeholder' }); keep(); };
$('palette').append(...PALETTE.map(([text, latex, name]) => button(text, name, insert(latex))));
$('tray').append(...SYMBOLS.map(([text, name]) => button(text, name, insert(`\\${name}`))));
for (const [name, latex] of EXAMPLES) $('examples').append(new Option(name, latex));
const load = latex => { $('latex').value = latex; open(latex); };
$('examples').addEventListener('change', () => load($('examples').value));
for (const name of ['undo', 'redo']) $(name).addEventListener('click', () => { if (visual) field.executeCommand(name); keep(); });
$('clear').addEventListener('click', () => { load(''); field.focus(); });
load(EXAMPLES[0][1]);
