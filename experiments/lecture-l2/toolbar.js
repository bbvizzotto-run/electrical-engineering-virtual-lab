import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';

const get = id => document.getElementById(id);

/** Buttons of the editor: icon and name side by side, menus, and the panels of slides and properties. */
export function createToolbar({ onLayout }) {
  const bar = get('topbar');
  for (const button of document.querySelectorAll('[data-icon]')) button.prepend(strokeIcon(button.dataset.icon, { className: 'tool-icon' }));

  const compact = matchMedia('(max-width: 900px)');
  const panels = { rail: get('rail'), inspector: get('inspector') };

  function showPanel(name, visible) {
    panels[name].hidden = !visible;
    get(`toggle-${name}`).setAttribute('aria-pressed', String(visible));
    // Two open panels would leave no room for the slide.
    if (visible && compact.matches) for (const other of Object.keys(panels)) if (other !== name) showPanel(other, false);
    onLayout();
  }

  function closeMenus(except) {
    for (const button of bar.querySelectorAll('[aria-expanded="true"]')) if (button !== except) button.setAttribute('aria-expanded', 'false');
  }

  function arrange() {
    closeMenus();
    for (const name of Object.keys(panels)) showPanel(name, !compact.matches);
  }

  for (const button of bar.querySelectorAll('[data-menu-button]')) button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    closeMenus();
    button.setAttribute('aria-expanded', String(open));
    if (open) button.nextElementSibling.querySelector('button:not(:disabled)')?.focus();
  });
  for (const menu of bar.querySelectorAll('.tool-items')) menu.addEventListener('click', event => {
    if (event.target.closest('button')) closeMenus();
  });
  document.addEventListener('pointerdown', event => { if (!event.target.closest?.('.tool-menu')) closeMenus(); });
  document.addEventListener('focusin', event => closeMenus(event.target.closest?.('.tool-menu')?.querySelector('[data-menu-button]')));
  bar.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const opened = bar.querySelector('[aria-expanded="true"]');
    closeMenus();
    opened?.focus();
    // Also hides the tip that is covering something, until the next button.
    bar.dataset.quiet = '';
  });
  for (const type of ['pointerover', 'focusin']) bar.addEventListener(type, event => { if (event.target.closest('button')) delete bar.dataset.quiet; });

  for (const name of Object.keys(panels)) get(`toggle-${name}`).addEventListener('click', () => showPanel(name, panels[name].hidden));
  compact.addEventListener('change', arrange);
  arrange();
  return { showPanel, get compact() { return compact.matches; } };
}
