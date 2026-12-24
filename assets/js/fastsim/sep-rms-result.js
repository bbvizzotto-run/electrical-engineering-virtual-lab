// Resultado da dinâmica RMS no formato do resultado de uma simulação no tempo ({t, signals, times, workspace}), para o Espaço de trabalho,
// o "Salvar execução" e o "Comparar" do FastSim tratarem uma execução RMS como qualquer outra (e poderem sobrepô-la a uma execução EMT).
// Todas as regiões que terminaram bem entram, numa base de tempo única `t`: a da região mais longa (em empate, a de mais amostras). As outras regiões são
// interpoladas linearmente nessa base (NaN fora do intervalo delas), porque os sinais da RMS são contínuos e `times` por sinal significa, nos consumidores
// (figuras e Comparar), sinal discreto, desenhado em pontos e comparado por retenção. Um sinal que já existe vira `<região>.<nome>`. Uma região que falhou não entra.
// Além dos sinais da RMS, cada máquina `X` ganha `X.d_delta` (rad): a variação do ângulo do rotor desde o regime, ∫ ω₀·(ω − 1) dt (regra do trapézio, na base
// da própria região, com o ω₀ dela, e só depois interpolada), a mesma definição que o exemplo EMT registra com blocos. Não é o δ absoluto: com a barra forte os dois coincidem a menos do deslocamento inicial.
import {resample} from '../ui/compare-core.js';

const sameBase = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export const rmsRunResult = (results, regions = []) => {
  const ok = (results ?? []).filter((r) => r.ok && r.time?.length);
  if (!ok.length) return null;
  const span = (r) => r.time[r.time.length - 1] - r.time[0];
  const base = ok.reduce((best, r) => (span(r) > span(best) || (span(r) === span(best) && r.time.length > best.time.length) ? r : best));
  const t = Float64Array.from(base.time), signals = {};
  for (const r of ok) {
    const own = Float64Array.from(r.time), n = own.length, shared = sameBase(own, t), mine = {};
    const w0 = 2 * Math.PI * (regions.find((x) => x.id === r.region)?.fNom ?? 60);
    for (const [name, v] of Object.entries(r.signals ?? {})) if (v?.length === n && typeof v[0] === 'number') mine[name] = Float64Array.from(v);
    for (const name of Object.keys(mine)) {
      if (!name.endsWith('.speed')) continue;
      const w = mine[name], d = new Float64Array(n);
      for (let i = 1; i < n; i++) d[i] = d[i - 1] + 0.5 * w0 * (w[i] + w[i - 1]) * (own[i] - own[i - 1]);
      mine[name.slice(0, -'.speed'.length) + '.d_delta'] = d;
    }
    for (const [name, v] of Object.entries(mine)) signals[name in signals ? `${r.region}.${name}` : name] = shared ? v : resample(own, v, t);
  }
  return {t, signals, times: {}, workspace: [], rates: {}, rmsRegions: ok.map((r) => r.region)};
};
