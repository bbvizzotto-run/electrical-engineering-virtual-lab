// Resultado da dinâmica RMS no formato do resultado de uma simulação no tempo ({t, signals, times, workspace}), para o Espaço de trabalho,
// o "Salvar execução" e o "Comparar" do FastSim tratarem uma execução RMS como qualquer outra (e poderem sobrepô-la a uma execução EMT).
// Além dos sinais da RMS, cada máquina `X` ganha `X.d_delta` (rad): a variação do ângulo do rotor desde o regime, ∫ ω₀·(ω − 1) dt (regra do trapézio),
// a mesma definição que o exemplo EMT registra com blocos. Não é o δ absoluto: com a barra forte os dois coincidem a menos do deslocamento inicial.
export const rmsRunResult = (results, regions = []) => {
  const ok = (results ?? []).filter((r) => r.ok && r.time?.length);
  if (!ok.length) return null;
  const several = ok.length > 1, r = ok[0], t = Float64Array.from(r.time), n = t.length, signals = {};
  const w0 = 2 * Math.PI * (regions.find((x) => x.id === r.region)?.fNom ?? 60);
  for (const [name, v] of Object.entries(r.signals ?? {})) if (v?.length === n && typeof v[0] === 'number') signals[name] = Float64Array.from(v);
  for (const name of Object.keys(signals)) {
    if (!name.endsWith('.speed')) continue;
    const w = signals[name], d = new Float64Array(n);
    for (let i = 1; i < n; i++) d[i] = d[i - 1] + 0.5 * w0 * (w[i] + w[i - 1]) * (t[i] - t[i - 1]);
    signals[name.slice(0, -'.speed'.length) + '.d_delta'] = d;
  }
  return {t, signals, times: {}, workspace: [], rates: {}, rmsRegion: r.region, ...(several ? {rmsOtherRegions: ok.slice(1).map((x) => x.region)} : {})};
};
