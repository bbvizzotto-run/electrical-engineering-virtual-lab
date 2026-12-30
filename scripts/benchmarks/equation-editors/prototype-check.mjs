// The prototype never writes over a LaTeX that the visual field cannot give back.
//   node scripts/benchmarks/equation-editors/prototype-check.mjs <mathlive package>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage, sleep } from '../../lib/browser-page.mjs';

const library = process.argv[2];
assert.ok(library, 'Diga a pasta do pacote mathlive.');
const folder = await mkdtemp(join(tmpdir(), 'eevl-prototype-')), file = join(folder, 'prototipo.html');
execFileSync(process.execPath, [fileURLToPath(new URL('build-prototype.mjs', import.meta.url)), library, file]);
const page = await launchPage({ shots: process.env.SHOTS ?? null }), { cdp, ev, wait } = page;
const FIELD = "document.querySelector('#stage math-field')";
const source = () => ev("document.querySelector('#latex').value");
const write = latex => ev(`(() => { const box = document.querySelector('#latex'); box.value = ${JSON.stringify(latex)}; box.dispatchEvent(new Event('input')); })()`);
const click = async selector => {
  const [x, y] = await ev(`(() => { const item = document.querySelector(${JSON.stringify(selector)}); item.scrollIntoView({ block: 'nearest' }); const box = item.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await sleep(150);
};
const press = async (key, code, number, modifiers = 0) => {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: number, modifiers, ...(key.length === 1 && !modifiers ? { text: key } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: number, modifiers });
  await sleep(40);
};
const tryEverything = async () => {
  await click('#stage math-field');
  await press('b', 'KeyB', 66); await press('Backspace', 'Backspace', 8); await press('Delete', 'Delete', 46); await press('z', 'KeyZ', 90, 2); await press('x', 'KeyX', 88, 2);
  for (const selector of ['[aria-label="Fração"]', '[aria-label="alpha"]', '#undo', '#redo']) await click(selector);
};
try {
  await page.size(900, 1000);
  await cdp('Page.navigate', { url: pathToFileURL(file).href });
  await wait(() => ev(`!!${FIELD}?.value`), 'Protótipo');
  for (const latex of [String.raw`\def\a{x}\a+1`, String.raw`\bm{x}+1`, String.raw`\newcommand{\a}{x}\a`, String.raw`\begin{equation}x\end{equation}`, 'a+b% nota\n+c', '{'.repeat(200) + 'x' + '}'.repeat(200), String.raw`\frac{`]) {
    await write(latex);
    assert.equal(await ev(`${FIELD}.readOnly`), true, latex);
    assert.match(await ev("document.querySelector('#notice').textContent"), /só pode ser mudada no LaTeX/);
    await tryEverything();
    assert.equal(await source(), latex);
  }
  // Back to one that the field can change.
  for (const latex of [String.raw`E_b+\SI{5}{\volt}`, "z'+1"]) {
    await write(latex);
    assert.deepEqual([await ev(`${FIELD}.readOnly`), await source()], [false, latex], 'Opening it changes nothing');
    await ev(`(() => { const field = ${FIELD}; field.focus(); field.position = field.lastOffset; })()`);
    await sleep(300);
    await press('b', 'KeyB', 66);
    await wait(async () => /b$/.test(await source()), `A letra entra em ${latex}`, 3000);
  }
  assert.match(await ev("document.querySelector('#policy').textContent"), /nenhuma recusa/);
  await write(String.raw`\bm{x}=\bm{A}\bm{b}`); await page.shot('so-latex');
  console.log('OK: o que o campo visual não devolve inteiro fica só em LaTeX, e a fonte não muda.');
} finally { await page.close(); await rm(folder, { recursive: true, force: true }); }
