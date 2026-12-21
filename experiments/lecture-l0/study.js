(() => {
  'use strict';

  const slides = Array.from(document.querySelectorAll('main > [data-slide-id]'));
  const navigation = document.querySelector('.navigation');
  const previous = navigation.querySelector('[data-previous]');
  const next = navigation.querySelector('[data-next]');
  const choice = navigation.querySelector('select');
  const position = navigation.querySelector('[data-position]');
  const fullscreen = navigation.querySelector('[data-fullscreen]');
  const headings = slides.map(slide => slide.querySelector('h2'));
  let active = 0;

  const show = (index, moveFocus = true) => {
    if (!Number.isInteger(index) || index < 0 || index >= slides.length) return;
    active = index;
    slides.forEach((slide, at) => { slide.hidden = at !== index; });
    choice.value = String(index);
    previous.disabled = index === 0;
    next.disabled = index === slides.length - 1;
    position.textContent = `Slide ${index + 1} de ${slides.length}`;
    if (moveFocus) headings[index].focus();
  };

  headings.forEach((heading, index) => {
    heading.tabIndex = -1;
    choice.add(new Option(`${index + 1} de ${slides.length} · ${heading.textContent}`, String(index)));
  });
  previous.addEventListener('click', () => show(active - 1));
  next.addEventListener('click', () => show(active + 1));
  choice.addEventListener('change', () => show(Number(choice.value), false));
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = document.activeElement;
    if (target?.closest('input, select, textarea, button, a, [contenteditable], [tabindex="0"]')) return;
    const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (offset === 0) return;
    event.preventDefault();
    show(active + offset);
  });

  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      position.textContent = 'Tela cheia indisponível.';
    }
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia';
  });

  show(0, false);
  navigation.hidden = false;

  const controls = document.querySelector('[data-session-controls]');
  const view = document.querySelector('[data-session-view]');
  const input = document.querySelector('#published-limit');
  const run = document.querySelector('#simulate');
  const outputs = document.querySelectorAll('[data-session-result]');
  let worker;
  let workerUrl;
  let sequence = 0;

  function lostUpdateWorker() {
    self.addEventListener('message', ({ data: { sequence, proposed } }) => {
      // A saved a draft before B's write. A's change to the hostname leaves the old limit in the draft.
      self.postMessage({ sequence, published: proposed, finalLimit: 100 });
    });
  }

  const report = message => outputs.forEach(output => { output.value = message; });
  const dispose = () => {
    worker?.terminate();
    worker = undefined;
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = undefined;
  };
  const unavailable = () => {
    dispose();
    controls.disabled = true;
    report('Simulação indisponível neste navegador. A aula continua disponível.');
  };
  const submit = () => {
    if (!worker || !input.reportValidity() || input.value === '') return;
    worker.postMessage({ sequence: ++sequence, proposed: input.valueAsNumber });
  };

  controls.hidden = false;
  view.hidden = false;
  input.required = true;
  try {
    const script = `(${lostUpdateWorker.toString()})();`;
    workerUrl = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    worker = new Worker(workerUrl);
    worker.addEventListener('message', ({ data }) => {
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      workerUrl = undefined;
      if (data.sequence !== sequence) return;
      report(`B publicou ${data.published} Mb/s. Após a sobrescrita de A, o limite voltou a ${data.finalLimit} Mb/s.`);
    });
    worker.addEventListener('error', unavailable);
    run.addEventListener('click', submit);
    controls.disabled = false;
    submit();
  } catch {
    unavailable();
  }
  window.addEventListener('pagehide', event => { if (!event.persisted) dispose(); });
})();
