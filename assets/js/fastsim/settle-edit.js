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
    let r;
    try { r = settle({ registry, before, after, reshaped: kind === 'wire' }); }
    catch (e) {
      const message = tr(isLayoutFailure(e) || e instanceof EditorError ? 'layout.settleFailed' : 'layout.settleError', { message: String(e?.message ?? e) });
      console.error('settle', e);
      log(`${message}\n${e?.stack ?? ''}`.trim());
      return { state: null, refused: true, message };
    }
    if (r.status === 'kept') return null;
    if (r.status === 'rerouted') return { state: toState(r.document), message: tr('layout.rerouted') };
    const message = tr('layout.editRefused', { reasons: r.diagnostics.map((d) => tr(`layout.why.${d.code}`, d.params)).join(' ') });
    log(message);
    return { state: null, refused: true, message };
  };
}
