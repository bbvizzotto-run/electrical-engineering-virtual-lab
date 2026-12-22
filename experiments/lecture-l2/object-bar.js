import { lectureObjectOrder } from '../../assets/js/lecture/templates.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';

/** Actions of the selected object, beside it. */
export function createObjectBar({ workspace, frame, label, onDuplicate, onMove, onRemove }) {
  const bar = makeElement('div', 'object-bar');
  bar.setAttribute('role', 'toolbar');
  bar.hidden = true;
  frame.append(bar);
  let target = null;
  const actions = {
    duplicate: { icon: 'duplicate', run: onDuplicate, keys: 'Ctrl+D' },
    back: { run: () => onMove(-1) },
    forward: { run: () => onMove(1) },
    remove: { icon: 'trash', run: onRemove, keys: 'Delete' },
  };
  for (const [name, action] of Object.entries(actions)) {
    action.button = makeElement('button');
    action.button.type = 'button';
    action.button.dataset.action = name;
    action.button.addEventListener('click', event => { event.stopPropagation(); action.run(); });
    bar.append(action.button);
  }
  const dress = (name, icon, key) => {
    const { button, keys } = actions[name];
    button.replaceChildren(strokeIcon(icon, { className: 'tool-icon' }));
    button.setAttribute('aria-label', label(key));
    button.title = keys ? `${label(key)} (${keys})` : label(key);
  };

  function place() {
    const element = target && frame.querySelector(`[data-object="${target}"]`);
    bar.hidden = !element;
    if (!element) return;
    const [box, origin, view] = [element, frame, workspace].map(item => item.getBoundingClientRect());
    const { offsetWidth: width, offsetHeight: height } = bar;
    // The handles stay free: above the object on the right, and at its lower corner.
    const grip = Math.max(0, ...Array.from(element.querySelectorAll('.grip'), item => item.getBoundingClientRect().height));
    const gap = box.width < width + grip + 12 ? grip + 8 : 7;
    const above = box.top - gap - height;
    const below = box.bottom + grip / 2 + 7;
    const top = above >= view.top + 2 ? above : below + height <= view.bottom - 2 ? below : Math.max(view.top, box.top) + 6;
    const left = Math.max(view.left + 4, Math.min(box.left, view.right - width - 20));
    bar.style.setProperty('left', `${left - origin.left}px`);
    bar.style.setProperty('top', `${top - origin.top}px`);
  }
  workspace.addEventListener('scroll', place, { passive: true });
  new ResizeObserver(place).observe(frame);
  // Out of the way while the object moves.
  frame.addEventListener('pointerdown', event => { if (event.target.closest('.grip')) bar.dataset.away = ''; });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { delete bar.dataset.away; place(); });

  return {
    place,
    show(slide, id) {
      target = slide.objects.some(object => object.id === id) ? id : null;
      if (target) {
        const { layered, back, forward } = lectureObjectOrder(slide, id);
        bar.setAttribute('aria-label', label('object-actions'));
        dress('duplicate', 'duplicate', 'duplicate');
        dress('back', layered ? 'layer-back' : 'chevron-up', layered ? 'send-back' : 'move-up');
        dress('forward', layered ? 'layer-front' : 'chevron-down', layered ? 'bring-front' : 'move-down');
        dress('remove', 'trash', 'delete');
        actions.back.button.disabled = !back;
        actions.forward.button.disabled = !forward;
      }
      place();
    },
    focus(name) { (actions[name].button.disabled ? actions.duplicate : actions[name]).button.focus(); },
  };
}
