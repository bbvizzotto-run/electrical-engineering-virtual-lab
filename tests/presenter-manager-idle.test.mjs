import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresenterManager } from '../assets/js/presenter/manager.js';
import { createPresenterClient } from '../assets/js/presenter/channel.js';

const target = () => ({ addEventListener() {}, removeEventListener() {} });
const source = (open = () => null) => ({ ...target(), setInterval, clearInterval, open, document: { ...target(), documentElement: target() } });
const settle = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, label) {
  for (let i = 0; i < 100; i++) { if (test()) return; await settle(); }
  throw Error(label);
}

test('with no window connected the manager takes no state, even when forced; a window that connects gets it and stops it again', async () => {
  let taken = 0;
  const statuses = [];
  const manager = createPresenterManager({ presentationUrl: 'https://eevl.test/view.html', source: source(),
    getState: () => { taken++; return { ok: true }; }, validateState: state => state?.ok === true, validateAction: () => true,
    onStatus: status => statuses.push(status) });
  let client = null;
  try {
  const session = manager.previewUrl().searchParams.get('session');
  // The blur, visibility and pointer events of the teacher's page force a refresh: with nobody connected nothing is taken.
  assert.equal(manager.refresh(true), false);
  assert.equal(taken, 0, 'no capture for nobody');

  client = createPresenterClient({ session, validateState: state => state?.ok === true, validateAction: () => true });
  await until(() => manager.snapshot().status === 'connected' && taken > 0, 'the window connects and gets the state');
  const before = taken;
  assert.equal(manager.refresh(true), true);
  assert.equal(taken, before + 1, 'connected, a forced refresh takes the state');

  client.destroy();
  await until(() => manager.snapshot().status === 'waiting', 'the last window leaves');
  const after = taken;
  assert.equal(manager.refresh(true), false);
  assert.equal(taken, after, 'no capture once the last window left');
  assert.deepEqual(statuses.filter((s, i) => s !== statuses[i - 1]), ['waiting', 'connected', 'waiting']);
  } finally { client?.destroy(); manager.destroy(); }
});

test('closing only the projection keeps the annotation screen served; closing the last window stops the captures', async () => {
  let taken = 0;
  const popup = { closed: false, close() { this.closed = true; } };
  const manager = createPresenterManager({ presentationUrl: 'https://eevl.test/view.html', source: source(() => popup),
    getState: () => { taken++; return { ok: true }; }, validateState: state => state?.ok === true, validateAction: () => true });
  const clients = [];
  try {
    const session = manager.previewUrl().searchParams.get('session');
    const options = { session, validateState: state => state?.ok === true, validateAction: () => true };
    manager.open();
    const projection = createPresenterClient(options), annotations = createPresenterClient(options);
    clients.push(projection, annotations);
    await until(() => manager.snapshot().status === 'connected', 'both windows connected');
    // The teacher closes the projection from the control: the window leaves, the annotation screen stays.
    manager.close();
    projection.destroy();
    await settle(100);
    assert.equal(popup.closed, true);
    assert.equal(manager.snapshot().status, 'connected', 'the annotation screen is still connected');
    const before = taken;
    assert.equal(manager.refresh(true), true, 'a forced refresh still reaches the annotation screen');
    assert.equal(taken, before + 1);
    annotations.destroy();
    await until(() => manager.snapshot().status === 'waiting', 'the last window leaves');
    const after = taken;
    assert.equal(manager.refresh(true), false);
    assert.equal(taken, after, 'no capture once nobody is connected');
  } finally { for (const client of clients) client.destroy(); manager.destroy(); }
});

test('a look at the state of the controller with nobody connected lets the capture go again', async () => {
  const { readFile } = await import('node:fs/promises');
  const controller = await readFile(new URL('../assets/js/presenter/controller.js', import.meta.url), 'utf8');
  assert.match(controller, /state = session \? capture\(\) : null;\n\s*\/\/ [^\n]*\n\s*if \(status !== 'connected'\) onIdle\(\);/);
});
