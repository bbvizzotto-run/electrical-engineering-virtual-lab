// The host side of an edit made by hand on the FastSim Canvas (docs/VISUAL-EDITOR.md, "Regras por domínio nas edições"):
// settleDiagram decides, this turns its answer into what the editor view expects from `settleEdit`.
import { settleDiagram } from './netlist-diagram.js';
import { isLayoutFailure } from '../editor/auto-layout.js';
import { EditorError } from '../editor/document.js?v=1.1.183';

/**
 * createSettleEdit({registry, tr, log, toState, settle?}) -> settleEdit({before, after, kind}) -> null | {state, message, refused?}
 * - null: the edit stays as it is;
 * - {state}: the wires were routed again, and `state` replaces the result of the edit;
 * - {state: null, refused: true}: the edit is taken back. That also holds when the check itself fails: an edit is never accepted by omission.
 *   A layout failure (no valid drawing, or an edit the document refuses: EditorError) and an unexpected error (a bug) have their own message; the technical detail goes to `log` and the console.
 * `settle` is settleDiagram (replaceable only by the tests).
 */
export function createSettleEdit({ registry, tr, log = () => {}, toState, settle = settleDiagram }) {
  return function settleEdit({ before, after, kind }) {
    // the whole check is inside one try: the call, the reading of its answer and the conversion of the new drawing. Whatever fails, the edit is taken back.
    const failed = (e) => {
      const refusal = isLayoutFailure(e) || e instanceof EditorError;   // a rule of the document or of the layout: the edit is refused; anything else is a bug
      const message = tr(refusal ? 'layout.settleFailed' : 'layout.settleError', { message: String(e?.message ?? e) });
      if (!refusal) console.error('settle', e);
      log(`${message}\n${e?.stack ?? ''}`.trim());
      return { state: null, refused: true, message };
    };
    try {
      const r = settle({ registry, before, after, reshaped: kind === 'wire' });
      if (r?.status === 'kept') return null;
      if (r?.status === 'rerouted') {
        const state = toState(r.document);
        if (!state || typeof state !== 'object') throw new TypeError('settle: the drawing routed again is not a state');
        return { state, message: tr('layout.rerouted') };
      }
      if (r?.status === 'refused') {
        const message = tr('layout.editRefused', { reasons: r.diagnostics.map((d) => tr(`layout.why.${d.code}`, d.params)).join(' ') });
        log(message);
        return { state: null, refused: true, message };
      }
      throw new TypeError(`settle: unexpected answer ${JSON.stringify(r?.status)}`);
    } catch (e) { return failed(e); }
  };
}
