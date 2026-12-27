#!/usr/bin/env node
// Compila native/kernels e native/network-simd (Rust -> WebAssembly) e copia para assets/wasm/.
// --check: recompila e falha se um binário versionado for diferente (build reproduzível; usado na CI).
// Requer rustup (a versão vem do rust-toolchain.toml de cada crate). Ferramenta de desenvolvimento: os aplicativos
// usam os binários versionados e, sem eles, o JavaScript (docs/WASM-KERNELS.md).
import { spawnSync } from 'node:child_process';
import { readFileSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), check = process.argv.includes('--check');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
let different = 0;
for (const [crate, name] of [['native/kernels', 'eevl-kernels'], ['native/network-simd', 'eevl-network-simd']]) {
  const built = `${root}${crate}/target/wasm32-unknown-unknown/release/${name.replaceAll('-', '_')}.wasm`, shipped = `${root}assets/wasm/${name}.wasm`;
  const r = spawnSync('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown'], { cwd: root + crate, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  if (!check) { copyFileSync(built, shipped); console.log(`assets/wasm/${name}.wasm ${sha(shipped)}`); continue; }
  const a = sha(built), b = existsSync(shipped) ? sha(shipped) : 'ausente';
  console.log(`${name}: compilado ${a}\n${name}: versionado ${b}`);
  if (a === b) console.log('Binário WebAssembly idêntico ao versionado.');
  else { different++; console.error(`assets/wasm/${name}.wasm não corresponde ao código em ${crate}: rode node scripts/build-wasm-kernels.mjs e versione o resultado.`); }
}
if (different) process.exit(1);
