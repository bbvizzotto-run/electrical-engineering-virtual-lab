// Language-independent LaTeX, rendered locally with KaTeX. Headings and
// explanations live in locales.json (keys eqDct, eqQuant, eqEntropy, eqDistortion).
export const equations = [
  {
    heading: 'eqDct', text: 'eqDctText', latex: [
      String.raw`X_{uv} = \sum_{m=0}^{7}\sum_{n=0}^{7} a_u a_v\, (x_{mn} - 128) \cos\frac{(2m+1)u\pi}{16} \cos\frac{(2n+1)v\pi}{16},\qquad a_0 = \sqrt{\tfrac{1}{8}},\; a_{k>0} = \sqrt{\tfrac{2}{8}}`,
      String.raw`\mathbf{X} = \mathbf{A}\,(\mathbf{x} - 128)\,\mathbf{A}^{\mathsf{T}},\qquad \mathbf{A}\mathbf{A}^{\mathsf{T}} = \mathbf{I}\;\Rightarrow\; \textstyle\sum x^2 = \sum X^2`
    ]
  },
  {
    heading: 'eqQuant', text: 'eqQuantText', latex: [
      String.raw`q_{uv} = \operatorname{round}\!\left(\frac{X_{uv}}{\Delta_{uv}}\right),\qquad \hat{X}_{uv} = q_{uv}\,\Delta_{uv},\qquad \hat{\mathbf{x}} = \mathbf{A}^{\mathsf{T}} \hat{\mathbf{X}} \mathbf{A} + 128`,
      String.raw`\Delta_{uv} = \operatorname{clip}\!\left(\left\lfloor \frac{S\,T_{uv} + 50}{100} \right\rfloor, 1, 255\right),\qquad S = \begin{cases} 5000/Q, & Q < 50 \\ 200 - 2Q, & Q \ge 50 \end{cases}`
    ]
  },
  {
    heading: 'eqEntropy', text: 'eqEntropyText', latex: [
      String.raw`\text{DC: } d_b = q^{(b)}_{00} - q^{(b-1)}_{00},\qquad \text{AC: } (r, s),\; s = \lceil \log_2(|q| + 1) \rceil`,
      String.raw`B \approx \sum_{k} \ell_{\mathrm{H}}(\sigma_k) + \sum_{k} s_k,\qquad R = \frac{B}{W H}`
    ]
  },
  {
    heading: 'eqDistortion', text: 'eqDistortionText', latex: [
      String.raw`\mathrm{MSE} = \frac{1}{WH}\sum_{i,j}\big(x_{ij} - \hat{x}_{ij}\big)^2,\qquad \mathrm{PSNR} = 10\log_{10}\frac{255^2}{\mathrm{MSE}}\ \mathrm{dB}`
    ]
  }
];
