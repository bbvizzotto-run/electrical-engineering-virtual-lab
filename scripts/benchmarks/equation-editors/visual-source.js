// Which equations the visual field can change without losing part of the LaTeX. MathLive writes again the whole equation after an edit:
// E_b becomes E_{b}, which is the same, but the definition of \def, \bm or the environment equation are gone.
// Instead of a list of commands, an edit is tried and undone in a field that nobody sees, and what it wrote is compared.

/** Braces, spaces and z' as z^{\prime} are what a rewriting may change. A text may be written with other letters and draw the same: it stays only in LaTeX. */
const bare = latex => latex.replace(/[\s{}]/g, '').replace(/\^\\prime(?![a-zA-Z])/g, "'");
export const sameEquation = (latex, rewritten) => bare(latex) === bare(rewritten);

/** A comment and the text of \verb do not survive, and the comparison alone would not see all of their changes. */
const LITERAL = /(?:^|[^\\])(?:\\\\)*%|\\verb(?![a-zA-Z])/;

/** The comparison does not see braces, so an unfinished \frac{ would be completed without notice. */
function balanced(latex) {
  let depth = 0;
  for (const [sign] of latex.matchAll(/\\[\s\S]|[{}]/g)) {
    if (sign === '{') depth++; else if (sign === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/** Above 128 levels MathLive throws in the middle of the change, and that field does not take letters any more, even with another equation. It must
 *  not see one of these at all. Every level that it counts opens with one of these signs. */
export const tooDeep = latex => {
  let depth = 0, most = 0;
  for (const [sign] of latex.matchAll(/\\(?:begin|left|end|right)(?![a-zA-Z])|\\[\s\S]|[{}]/g)) {
    if (/^(?:\{|\\begin|\\left)$/.test(sign)) most = Math.max(most, ++depth); else if (/^(?:\}|\\end|\\right)$/.test(sign)) depth--;
  }
  return most > 60;
};

/** `trial` is a math-field in the page, out of sight. */
export function visualEditable(trial, latex) {
  if (LITERAL.test(latex) || !balanced(latex) || tooDeep(latex)) return false;
  try {
    trial.value = latex;
    if (!sameEquation(latex, trial.value)) return false;
    trial.executeCommand('moveToMathfieldEnd');
    trial.executeCommand(['insert', 'x']);
    trial.executeCommand('deleteBackward');
    return sameEquation(latex, trial.value);
  } catch { return false; } finally { try { trial.value = ''; } catch { /* It stays with what it has. */ } }
}
