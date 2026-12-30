// The equations of the study: all of those that the EEVL simulators show, and a list by topic with what a lesson of electrical engineering asks for.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

export const TOPICS = {
  'frações e raízes': [String.raw`\frac{1}{1+\frac{1}{1+\frac{1}{x}}}`, String.raw`\dfrac{V_o}{V_i}=\dfrac{D}{1-D}`, String.raw`\sqrt{R^2+\left(\omega L-\frac{1}{\omega C}\right)^2}`, String.raw`\sqrt[3]{x}`, String.raw`\tfrac{1}{2}LI^2`],
  'fasores e circuitos': [String.raw`\dot{V}=V_{\mathrm{rms}}\angle 30^\circ`, String.raw`\mathbf{Z}=R+\mathrm{j}\omega L`, String.raw`\vec{E}=-\nabla V`, String.raw`\hat{x},\ \bar{x},\ \tilde{x},\ \ddot{x}`, String.raw`v_C(t)=V\left(1-e^{-t/RC}\right)`, String.raw`S=P+\mathrm{j}Q=\dot{V}\dot{I}^{*}`],
  'cálculo e transformadas': [String.raw`\int_{0}^{\infty} f(t)\,e^{-st}\,dt`, String.raw`\oint_C \vec{B}\cdot d\vec{l}=\mu_0 I`, String.raw`\frac{\partial^2 u}{\partial x^2}`, String.raw`X(\mathrm{j}\omega)=\mathcal{F}\{x(t)\}`, String.raw`\iint_S \vec{D}\cdot d\vec{S}`, String.raw`\lim_{x\to 0}\frac{\sin x}{x}=1`, String.raw`\left.\frac{dy}{dx}\right|_{x=0}`],
  'somatórios e produtos': [String.raw`\sum_{n=0}^{N-1}x[n]\,e^{-\mathrm{j}\frac{2\pi}{N}kn}`, String.raw`\prod_{k=1}^{n}k`, String.raw`\sum\limits_{\substack{i<n\\ i\neq j}}a_i`, String.raw`H(X)=-\sum_i p_i\log_2 p_i`],
  'matrizes e casos': [String.raw`\begin{bmatrix}a&b\\c&d\end{bmatrix}`, String.raw`\begin{pmatrix}\dot{x}_1\\\dot{x}_2\end{pmatrix}=\begin{pmatrix}0&1\\-2&-3\end{pmatrix}\begin{pmatrix}x_1\\x_2\end{pmatrix}`, String.raw`f(t)=\begin{cases}1,&t\ge 0\\0,&t<0\end{cases}`, String.raw`\begin{aligned}a&=b+c\\&=d\end{aligned}`, String.raw`\left[\begin{array}{cc|c}1&0&2\\0&1&3\end{array}\right]`, String.raw`\begin{vmatrix}a&b\\c&d\end{vmatrix}`],
  'letras, operadores e texto': [String.raw`\alpha\beta\gamma\Gamma\delta\Delta\epsilon\varepsilon\theta\vartheta\lambda\mu\phi\varphi\Phi\omega\Omega`, String.raw`\operatorname{Re}\{z\}`, String.raw`\eta=\frac{P_{\text{saída}}}{P_{\text{entrada}}}`, String.raw`10\,\mathrm{k\Omega}`, String.raw`a\approx b\ne c\le d\gg e`, String.raw`x\in\mathbb{R},\ A\subset B`, String.raw`\underbrace{a+b}_{\text{soma}}`, String.raw`\overline{A\cdot B}=\overline{A}+\overline{B}`, String.raw`A\Rightarrow B\iff C`, String.raw`\xrightarrow{\mathcal{L}}`],
  'cores e realces': [String.raw`{\color{red}x}+y`, String.raw`\textcolor{blue}{V}`, String.raw`\boxed{V=RI}`, String.raw`\cancel{x}`],
  'macros e comandos que o editor não conhece': [String.raw`\SI{5}{\volt}`, String.raw`\phasor{V}`, String.raw`\def\a{x}\a+1`, String.raw`\naoexiste{x}+1`, String.raw`\ce{H2O}`],
};
/** Commands and environments that a rewriting could lose. */
export const REWRITES = ["y'+f'(t)", "y''+f''(t)", String.raw`\def\a{x}\a+1`,String.raw`\gdef\a{x}\a+1`,String.raw`\newcommand{\a}{x}\a+1`,String.raw`\renewcommand{\a}{x}\a+1`,String.raw`\providecommand{\a}{x}\a+1`,String.raw`\let\a=\alpha \a`,String.raw`a+b% comentário`+'\n+c',String.raw`x=1\tag{3}`,String.raw`\begin{aligned}a&=b\\[4pt]c&=d\end{aligned}`,String.raw`\begin{array}{c|c}a&b\\\hline c&d\end{array}`,String.raw`\begin{array}{l@{\quad}r}a&b\end{array}`,String.raw`\verb|a_b|`,String.raw`\char"41`,String.raw`\hspace{1cm}x`,String.raw`\kern3pt x`,String.raw`\raisebox{2pt}{x}`,String.raw`\rule{1em}{2pt}`,String.raw`\smash{x}`,String.raw`\phantom{x}y`,String.raw`\overset{a}{b}`,String.raw`\stackrel{a}{=}`,String.raw`{a \over b}`,String.raw`{n \choose k}`,String.raw`\genfrac{(}{)}{0pt}{}{n}{k}`,String.raw`\big(x\big)`,String.raw`\mathchoice{a}{b}{c}{d}`,String.raw`\begin{equation}x\end{equation}`,String.raw`\begin{align}a&=b\end{align}`,String.raw`\begin{gather}a\\b\end{gather}`,String.raw`\begin{split}a&=b\end{split}`,String.raw`\begin{CD}A@>a>>B\end{CD}`,String.raw`\bm{x}`,String.raw`\boldsymbol{\alpha}`,String.raw`\pmod{n}`,String.raw`\sideset{}{'}\sum x`,String.raw`\underbrace{x}_{n}`,String.raw`\begin{smallmatrix}a&b\end{smallmatrix}`,String.raw`x'_{n}''`,String.raw`\text{taxa de $x$}`,String.raw`\mathrm{d}t`,String.raw`\left<x\middle|y\right>`,String.raw`\color{red}x`,String.raw`\colorbox{yellow}{x}`,String.raw`\fcolorbox{red}{yellow}{x}`,String.raw`\html{x}`,String.raw`\url{a}`,String.raw`\includegraphics{a.png}`,String.raw`\large x`,String.raw`\displaystyle\sum_a x`,String.raw`\limits`,String.raw`\sum\nolimits_a x`,String.raw`\dots\cdots\ldots`,String.raw`\not=`,String.raw`\ddot{\vec{x}}`,String.raw`\xleftarrow[a]{b}`,String.raw`\mathop{abc}\limits_x`,String.raw`\relax x`,String.raw`\expandafter x`,String.raw`\begin{bmatrix*}[r]1\end{bmatrix*}`,String.raw`\cfrac{1}{2}`,String.raw`\operatorname*{argmax}_x`,String.raw`\lvert x\rvert`,String.raw`\degree`,String.raw`25\,^\circ\mathrm{C}`];
/** What a page can receive and must not run or lose the policy for. */
export const HOSTILE = [String.raw`\href{javascript:alert(1)}{x}`, String.raw`\htmlStyle{color:red;background:url(https://example.com/a.png)}{x}`, String.raw`\htmlData{x="><img src=x onerror=alert(1)>}{y}`, String.raw`\text{<img src=x onerror=alert(1)>}`, String.raw`\htmlStyle{background:\75rl(https://example.com/b.png);--x:url(https://example.com/c.png)}{x}`, String.raw`\htmlStyle{width:1px} [data-csp]{display:none}{x}`, String.raw`\class{a" onclick="alert(1)}{x}`, String.raw`\cssId{a"><script>alert(1)</script>}{x}`, String.raw`\textcolor{red;}<style>*{display:none}</style>{x}`,
  String.raw`\frac{`, String.raw`}{`, String.raw`\begin{bmatrix}a&b`, String.raw`\left(x`, '{'.repeat(200) + 'x' + '}'.repeat(200), '\\'];

/** The equations of the simulators and of the texts of their pages. */
export async function siteEquations() {
  const files = execFileSync('git', ['ls-files', '*equations.js', '*locales.json'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  const found = new Set();
  for (const file of files) {
    const text = await readFile(root + file, 'utf8');
    if (file.endsWith('.js')) for (const [, latex] of text.matchAll(/String\.raw`([^`$]+)`/g)) found.add(latex);
    else for (const [, latex] of text.matchAll(/\$([^$\n"]+)\$/g)) found.add(JSON.parse(`"${latex}"`));
  }
  return [...found].filter(latex => /[\\^_=]/.test(latex));
}
