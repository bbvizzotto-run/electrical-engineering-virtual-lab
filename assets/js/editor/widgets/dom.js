// Binds the widgets of the shared Canvas to the DOM: draws them (svg.js), and turns pointer, touch and keyboard events into commands (interaction.js).
// No engine and no domain: the host gives the widgets, their run state and callbacks. The same layer serves the harness page and, later, the editor view.
//
//   const layer = mountWidgetLayer({svg, group, container, tr, onCommand, onMove, onSelect, onBlocked});
//   layer.setWidgets([{id, type, params, x, y}]);  layer.setState(id, {value, series, pressed, enabled});  layer.setMode('edit' | 'interact');
//
// Edit mode: dragging a widget moves it (10 px grid; arrow keys move it too). Interact mode: dragging operates the control. onCommand receives
// {id, type, kind: 'level' | 'event', value}; a button sends {kind: 'event', value: 1} on press and {kind: 'event', value: 0} on release, each exactly once.
import {isScope, resolveWidgetParams, widgetType, initialValue, hasValue, sameValue, changedChannels, selectorOptions, selectorIndex} from './contract.js?v=1.1.183';
import {widgetSymbol} from './symbols.js?v=1.1.183';
import {widgetSvg} from './svg.js?v=1.1.183';
import {CANVAS_MODES, nextMode, hitPart, sliderValueAt, knobValueAt, xyValueAt, selectorPress, stepValue, keyCommand, parseTypedNumber, dragPosition} from './interaction.js?v=1.1.183';

const identity = (key) => key;

/** The toggle button Edit / Interact of the Canvas. `button` is an HTML button; `onChange(mode)` is called after each press. Returns {setMode, mode, repaint} (`repaint` after a change of language). */
export function mountModeToggle(button, {mode = 'edit', tr = identity, onChange = () => {}} = {}) {
  let current = CANVAS_MODES.includes(mode) ? mode : 'edit';
  const paint = () => {
    button.textContent = tr(current === 'edit' ? 'widget.mode.edit' : 'widget.mode.interact');
    button.setAttribute('aria-pressed', current === 'interact' ? 'true' : 'false');
    button.title = tr(current === 'edit' ? 'widget.mode.toInteract' : 'widget.mode.toEdit');
    button.dataset.mode = current;
  };
  button.addEventListener('click', () => { current = nextMode(current); paint(); onChange(current); });
  paint();
  return {repaint: paint, get mode() { return current; }, setMode(m) { if (CANVAS_MODES.includes(m) && m !== current) { current = m; paint(); onChange(current); } }};
}

