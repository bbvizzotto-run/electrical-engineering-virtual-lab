// Interaction with the faces of command widgets that a workspace draws itself (FastSim): pointer, touch and keyboard become commands.
// No engine and no domain: the host says which faces are widgets (`widgetOf`), whether the Canvas is in Interact mode and whether the commands are
// enabled (a live run that is not paused), and receives {id, type, kind: 'level' | 'event', value} (the XY control has a value {x, y} and also gives
// `channels`, [{id, value}] of the axes that changed, to be sent together). The same rules as the standalone layer (dom.js,
// interaction.js): a button sends one event on press and one on release, exactly once each; a level is sent only when the value changes.
//
// `onCommit({id, type, value})` comes once at the end of a gesture that changed a level (the release of a drag; at once for a press, a key or a typed number): for a
// host that only applies the final value, such as an analysis that runs in batch.
//
//   const ctl = attachFaceController({root, container, runState, widgetOf, mode, enabled, onCommand, onBlocked, tr, lang});
//
// In Edit mode the controller does nothing (the workspace selects and moves the widget as any component). A face is `[data-widget-face="<id>"]`.
import {isScope, widgetType, initialValue, hasValue, sameValue, changedChannels} from './contract.js?v=1.1.183';
import {widgetSymbol} from './symbols.js?v=1.1.183';
import {hitPart, sliderValueAt, knobValueAt, xyValueAt, selectorPress, stepValue, keyCommand, parseTypedNumber} from './interaction.js?v=1.1.183';

const identity = (key) => key;
const FACE = '[data-widget-face]';

