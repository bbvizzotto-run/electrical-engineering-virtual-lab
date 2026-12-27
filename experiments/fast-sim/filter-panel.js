import {acBodeSpec} from '../../assets/js/circuits/analysis-figures.js';
import {filterBode, filterCoefficientText} from '../../assets/js/fastsim/filter-bode.js';

const FIELDS = ['kind', 'domain', 'order', 'fc', 'zeta', 'pole', 'f0', 'zetaB', 'f1', 'f2', 'zetaP', 'zetaZ', 'Ts', 'dmethod'];

/**
 * Inspector panel of the Filtros block: the "Ver Bode" button (frequency response of the filter as typed, without limits or pause) and, for the sampled
 * domains, the coefficients b and a in z. `showFigure(spec)` draws a figure in the app. docs/FAST-SIM.md, "Filtros".
 */
export function buildFilterPanel(comp, {h, t, get, subscribe}, {showFigure}) {
  if (comp.type !== 'filter') return null;
  const fields = () => Object.fromEntries(FIELDS.map((k) => [k, get(k)]));
  const box = h('div', {class: 'eev-field eev-filter-panel'});
  const button = h('button', {type: 'button', class: 'eev-btn', text: t('filter.viewBode')});
  const note = h('p', {class: 'eev-field-hint', text: t('filter.bodeNote')});
  const err = h('p', {class: 'eev-field-error', role: 'alert', hidden: true});
  const coefTitle = h('strong', {text: t('filter.coefTitle')});
  const coef = h('pre', {class: 'eev-filter-coef', tabindex: '0'});
  box.append(button, note, err, coefTitle, coef);
  button.addEventListener('click', () => {
    const r = filterBode(fields());
    if (r.error) { err.textContent = t('filter.bodeError', {message: r.error}); err.hidden = false; return; }
    err.hidden = true;
    const names = {continuous: t('filter.bodeContinuous'), discrete: t('filter.bodeDiscrete', {method: r.domain === 'discrete' ? 'prewarp' : r.method})};
    const {spec} = acBodeSpec(r, {id: 0, label: (n) => names[n] ?? n, labels: {freq: t('filter.bodeFreq'), mag: t('filter.bodeMag'), phase: t('filter.bodePhase'), title: t('filter.bodeTitle', {id: comp.id})}});
    showFigure(spec);
  });
  const update = () => { const text = filterCoefficientText(fields()); coef.textContent = text ?? ''; coef.hidden = coefTitle.hidden = !text; };
  subscribe(update); update();
  return box;
}