export function mountWidgetLayer({svg, group, container, tr = identity, lang = 'en', onCommand = () => {}, onMove = () => {}, onSelect = () => {}, onBlocked = () => {}}) {
  let widgets = [], mode = 'edit', selected = null;
  const states = new Map(), levels = new Map(), cache = new Map();
  let drag = null, input = null;

  const find = (id) => widgets.find((w) => w.id === id);
  const stateOf = (w) => ({...states.get(w.id), value: levels.has(w.id) ? levels.get(w.id) : states.get(w.id)?.value});
  const symbolOf = (w) => { const s = widgetSymbol(w.type, w.params, stateOf(w), lang); cache.set(w.id, s); return s; };
  const isSource = (w) => widgetType(w.type).role === 'source';
  const enabledOf = (w) => !isSource(w) || states.get(w.id)?.enabled !== false;

  function labelOf(w, s) {
    const p = resolveWidgetParams(w.type, w.params), st = stateOf(w), name = p.label || tr(`widget.type.${w.type}`);
    if (w.type === 'selector') { const list = selectorOptions(p); return `${name}: ${list[selectorIndex(list, valueOf(w))].label}`; }
    if (w.type === 'xy') { const v = valueOf(w); return `${name}: x ${v.x}, y ${v.y}`; }
    const v = Number.isFinite(st.value) ? String(Math.round(st.value * 1e6) / 1e6) : '—';
    return isScope(w.type) ? name : `${name}: ${v}${p.unit ? ` ${p.unit}` : ''}`;
  }
  function attrsOf(w, s) {
    const p = resolveWidgetParams(w.type, w.params), st = stateOf(w), a = {'data-widget-id': w.id, tabindex: '0', 'aria-label': labelOf(w, s)};
    const dis = !enabledOf(w);
    if (dis) a['aria-disabled'] = 'true';
    if (w.id === selected && mode === 'edit') a['data-selected'] = 'true';
    switch (w.type) {
      case 'knob': Object.assign(a, {role: 'slider', 'aria-valuemin': p.min, 'aria-valuemax': p.max, 'aria-valuenow': valueOf(w)}); break;
      case 'selector': { const list = selectorOptions(p), i = selectorIndex(list, valueOf(w)); Object.assign(a, {role: 'spinbutton', 'aria-valuemin': 1, 'aria-valuemax': list.length, 'aria-valuenow': i + 1, 'aria-valuetext': list[i].label}); break; }
      case 'slider': Object.assign(a, {role: 'slider', 'aria-valuemin': p.min, 'aria-valuemax': p.max, 'aria-valuenow': st.value, 'aria-orientation': p.orientation}); break;
      case 'numeric': Object.assign(a, {role: 'spinbutton', 'aria-valuemin': p.min, 'aria-valuemax': p.max, 'aria-valuenow': st.value}); break;
      case 'xy': a.role = 'group'; break;
      case 'switch': Object.assign(a, {role: 'switch', 'aria-checked': st.value >= 0.5 ? 'true' : 'false'}); break;
      case 'button': Object.assign(a, {role: 'button', 'aria-pressed': st.pressed ? 'true' : 'false'}); break;
      default: a.role = 'img';
    }
    if (mode === 'edit') { a['aria-roledescription'] = tr('widget.editing'); }
    return a;
  }

  function render() {
    const focusId = group.ownerDocument.activeElement?.closest?.('[data-widget-id]')?.getAttribute('data-widget-id');
    group.innerHTML = widgets.map((w) => widgetSvg(symbolOf(w), {x: w.x, y: w.y, attrs: attrsOf(w)})).join('');
    group.dataset.mode = mode;
    if (focusId) group.querySelector(`[data-widget-id="${CSS.escape(focusId)}"]`)?.focus({preventScroll: true});
  }

  const local = (ev, w) => {
    const m = svg.getScreenCTM();
    if (!m) return {x: 0, y: 0};
    const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
    return {x: q.x - w.x, y: q.y - w.y};
  };
  const widgetOf = (target) => { const el = target.closest?.('[data-widget-id]'); return el ? find(el.getAttribute('data-widget-id')) : null; };

  function level(w, value) {
    if (levels.has(w.id) && sameValue(w.type, levels.get(w.id), value)) return;
    const channels = w.type === 'xy' ? {channels: changedChannels(w.id, stateOf(w).value, value)} : {};
    levels.set(w.id, value);
    onCommand({id: w.id, type: w.type, kind: 'level', value, ...channels});
    render();
  }
  function press(w, down) {
    const st = states.get(w.id) ?? {};
    if (!!st.pressed === down) return;
    states.set(w.id, {...st, pressed: down});
    onCommand({id: w.id, type: w.type, kind: 'event', value: down ? 1 : 0});
    render();
  }
  const valueOf = (w) => { const st = stateOf(w); return hasValue(w.type, st.value) ? st.value : initialValue(w.type, w.params); };

  function closeInput() { const el = input; input = null; el?.remove(); }   // `input` is cleared first: removing the field fires a blur that calls back here
  function openInput(w) {
    if (!container || input) return;
    const s = cache.get(w.id) ?? symbolOf(w), f = s.parts.field, m = svg.getScreenCTM(), host = container.getBoundingClientRect();
    const tl = new DOMPoint(w.x + f.x, w.y + f.y).matrixTransform(m), br = new DOMPoint(w.x + f.x + f.w, w.y + f.y + f.h).matrixTransform(m);
    input = container.ownerDocument.createElement('input');
    input.className = 'eevl-widget-input';
    input.type = 'text'; input.inputMode = 'decimal'; input.value = String(valueOf(w));   // decimal point in every language (docs/I18N.md); typing accepts . or ,
    input.setAttribute('aria-label', tr('widget.typeValue'));
    Object.assign(input.style, {position: 'absolute', left: `${tl.x - host.left + container.scrollLeft}px`, top: `${tl.y - host.top + container.scrollTop}px`, width: `${br.x - tl.x}px`, height: `${br.y - tl.y}px`});
    const done = (commit) => {
      if (!input) return;
      if (commit) {
        const r = parseTypedNumber(input.value, w.params);
        if (!r.ok) { input.setAttribute('aria-invalid', 'true'); input.title = tr(`widget.err.typed.${r.reason}`); onBlocked({id: w.id, reason: `typed-${r.reason}`}); return; }
        level(w, r.value);
      }
      closeInput();
      group.querySelector(`[data-widget-id="${CSS.escape(w.id)}"]`)?.focus({preventScroll: true});
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } e.stopPropagation(); });
    input.addEventListener('blur', () => done(false));
    container.append(input); input.focus(); input.select();
  }

  function onPointerDown(ev) {
    const w = widgetOf(ev.target);
    if (!w) { if (mode === 'edit') { selected = null; onSelect(null); render(); } return; }
    if (mode === 'edit') {
      selected = w.id; onSelect(w.id);
      drag = {id: w.id, sx: ev.clientX, sy: ev.clientY, start: {x: w.x, y: w.y}, scale: svg.getScreenCTM()?.a || 1, moved: false};
      group.setPointerCapture?.(ev.pointerId); ev.preventDefault(); render();
      return;
    }
    if (!isSource(w)) return;
    if (!enabledOf(w)) { onBlocked({id: w.id, reason: 'disabled'}); return; }
    const s = cache.get(w.id) ?? symbolOf(w), pt = local(ev, w);
    if (w.type === 'slider') { drag = {id: w.id, slider: true}; group.setPointerCapture?.(ev.pointerId); level(w, sliderValueAt(w.params, s.parts.track, pt)); ev.preventDefault(); }
    else if (w.type === 'xy') { if (hitPart(s, pt)) { drag = {id: w.id, xy: true}; group.setPointerCapture?.(ev.pointerId); level(w, xyValueAt(w.params, s.parts.pad, pt)); } ev.preventDefault(); }
    else if (w.type === 'knob') { drag = {id: w.id, knob: {...pt, value: valueOf(w)}}; group.setPointerCapture?.(ev.pointerId); ev.preventDefault(); }
    else if (w.type === 'selector') { const v = selectorPress(w.params, valueOf(w), hitPart(s, pt)); if (v !== null) level(w, v); ev.preventDefault(); }
    else if (w.type === 'switch') { level(w, valueOf(w) >= 0.5 ? 0 : 1); ev.preventDefault(); }
    else if (w.type === 'button') { drag = {id: w.id, button: true}; group.setPointerCapture?.(ev.pointerId); press(w, true); ev.preventDefault(); }
    else if (w.type === 'numeric') {
      const part = hitPart(s, pt);
      if (part === 'minus') level(w, stepValue(w.params, valueOf(w), -1));
      else if (part === 'plus') level(w, stepValue(w.params, valueOf(w), +1));
      else if (part === 'field') openInput(w);
      ev.preventDefault();
    }
  }
  function onPointerMove(ev) {
    if (!drag) return;
    const w = find(drag.id); if (!w) return;
    if (drag.slider) { level(w, sliderValueAt(w.params, (cache.get(w.id) ?? symbolOf(w)).parts.track, local(ev, w))); return; }
    if (drag.xy) { level(w, xyValueAt(w.params, (cache.get(w.id) ?? symbolOf(w)).parts.pad, local(ev, w))); return; }
    if (drag.knob) { level(w, knobValueAt(w.params, drag.knob, local(ev, w))); return; }
    if (drag.button) return;
    const dx = (ev.clientX - drag.sx) / drag.scale, dy = (ev.clientY - drag.sy) / drag.scale, pos = dragPosition(drag.start, dx, dy);
    if (pos.x !== w.x || pos.y !== w.y) { w.x = pos.x; w.y = pos.y; drag.moved = true; onMove(w.id, pos.x, pos.y); render(); }
  }
  function onPointerUp(ev) {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.button) { const w = find(d.id); if (w) press(w, false); }
    group.releasePointerCapture?.(ev.pointerId);
  }
  function onKeyDown(ev) {
    const w = widgetOf(ev.target); if (!w || ev.target.closest('input')) return;
    if (mode === 'edit') {
      const d = {ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10]}[ev.key];
      if (d) { w.x += d[0]; w.y += d[1]; onMove(w.id, w.x, w.y); render(); ev.preventDefault(); }
      else if (ev.key === 'Enter' || ev.key === ' ') { selected = w.id; onSelect(w.id); render(); ev.preventDefault(); }
      return;
    }
    if (!isSource(w)) return;
    if (!enabledOf(w)) { if (ev.key === 'Enter' || ev.key === ' ') onBlocked({id: w.id, reason: 'disabled'}); return; }
    if (w.type === 'numeric' && ev.key === 'Enter') { openInput(w); ev.preventDefault(); return; }
    if (ev.repeat && w.type === 'button') { ev.preventDefault(); return; }
    const c = keyCommand(w.type, w.params, valueOf(w), ev.key);
    if (!c) return;
    ev.preventDefault();
    if (c.value !== undefined) level(w, c.value); else if (c.toggle) level(w, valueOf(w) >= 0.5 ? 0 : 1); else if (c.press) press(w, true);
  }
  function onKeyUp(ev) {
    const w = widgetOf(ev.target);
    if (mode !== 'interact' || !w || w.type !== 'button' || !enabledOf(w)) return;
    if (keyCommand('button', w.params, 0, ev.key, {up: true})?.release) { ev.preventDefault(); press(w, false); }
  }
  function onFocusOut(ev) {   // a button never stays pressed after losing the focus
    const w = widgetOf(ev.target);
    if (w && w.type === 'button' && states.get(w.id)?.pressed && !drag) press(w, false);
  }

  group.addEventListener('pointerdown', onPointerDown);
  group.addEventListener('pointermove', onPointerMove);
  group.addEventListener('pointerup', onPointerUp);
  group.addEventListener('pointercancel', onPointerUp);
  group.addEventListener('lostpointercapture', onPointerUp);
  group.addEventListener('keydown', onKeyDown);
  group.addEventListener('keyup', onKeyUp);
  group.addEventListener('focusout', onFocusOut);
  group.style.touchAction = 'none';

  return {
    setWidgets(list) { widgets = list.map((w) => ({...w})); render(); },
    setState(id, st) {
      states.set(id, {...states.get(id), ...st});
      if ('value' in st) levels.delete(id);   // the engine's value replaces the one shown from the last command
      render();
    },
    /** Back to the initial values of the Inspector: forgets every commanded value and every run state (a restart). */
    reset() { levels.clear(); states.clear(); render(); },
    setMode(m) { if (CANVAS_MODES.includes(m)) { mode = m; closeInput(); drag = null; render(); } },
    get mode() { return mode; },
    get widgets() { return widgets.map((w) => ({...w})); },
    render,
    destroy() { closeInput(); group.innerHTML = ''; },
  };
}
