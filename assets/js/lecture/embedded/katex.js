// KaTeX of an application inside the file of the lesson: the equations come drawn, as the ones of the lesson, without the library and its fonts.
import {escapeHtml} from '../../util.js?v=1.1.183';
import {equations, outlines} from './data.js';

export default {
  renderToString(latex, {displayMode = false} = {}) {
    const drawing = equations[`${displayMode ? 'display' : 'inline'} ${latex}`];
    // The outlines of the letters are kept once for all the equations.
    return drawing ? drawing.replace(/ d="(\d+)"/g, (_all, index) => ` d="${outlines[index]}"`) : `<code class="lesson-equation-missing">${escapeHtml(latex)}</code>`;
  },
};