export function attachFaceController({root, container = null, runState, widgetOf, mode = () => 'edit', enabled = () => false, onCommand = () => {}, onCommit = () => {}, onBlocked = () => {}, onHold = () => {}, tr = identity, lang = () => 'en'}) {
  let drag = null, input = null;
  const faceOf = (target) => target?.closest?.(FACE) ?? null;
  /** The face under a pointer: by target, else by geometry (a workspace may draw hit areas above the symbols, so the target is its overlay). The last drawn wins. */
  const faceAt = (ev) => {
    const direct = faceOf(ev.target);
    if (direct) return direct;
    let hit = null;
    for (const f of root.querySelectorAll(FACE)) { const r = f.getBoundingClientRect(); if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) hit = f; }
    return hit;
  };
  /** The command widget of a face: {id, type, params} of the shared contract, or null (a visualization widget, or not a widget). */
  const cmdOf = (face) => {
    if (!face) return null;
    const id = face.getAttribute('data-widget-face'), w = widgetOf(id);
    return w && widgetType(w.type)?.role === 'source' ? {id, type: w.type, params: w.params, disabled: !!w.disabled, face} : null;
  };
  /** The scope of a face, when it is in a run: its only control is the button that holds the screen (`onHold`), which works also with the run paused. */
  const scopeOf = (face) => { const id = face?.getAttribute('data-widget-face'), w = id && widgetOf(id); return isScope(w?.type) && runState.get(id)?.live ? {id, type: w.type, params: w.params} : null; };
  const interactive = () => mode() === 'interact';
  const stateOf = (w) => runState.get(w.id) ?? {};
  const valueOf = (w) => { const v = stateOf(w).value; return hasValue(w.type, v) ? v : initialValue(w.type, w.params); };
  const symbolOf = (w) => widgetSymbol(w.type, w.params, {...stateOf(w), enabled: enabled()}, lang());
  /** The face of a widget as it is drawn NOW: the workspace may draw the component again in the middle of a gesture, and a node out of the page has no place on the screen. */
  const liveFace = (w) => (w.face.isConnected ? w.face : (w.face = root.querySelector(`[data-widget-face="${CSS.escape(w.id)}"]`)));
  const local = (ev, face) => {
    const m = face?.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return {x: q.x, y: q.y};
  };
  const merge = (w, patch) => runState.setMany({[w.id]: {...stateOf(w), ...patch}});

  function level(w, value) {
    if (sameValue(w.type, stateOf(w).value, value)) return;
    const channels = w.type === 'xy' ? {channels: changedChannels(w.id, stateOf(w).value, value)} : {};
    merge(w, {value});
    onCommand({id: w.id, type: w.type, kind: 'level', value, ...channels});
    if (drag) drag.changed = true; else onCommit({id: w.id, type: w.type, value});
  }
  function press(w, down) {
    if (!!stateOf(w).pressed === down) return;
    merge(w, {pressed: down});
    onCommand({id: w.id, type: w.type, kind: 'event', value: down ? 1 : 0});
  }
  const blocked = (w, reason) => onBlocked({id: w.id, reason});

  function closeInput() { const el = input; input = null; el?.remove(); }   // `input` is cleared first: removing the field fires a blur that calls back here
  function openInput(w) {
    if (!container || input) return;
    const s = symbolOf(w), f = s.parts.field, m = w.face.getScreenCTM(), host = container.getBoundingClientRect();
    if (!f || !m) return;
    const tl = new DOMPoint(f.x, f.y).matrixTransform(m), br = new DOMPoint(f.x + f.w, f.y + f.h).matrixTransform(m);
    input = container.ownerDocument.createElement('input');
    input.className = 'eevl-widget-input';
    input.type = 'text'; input.inputMode = 'decimal'; input.value = String(valueOf(w));   // decimal point in every language (docs/I18N.md); typing accepts . or ,
    input.setAttribute('aria-label', tr('widget.typeValue'));
    Object.assign(input.style, {position: 'absolute', left: `${Math.min(tl.x, br.x) - host.left + container.scrollLeft}px`, top: `${Math.min(tl.y, br.y) - host.top + container.scrollTop}px`,
      width: `${Math.abs(br.x - tl.x)}px`, height: `${Math.abs(br.y - tl.y)}px`});
    const done = (commit) => {
      if (!input) return;
      if (commit) {
        const r = parseTypedNumber(input.value, w.params);
        if (!r.ok) { input.setAttribute('aria-invalid', 'true'); input.title = tr(`widget.err.typed.${r.reason}`); onBlocked({id: w.id, reason: `typed-${r.reason}`}); return; }
        level(w, r.value);
      }
      closeInput();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } e.stopPropagation(); });
    input.addEventListener('blur', () => done(false));
    container.append(input); input.focus(); input.select();
  }

  function onPointerDown(ev) {
    if (!interactive()) return;
    const at = faceAt(ev), sc = scopeOf(at);
    if (sc && hitPart(symbolOf(sc), local(ev, at)) === 'hold') { ev.stopPropagation(); ev.preventDefault(); onHold({id: sc.id}); return; }
    const w = cmdOf(at);
    if (!w) return;
    ev.stopPropagation(); ev.preventDefault();   // the workspace does not select, move or wire the widget while it is operated
    if (w.disabled) { blocked(w, 'component-disabled'); return; }
    if (!enabled()) { blocked(w, 'disabled'); return; }
    const s = symbolOf(w), pt = local(ev, w.face);
    if (!pt) return;
    if (w.type === 'slider') { drag = {id: w.id, slider: true, w}; root.setPointerCapture?.(ev.pointerId); level(w, sliderValueAt(w.params, s.parts.track, pt)); }
    else if (w.type === 'xy') { if (hitPart(s, pt)) { drag = {id: w.id, xy: true, w}; root.setPointerCapture?.(ev.pointerId); level(w, xyValueAt(w.params, s.parts.pad, pt)); } }
    else if (w.type === 'knob') { drag = {id: w.id, knob: {...pt, value: valueOf(w)}, w}; root.setPointerCapture?.(ev.pointerId); }
    else if (w.type === 'selector') { const v = selectorPress(w.params, valueOf(w), hitPart(s, pt)); if (v !== null) level(w, v); }
    else if (w.type === 'switch') level(w, valueOf(w) >= 0.5 ? 0 : 1);
    else if (w.type === 'button') { drag = {id: w.id, button: true, w}; root.setPointerCapture?.(ev.pointerId); press(w, true); }
    else if (w.type === 'numeric') {
      const part = hitPart(s, pt);
      if (part === 'minus') level(w, stepValue(w.params, valueOf(w), -1));
      else if (part === 'plus') level(w, stepValue(w.params, valueOf(w), +1));
      else if (part === 'field') openInput(w);
    }
  }
  function onPointerMove(ev) {
    if (!drag?.slider && !drag?.knob && !drag?.xy) return;
    if (!enabled()) return;
    ev.stopPropagation();
    const at = local(ev, liveFace(drag.w));
    if (!at) return;
    if (drag.xy) { level(drag.w, xyValueAt(drag.w.params, symbolOf(drag.w).parts.pad, at)); return; }
    if (drag.knob) { level(drag.w, knobValueAt(drag.w.params, drag.knob, at)); return; }
    level(drag.w, sliderValueAt(drag.w.params, symbolOf(drag.w).parts.track, at));
  }
  function onPointerUp(ev) {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.button) press(d.w, false);   // a button is always released, even if the commands were disabled in the meantime
    root.releasePointerCapture?.(ev.pointerId);
    if (d.changed) onCommit({id: d.id, type: d.w.type, value: valueOf(d.w)});
  }
  function onKeyDown(ev) {
    if (!interactive() || ev.target.closest?.('input')) return;
    const sc = scopeOf(faceOf(ev.target));
    if (sc && (ev.key === 'Enter' || ev.key === ' ')) { ev.stopPropagation(); ev.preventDefault(); if (!ev.repeat) onHold({id: sc.id}); return; }
    const w = cmdOf(faceOf(ev.target));
    if (!w) return;
    if (w.disabled || !enabled()) { if (ev.key === 'Enter' || ev.key === ' ') { ev.stopPropagation(); blocked(w, w.disabled ? 'component-disabled' : 'disabled'); } return; }
    if (w.type === 'numeric' && ev.key === 'Enter') { ev.stopPropagation(); ev.preventDefault(); openInput(w); return; }
    if (ev.repeat && w.type === 'button') { ev.stopPropagation(); ev.preventDefault(); return; }
    const c = keyCommand(w.type, w.params, valueOf(w), ev.key);
    if (!c) return;
    ev.stopPropagation(); ev.preventDefault();
    if (c.value !== undefined) level(w, c.value); else if (c.toggle) level(w, valueOf(w) >= 0.5 ? 0 : 1); else if (c.press) press(w, true);
  }
  function onKeyUp(ev) {
    if (!interactive()) return;
    const w = cmdOf(faceOf(ev.target));
    if (!w || w.type !== 'button') return;
    if (keyCommand('button', w.params, 0, ev.key, {up: true})?.release) { ev.stopPropagation(); ev.preventDefault(); press(w, false); }
  }
  function onFocusOut(ev) {   // a button never stays pressed after losing the focus
    const w = cmdOf(faceOf(ev.target));
    if (w && w.type === 'button' && stateOf(w).pressed && !drag) press(w, false);
  }

  // capture phase: the controller sees the event before the workspace's own handlers, and stops it only on a command widget in Interact mode
  const on = (type, fn) => root.addEventListener(type, fn, true);
  on('pointerdown', onPointerDown); on('pointermove', onPointerMove); on('pointerup', onPointerUp); on('pointercancel', onPointerUp);
  on('keydown', onKeyDown); on('keyup', onKeyUp); on('focusout', onFocusOut);

  return {
    /** Release everything held: a pressed button is released (an event), an open field is closed. Call when the commands end (pause, stop, restart). */
    releaseAll() {
      closeInput(); drag = null;
      for (const face of root.querySelectorAll(FACE)) { const w = cmdOf(face); if (w && w.type === 'button' && stateOf(w).pressed) press(w, false); }
    },
    closeInput,
  };
}
