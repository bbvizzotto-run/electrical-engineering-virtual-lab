// Language-independent LaTeX, rendered locally with KaTeX. Headings and
// explanations live in locales.json.
export const equations = [
  {
    heading: 'eqSession', text: 'eqSessionText', latex: [
      String.raw`\int_{t_k}^{t_k + d_k} c(t)\,dt = R_k\,\tau,\qquad B \leftarrow \max(B - d_k, 0) + \tau,\qquad T_{\mathrm{rb}} \mathrel{+}= \max(d_k - B, 0)`,
      String.raw`w_k = \max\big(0,\; B - (B_{\max} - \tau)\big)`
    ]
  },
  {
    heading: 'eqThroughput', text: 'eqThroughputText', latex: [
      String.raw`\hat{C}_k = \frac{5}{\sum_{j=k-5}^{k-1} 1/C_j},\qquad C_j = \frac{R_j\tau}{d_j},\qquad R_k = \max\{R_m : R_m \le \tfrac{9}{10}\,\hat{C}_k\}`
    ]
  },
  {
    heading: 'eqBba', text: 'eqBbaText', latex: [
      String.raw`f(B) = \begin{cases} R_{\min}, & B \le r \\ R_{\min} + \dfrac{B - r}{c}\,(R_{\max} - R_{\min}), & r < B < r + c \\ R_{\max}, & B \ge r + c \end{cases}\qquad r = \tfrac{1}{5} B_{\max},\; c = \tfrac{3}{5} B_{\max}`
    ]
  },
  {
    heading: 'eqBola', text: 'eqBolaText', latex: [
      String.raw`u_m = \ln\frac{R_m}{R_1} + 1,\quad \gamma p = \frac{u_M - 1}{B_{\max}/B_{\min} - 1},\quad V = \frac{B_{\min}}{\gamma p},\quad m^\star = \arg\max_m \frac{V\,(u_m + \gamma p) - B}{R_m}`
    ]
  },
  {
    heading: 'eqQoe', text: 'eqQoeText', latex: [
      String.raw`\mathrm{QoE} = \sum_{k=1}^{N} q(R_k) - \lambda \sum_{k=1}^{N-1} \big|q(R_{k+1}) - q(R_k)\big| - \mu\,T_{\mathrm{rb}} - \mu_s\,T_{\mathrm{st}}`
    ]
  }
];
