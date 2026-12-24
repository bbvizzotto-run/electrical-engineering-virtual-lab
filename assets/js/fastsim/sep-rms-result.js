// Resultado da dinâmica RMS no formato do resultado de uma simulação no tempo ({t, signals, times, workspace}), para o Espaço de trabalho,
// o "Salvar execução" e o "Comparar" do FastSim tratarem uma execução RMS como qualquer outra (e poderem sobrepô-la a uma execução EMT).
// Todas as regiões que terminaram bem entram: a primeira dá a base de tempo `t`; as outras entram com a própria base em `times` por sinal quando ela
// difere (passo ou duração diferentes), e um sinal que já existe vira `<região>.<nome>`. Uma região que falhou não entra (o app já mostra o aviso dela).
// Além dos sinais da RMS, cada máquina `X` ganha `X.d_delta` (rad): a variação do ângulo do rotor desde o regime, ∫ ω₀·(ω − 1) dt (regra do trapézio),
// com o ω₀ da própria região, a mesma definição que o exemplo EMT registra com blocos. Não é o δ absoluto: com a barra forte os dois coincidem a menos do deslocamento inicial.
const sameBase = (a, b) => a.length === b.length && a[0] === b[0] && a[a.length - 1] === b[b.length - 1];

export const rmsRunResult = (results, regions = []) => {
  const ok = (results ?? []).filter((r) => r.ok && r.time?.length);
  if (!ok.length) return null;
  const t = Float64Array.from(ok[0].time), signals = {}, times = {};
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
    for (const [name, v] of Object.entries(mine)) {
      const key = name in signals ? `${r.region}.${name}` : name;
      signals[key] = v;
      if (!shared) times[key] = own;
    }
  }
  return {t, signals, times, workspace: [], rates: {}, rmsRegions: ok.map((r) => r.region)};
};
