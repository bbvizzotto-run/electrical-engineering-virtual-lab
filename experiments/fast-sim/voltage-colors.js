// Cor por nível de tensão nas Regiões SEP (como o Anarede): fios, barras, terminais e corpos dos símbolos unifilares recebem `data-kv` conforme a tensão de base da rede;
// a legenda em kV fica no canto da região. O cálculo é de `editor/voltage-levels.js`; as cores, do tema (assets/css/editor-shell.css). Só marca o SVG já desenhado:
// o editor redesenha os grupos de fios e de componentes a cada mudança, e um observador refaz as marcas.
import {regionVoltageColors, levelAttr} from '../../assets/js/editor/voltage-levels.js?v=1.1.183';

const NS = 'http://www.w3.org/2000/svg';

/**
 * `ctx`: `{svg, doc, regions() (todas as regiões normalizadas do desenho raiz), voltageOf(region) -> (componentId, portId) => V|null, tr}`.
 * Devolve `{refresh, redraw}`: `refresh` agrupa mudanças seguidas num só quadro.
 */
export function createVoltageColors(ctx) {
  const {svg, doc, tr} = ctx, layer = document.createElementNS(NS, 'g');
  layer.setAttribute('class', 'fs-kv-legends'); layer.setAttribute('pointer-events', 'none'); layer.setAttribute('aria-hidden', 'true');
  svg.append(layer);
  let frame = 0, busy = false;
  const text = (cls, x, y, s, anchor = 'end') => { const t = document.createElementNS(NS, 'text'); t.setAttribute('class', cls); t.setAttribute('x', String(x)); t.setAttribute('y', String(y)); t.setAttribute('text-anchor', anchor); t.textContent = s; return t; };
  const clear = () => { for (const n of svg.querySelectorAll('[data-kv]')) n.removeAttribute('data-kv'); };
  const mark = (node, level) => node?.setAttribute('data-kv', levelAttr(level));

  function redraw() {
    busy = true;
    try {
      layer.replaceChildren(); clear();
      const electrical = (n) => n.kind === 'bundle' || n.ports.some((p) => doc.ports(p.componentId).find((q) => q.id === p.portId)?.domain === 'electrical'), grounded = (n) => n.ports.some((p) => doc.getComponent(p.componentId)?.type === 'ground'), nets = doc.nets().filter((n) => electrical(n) && !grounded(n));   // sinais, eixos e a terra não têm nível de tensão
      for (const region of ctx.regions()) {
        if (!region.voltageColors) continue;
        const plan = regionVoltageColors(region, nets, ctx.voltageOf(region));
        if (!plan.levels.length) continue;   // nenhuma base conhecida: o desenho fica como está, sem tudo cinza
        const levelOfPin = new Map();   // 'Comp.pino' -> índice (ou null), para os terminais e corpos dos símbolos
        for (const n of nets) if (plan.nets.has(n.id)) {
          const level = plan.nets.get(n.id);
          for (const w of n.wires) mark(svg.querySelector(`.eev-wire[data-id="${CSS.escape(w)}"]`), level);
          for (const p of n.ports) levelOfPin.set(`${p.componentId}.${p.portId}`, level);
        }
        for (const id of region.members) {
          const g = svg.querySelector(`.eev-comps [data-id="${CSS.escape(id)}"]`);
          if (!g) continue;
          const type = doc.getComponent(id)?.type;
          if (type === 'busbar') { const p = doc.ports(id)[0], key = p && `${id}.${p.id}`; if (levelOfPin.has(key)) mark(g, levelOfPin.get(key)); continue; }
          const run = g.querySelector('.fs-line-run');   // linha com impedância: um trecho do próprio fio, na cor dele
          if (run) { const p = doc.ports(id).find((q) => levelOfPin.has(`${id}.${q.id}`)); if (p) mark(run, levelOfPin.get(`${id}.${p.id}`)); continue; }
          const leads = [...g.querySelectorAll('[data-uni-pin]')];
          for (const lead of leads) { const key = `${id}.${lead.getAttribute('data-uni-pin')}`; if (levelOfPin.has(key)) mark(lead, levelOfPin.get(key)); }
          for (const body of g.querySelectorAll('.fs-uni-body')) {   // cada círculo do transformador pega o lado dele; os demais corpos, o primeiro terminal elétrico
            const pin = body.getAttribute('data-uni-of') ?? leads.find((l) => l.classList.contains('fs-uni-lead'))?.getAttribute('data-uni-pin'), key = `${id}.${pin}`;
            if (levelOfPin.has(key)) mark(body, levelOfPin.get(key));
          }
        }
        const rows = [...plan.legend.map((l) => ({level: l.index, label: l.text})), ...(plan.hasNone ? [{level: null, label: tr('kv.none')}] : [])];
        if (!rows.length) continue;
        const x = region.rect.x + region.rect.w - 8, y0 = region.rect.y + region.rect.h - 8 - 14 * (rows.length - 1), g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'fs-kv-legend'); g.setAttribute('data-region', region.id);
        rows.forEach((r, i) => {
          const y = y0 + 14 * i, row = document.createElementNS(NS, 'g'), sw = document.createElementNS(NS, 'path');
          row.setAttribute('class', 'fs-kv-row'); mark(row, r.level);
          sw.setAttribute('class', 'fs-kv-swatch'); sw.setAttribute('d', `M${x - 62} ${y - 4}H${x - 42}`);
          row.append(sw, text('fs-kv-text', x, y, r.label));
          g.append(row);
        });
        layer.append(g);
      }
    } finally { busy = false; }
  }
  function refresh() { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; redraw(); }); }
  // o editor troca os filhos dos grupos de fios e de componentes a cada desenho: as marcas se perderam e são refeitas
  const observer = new MutationObserver(() => { if (!busy) refresh(); });
  for (const sel of ['.eev-wires', '.eev-comps']) { const g = svg.querySelector(sel); if (g) observer.observe(g, {childList: true}); }
  return {refresh, redraw};
}
