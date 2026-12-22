import { resolveLanguage, storage, SUPPORTED_LANGUAGES } from '../../assets/js/i18n.js';
import { downloadBlob } from '../../assets/js/util.js?v=1.1.183';
import { createLectureMath } from '../../assets/js/lecture/math.js';
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import {
  cropLectureImage, flattenLectureCrop, LECTURE_CROP_ATTRIBUTES, lectureRecropLayout, readLectureCrop,
} from '../../assets/js/lecture/crop.js';
import { isLectureShape } from '../../assets/js/lecture/shape.js';
import { cleanLectureSvg } from '../../assets/js/lecture/svg.js';
import { declaresLecture, parseLectureHtml } from '../../assets/js/lecture/html.js';
import { blankLecture, createLectureEditor, nextLectureId } from '../../assets/js/lecture/editor-state.js';
import { createLectureCanvas, makeElement, paintTheme } from './canvas.js';
import { createThemePanel } from './theme-panel.js';
import { createTextPanel } from './text-panel.js';
import { createShapePanel } from './shape-panel.js';
import { createCropDialog } from './crop-dialog.js';
import { createInlineEdit } from './inline-edit.js';
import { createToolbar } from './toolbar.js';
import { duplicateLectureObject, duplicateLectureSlide, lectureTemplateSlide, moveLectureObject } from '../../assets/js/lecture/templates.js';
import { createObjectBar } from './object-bar.js';
import { createTemplateDialog } from './template-dialog.js';
import { checkLesson, createCheckDialog } from './lesson-check.js';
import { createAppDialog, loadApps } from './app-dialog.js';
import { findLectureApp, isLectureApp, lectureAppLink } from '../../assets/js/lecture/app.js';
import { createImportDialog } from './import-dialog.js';
import { importLectureHtml } from '../../assets/js/lecture/import.js';
import { createPresentation } from './presentation.js';
import { prepareOfflineMath } from './offline-math.js';
import { messages } from './messages.js';

const get = id => document.getElementById(id);
let language = resolveLanguage(storage.get('eevl-language'), navigator.language);
const label = key => messages[key][SUPPORTED_LANGUAGES.indexOf(language)];
const blank = () => blankLecture(language, label('untitled'), `${label('slide')} 1`);
const editor = createLectureEditor(blank());
const themes = createThemePanel({
  label, say, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), refresh: () => render(),
  lesson: () => lesson, slideId: () => slideId,
});
let lesson = editor.model;
let slideId = lesson.slides[0].id;
let objectId = null;
let cellPath = null;
let filename = 'aula.html';
let fileHandle = null;
let busy = false;
let loadVersion = 0;
let watching = false;
const currentSlide = () => lesson.slides.find(slide => slide.id === slideId);
const changeSlide = (draft, id = slideId) => draft.slides.find(slide => slide.id === id);
const changeObject = (draft, id = objectId) => changeSlide(draft).objects.find(object => object.id === id);

prepareOfflineMath(document);
const math = createLectureMath(document);
const textPanel = createTextPanel({ label, math, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), labeledInput, bindLive });
const shapePanel = createShapePanel({ label, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(), labeledInput, bindLive, say });
const cropDialog = createCropDialog({ label });
const appDialog = createAppDialog({ label, say, language: () => language, lessonLanguage: () => lesson.lang });
const importDialog = createImportDialog({ label });
const canvas = createLectureCanvas({
  workspace: get('workspace'), frame: get('sheet-frame'), sheet: get('sheet'),
  blocks: get('blocks'), title: get('current-title'), label, math,
  onSelect(id, cell) {
    themes.show(false);
    editor.endGroup();
    objectId = id;
    cellPath = cell;
    canvas.select(id, cell);
    inspector();
    if (!inlineEdit.open) revealProperties();
  },
  onEdit(id, cell) {
    const object = currentSlide().objects.find(item => item.id === id);
    if (!object) return;
    if (isLectureApp(object.content)) { changeApp(object); return; }
    if (inlineEdit.object(object, cell)) return;
    // Several texts, or an image: continue in the properties.
    revealProperties();
    get('object-properties').querySelector('textarea, input')?.focus();
  },
  onLayout(id, layout, focus, direction) {
    edit(draft => {
      const object = changeObject(draft, id);
      object.layout = layout;
      if (direction === 'right') delete object.content.attrs['data-direction'];
      else if (direction) object.content.attrs['data-direction'] = direction;
    });
    if (focus) canvas.focus(id, focus);
  },
});

const objectBar = createObjectBar({
  workspace: get('workspace'), frame: get('sheet-frame'), label,
  onDuplicate: () => duplicateObject(),
  onMove(direction) {
    edit(draft => moveLectureObject(changeSlide(draft), objectId, direction));
    objectBar.focus(direction < 0 ? 'back' : 'forward');
  },
  onRemove: () => removeObject(),
});
const checkDialog = createCheckDialog({ label, say, onGo(slide, object) {
  slideId = slide;
  clearSelection();
  themes.show(false);
  render();
  get('workspace').scrollTo(0, 0);
  if (!object) return;
  objectId = object;
  canvas.select(object, null);
  inspector();
  canvas.focus(object);
} });
async function findIssues(needCatalog = false) {
  const model = lesson;
  // The equations need their real size, and the fonts of the slide too.
  await Promise.all([math.all(model), document.fonts.ready]);
  const apps = await loadApps().catch(error => { if (needCatalog) throw error; return null; });
  return checkLesson(model, { theme: slide => themes.resolve(slide), label, math, apps });
}

const templateDialog = createTemplateDialog({ label, math, theme: () => themes.resolve({ objects: [] }) });

function duplicateObject() {
  const object = currentSlide().objects.find(({ id }) => id === objectId);
  if (!object) return;
  const copy = duplicateLectureObject(object, lesson);
  if (!edit(draft => { const { objects } = changeSlide(draft); objects.splice(objects.findIndex(({ id }) => id === object.id) + 1, 0, copy); })) return;
  objectId = copy.id;
  cellPath = null;
  canvas.select(copy.id, null);
  inspector();
  canvas.focus(copy.id);
}

function removeObject() {
  const id = objectId;
  if (edit(draft => { const slide = changeSlide(draft); slide.objects = slide.objects.filter(object => object.id !== id); })) get('add-text').focus();
}

/** Adds a slide after the current one, or in its place. */
function placeSlide(slide, replace = false) {
  const index = lesson.slides.indexOf(currentSlide());
  clearSelection();
  const { id } = slide;
  const previous = slideId;
  slideId = id;
  if (!edit(draft => { draft.slides.splice(replace ? index : index + 1, replace ? 1 : 0, slide); })) { slideId = previous; render(); return; }
  themes.show(false);
  get('workspace').scrollTo(0, 0);
  get('slide-list').querySelector(`[data-slide="${id}"]`)?.focus();
}

const inlineEdit = createInlineEdit({
  sheet: get('sheet'), label, edit: (...change) => edit(...change), endGroup: () => editor.endGroup(),
  find: (draft, id) => id === undefined ? changeSlide(draft) : changeObject(draft, id),
  onClose(id, refocus) {
    inspector();
    if (refocus && id) canvas.focus(id);
  },
});
get('current-title').addEventListener('dblclick', () => inlineEdit.title(currentSlide().title));
const toolbar = createToolbar({ onLayout: () => canvas.fit() });
const presentation = createPresentation({
  label,
  onClose(index) {
    slideId = lesson.slides[index]?.id ?? slideId;
    clearSelection();
    render();
    get('present').focus();
  },
});
// On a narrow screen the properties open when there is something to change.
const revealProperties = () => { if (toolbar.compact) toolbar.showPanel('inspector', true); };

function say(key, error) {
  const status = get('status');
  status.dataset.error = String(!!error);
  status.textContent = error?.message ? `${label(key)} ${error.message}` : label(key);
}

function beforeUnload(event) {
  event.preventDefault();
  event.returnValue = '';
}

function status() {
  get('file-name').textContent = filename;
  get('dirty-state').textContent = label(editor.dirty ? 'modified' : 'unchanged');
  get('undo').disabled = !editor.canUndo;
  get('redo').disabled = !editor.canRedo;
  get('save-lesson').disabled = busy;
  const index = lesson.slides.indexOf(currentSlide());
  get('position').textContent = `${label('slide')} ${index + 1} / ${lesson.slides.length}`;
  get('earlier').disabled = index === 0;
  get('later').disabled = index === lesson.slides.length - 1;
  get('delete-slide').disabled = lesson.slides.length === 1;
  if (watching !== editor.dirty) {
    watching = editor.dirty;
    if (watching) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
  }
}

function clearSelection() {
  objectId = null;
  cellPath = null;
}

const pictureOf = content => content.tag === 'img' ? content
  : content.tag === 'figure' ? content.children.find(({ tag }) => tag === 'img') : undefined;

function setCrop(object, attrs, size) {
  const before = readLectureCrop(pictureOf(object.content).attrs);
  edit(draft => {
    const target = changeObject(draft, object.id);
    const picture = pictureOf(target.content);
    for (const name of LECTURE_CROP_ATTRIBUTES) delete picture.attrs[name];
    Object.assign(picture.attrs, attrs);
    if (target.layout && picture === target.content && size) {
      target.layout = lectureRecropLayout(target.layout, before, readLectureCrop(picture.attrs), size);
    }
  });
}

function changeApp(object) {
  const slide = slideId;
  void appDialog.open(content => {
    if (slide !== slideId) return;
    edit(draft => { changeObject(draft, object.id).content = content; });
    canvas.focus(object.id);
  });
}

function appPanel(panel, object) {
  const { field, element } = labeledInput(label('app-name'), lectureAppLink(object.content).children.join(''), { key: 'app-name' });
  bindLive(element, `${object.id}:app`, (draft, value) => { lectureAppLink(changeObject(draft, object.id).content).children = [value]; });
  const problem = makeElement('p', 'math-error', label('app-unknown'));
  problem.hidden = true;
  const button = makeElement('button', '', label('app-change'));
  button.type = 'button';
  button.dataset.change = '';
  button.addEventListener('click', () => changeApp(object));
  const actions = makeElement('div', 'theme-actions');
  actions.append(button);
  const compact = makeElement('label', 'check');
  const box = makeElement('input');
  box.type = 'checkbox';
  box.dataset.appCompact = '';
  box.checked = object.content.attrs['data-app-view'] === 'compact';
  box.addEventListener('change', () => edit(draft => {
    const { attrs } = changeObject(draft, object.id).content;
    if (box.checked) attrs['data-app-view'] = 'compact';
    else delete attrs['data-app-view'];
  }));
  compact.append(box, ` ${label('app-compact')}`);
  compact.hidden = true;
  panel.append(field, problem, compact, actions, makeElement('p', 'hint', label('app-hint')));
  // An assistant can write the identifier and the address: both must be of the same application.
  void loadApps().then(apps => {
    const app = findLectureApp(lectureAppLink(object.content).attrs.href, apps);
    problem.hidden = app?.id === object.content.attrs['data-app'];
    compact.hidden = !app?.lessonView && !box.checked;
  }, () => {});
}

async function discardCropped(object) {
  if (!window.confirm(label('crop-discard-question'))) return;
  const version = loadVersion;
  const revision = editor.revision;
  const slide = slideId;
  const { attrs } = pictureOf(object.content);
  try {
    const { src, vector } = await flattenLectureCrop({ src: attrs.src, attrs }, window);
    if (version !== loadVersion || revision !== editor.revision || slide !== slideId) return;
    // A vector becomes a larger bitmap: keep the size it has on the slide.
    const layout = vector && !object.layout && object.content.tag === 'img' ? canvas.imageLayout(object.id) : null;
    edit(draft => {
      const target = changeObject(draft, object.id);
      const picture = pictureOf(target.content);
      for (const name of LECTURE_CROP_ATTRIBUTES) delete picture.attrs[name];
      picture.attrs.src = src;
      if (layout) target.layout = layout;
    });
    say(vector ? 'crop-discarded-vector' : 'crop-discarded');
  } catch (error) { if (version === loadVersion) say('error-crop', error); }
}

function cropPanel(panel, object) {
  const picture = pictureOf(object.content);
  if (!picture) return;
  panel.append(makeElement('h3', '', label('crop')));
  if (!picture.attrs.src.startsWith('data:')) {
    panel.append(makeElement('p', 'hint', label('crop-linked')));
    return;
  }
  const actions = makeElement('div', 'theme-actions');
  const action = (key, run) => {
    const button = makeElement('button', '', label(key));
    button.type = 'button';
    button.dataset.crop = key;
    button.addEventListener('click', run);
    actions.append(button);
  };
  action('crop-open', () => cropDialog.open(picture.attrs, (attrs, size) => {
    setCrop(object, attrs, size);
    get('object-properties').querySelector('[data-crop="crop-open"]')?.focus();
  }));
  if (picture.attrs['data-crop']) {
    action('crop-remove', async () => {
      const image = new Image();
      image.src = picture.attrs.src;
      await image.decode().catch(() => {});
      if (currentSlide().objects.some(({ id }) => id === object.id)) {
        setCrop(object, {}, image.naturalWidth ? { width: image.naturalWidth, height: image.naturalHeight } : null);
      }
    });
    action('crop-discard', () => void discardCropped(object));
  }
  panel.append(actions);
  if (picture.attrs['data-crop']) panel.append(makeElement('p', 'hint', label('crop-hint')));
}

function slideItem(slide, index, grid = false) {
  const item = makeElement('li');
  const button = makeElement('button', 'slide-choice');
  button.type = 'button';
  button.dataset.slide = slide.id;
  if (slide.id === slideId) button.setAttribute('aria-current', 'true');
  const thumb = makeElement('span', 'thumb');
  paintTheme(thumb, themes.resolve(slide));
  thumb.setAttribute('aria-hidden', 'true');
  thumb.append(makeElement('span', 'thumb-title', slide.title));
  for (const object of slide.objects.slice(0, 5)) {
    const mark = makeElement('span', 'thumb-block');
    mark.dataset.tag = object.content.tag;
    const picture = pictureOf(object.content);
    if (picture?.attrs.src.startsWith('data:')) {
      const image = makeElement('img');
      image.src = picture.attrs.src;
      image.alt = '';
      mark.dataset.picture = '';
      mark.append(image);
      for (const name of LECTURE_CROP_ATTRIBUTES) if (picture.attrs[name]) image.setAttribute(name, picture.attrs[name]);
      if (picture.attrs['data-crop']) cropLectureImage(image);
    }
    thumb.append(mark);
  }
  button.append(thumb, makeElement('span', 'slide-caption', `${index + 1} · ${slide.title}`));
  button.title = slide.title;
  button.addEventListener('click', () => {
    editor.endGroup();
    slideId = slide.id;
    clearSelection();
    if (grid) get('slide-grid').close();
    get('workspace').scrollTo(0, 0);
    render();
    get('slide-list').querySelector(`[data-slide="${slide.id}"]`)?.focus();
  });
  item.append(button);
  if (grid) {
    const arrows = makeElement('div', 'grid-arrows');
    for (const [direction, symbol, key] of [[-1, '↑', 'earlier'], [1, '↓', 'later']]) {
      const arrow = makeElement('button', '', symbol);
      arrow.type = 'button';
      arrow.dataset.direction = String(direction);
      arrow.setAttribute('aria-label', `${label(key)} · ${slide.title}`);
      arrow.disabled = index + direction < 0 || index + direction >= lesson.slides.length;
      arrow.addEventListener('click', () => {
        reorder(direction, slide.id);
        const current = get('grid-list').querySelector(`[data-slide="${slide.id}"]`);
        (current.parentElement.querySelector(`[data-direction="${direction}"]:not(:disabled)`) ?? current).focus();
      });
      arrows.append(arrow);
    }
    item.append(arrows);
  }
  return item;
}

function renderSlides() {
  get('slide-list').replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index)));
  if (get('slide-grid').open) get('grid-list').replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index, true)));
}

function labeledInput(title, value, configuration = {}) {
  const field = makeElement('label');
  const element = makeElement(configuration.rows ? 'textarea' : 'input');
  if (configuration.rows) element.rows = configuration.rows;
  else element.type = configuration.type || 'text';
  if (configuration.type === 'number') element.step = 'any';
  element.value = value;
  if (configuration.key) element.dataset.field = configuration.key;
  field.append(makeElement('span', '', title), element);
  return { field, element };
}

function bindLive(element, group, operation) {
  element.addEventListener('input', () => {
    edit(draft => operation(draft, element.value), { group, preserveFields: true });
  });
  element.addEventListener('blur', () => editor.endGroup());
}

let positionOpen = false;
function inspector() {
  get('lesson-title').value = lesson.title;
  get('slide-title').value = currentSlide().title;
  const panel = get('object-properties');
  panel.replaceChildren();
  const object = currentSlide().objects.find(item => item.id === objectId);
  objectBar.show(currentSlide(), objectId);
  // With an object selected, only what belongs to it. The titles come back with a click outside of it.
  for (const id of ['lesson-title', 'slide-title']) get(id).closest('label').hidden = !!object;
  if (!object) {
    panel.append(makeElement('p', 'hint', label('selection-hint')));
    return;
  }
  panel.append(makeElement('h3', '', `${label('object')} · ${object.id}`));
  if (object.content.tag === 'img') {
    const { field, element } = labeledInput(label('alt'), object.content.attrs.alt, { key: 'alt' });
    bindLive(element, `${object.id}:alt`, (draft, value) => { changeObject(draft).content.attrs.alt = value; });
    panel.append(field);
  } else if (isLectureApp(object.content)) appPanel(panel, object);
  else {
    const find = (draft, id) => changeObject(draft, id);
    if (isLectureShape(object.content)) shapePanel(panel, object, find);
    textPanel(panel, object, cellPath, find);
  }

  cropPanel(panel, object);
  if (object.content.tag !== 'aside') {
    const field = makeElement('label');
    const choice = makeElement('select');
    choice.dataset.field = 'show';
    // A shape belongs to the drawing of the slide.
    for (const value of ['both', 'slides', ...(isLectureShape(object.content) ? [] : ['reading'])]) choice.add(new Option(label(`show-${value}`), value));
    choice.value = object.show ?? 'both';
    choice.addEventListener('change', () => {
      edit(draft => {
        const target = changeObject(draft, object.id);
        delete target.show;
        if (choice.value !== 'both') target.show = choice.value;
        if (choice.value === 'reading') delete target.layout;
      });
      get('object-properties').querySelector('[data-field="show"]')?.focus();
    });
    field.append(makeElement('span', '', label('show')), choice);
    panel.append(field);
  }
  if (object.show === 'reading') panel.append(makeElement('p', 'hint', label('show-reading-hint')));
  else {
    const place = makeElement('details', 'position-panel');
    place.open = positionOpen;
    place.addEventListener('toggle', () => { positionOpen = place.open; });
    place.append(makeElement('summary', '', label('position')));
    const grid = makeElement('div', 'dimensions');
    const layout = canvas.layoutOf(object.id);
    for (const key of ['x', 'y', 'width', 'height', 'layer']) {
      const { field, element } = labeledInput(key.length === 1 ? key.toUpperCase() : label(key),
        layout[key], { type: 'number', key });
      element.addEventListener('change', () => {
        const value = element.valueAsNumber;
        if (!Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0) ||
          (key === 'layer' && (!Number.isSafeInteger(value) || value < 0))) {
          say('error-layout', true);
          element.value = canvas.layoutOf(object.id)[key];
          return;
        }
        edit(draft => { changeObject(draft).layout = { ...canvas.layoutOf(object.id), [key]: value }; }, { preserveFields: true });
      });
      grid.append(field);
    }
    place.append(grid);
    panel.append(place);
  }
  const remove = makeElement('button', 'danger', label('delete'));
  remove.type = 'button';
  remove.addEventListener('click', removeObject);
  panel.append(remove);
}

function render({ preserveFields = false } = {}) {
  lesson = editor.model;
  if (!currentSlide()) slideId = lesson.slides[0].id;
  if (!currentSlide().objects.some(object => object.id === objectId)) clearSelection();
  renderSlides();
  canvas.render(currentSlide(), objectId, cellPath, themes.resolve(currentSlide()));
  inlineEdit.place();
  themes.render();
  status();
  if (preserveFields) objectBar.show(currentSlide(), objectId);
  else inspector();
}

function edit(operation, options = {}) {
  try {
    if (!editor.change(operation, options.group)) return false;
  } catch (error) {
    say('error-change', error);
    return false;
  }
  get('status').textContent = '';
  render(options);
  return true;
}

function install(model, name, handle = null, options = {}) {
  editor.open(model, options);
  slideId = model.slides[0].id;
  filename = name;
  fileHandle = handle;
  clearSelection();
  get('workspace').scrollTo(0, 0);
  render();
  say('loaded');
}

const mayDiscard = () => !editor.dirty || window.confirm(label('discard'));

async function openFile(file, handle, version) {
  if (!file) return;
  const revision = editor.revision;
  try {
    const source = await file.text();
    let model;
    try { model = parseLectureHtml(source); } catch (error) {
      // Whatever says it is a lesson has its own mistake explained: converting it would lose layout and theme.
      if (declaresLecture(source)) throw error;
      const result = importLectureHtml(source, window, { apps: await loadApps().catch(() => []) });
      if (loadVersion !== version || editor.revision !== revision || !await importDialog.confirm(file.name, result)) return;
      // The original file is never overwritten: saving creates another one.
      const name = `${file.name.replace(/\.[^.]*$/, '')}-lecture.html`;
      if (loadVersion === version && editor.revision === revision) {
        install(result.lesson, name, null, { unsaved: true });
        say('imported');
      }
      return;
    }
    if (loadVersion === version && editor.revision === revision) {
      install(model, file.name, handle);
      // The lesson is open. A failure here is not a failure to open it.
      const issues = await findIssues().catch(() => []);
      if (loadVersion === version && !editor.dirty && issues.length) say('check-warn');
    }
  } catch (error) {
    if (loadVersion === version) say('error-open', error);
  }
}

async function openReference() {
  if (!mayDiscard()) return;
  const version = ++loadVersion;
  const revision = editor.revision;
  try {
    const embedded = get('lecture-reference');
    const response = embedded ? null : await fetch('../lecture-l1/sistemas-arquivos.html');
    if (response && !response.ok) throw new Error(response.statusText);
    const text = embedded ? embedded.innerHTML : await response.text();
    if (loadVersion === version && editor.revision === revision) install(parseLectureHtml(text), 'sistemas-arquivos.html');
  } catch (error) {
    if (loadVersion === version) say('error-open', error);
  }
}

async function save() {
  if (busy) return;
  document.activeElement?.blur();
  const revision = editor.revision;
  const version = loadVersion;
  busy = true;
  status();
  try {
    const { model } = editor;
    const equations = await math.all(model);
    const html = buildLecturePage(model, { equations });
    if (fileHandle) {
      const stream = await fileHandle.createWritable();
      try { await stream.write(html); await stream.close(); }
      catch (error) { await stream.abort().catch(() => {}); throw error; }
    } else {
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);
    }
    if (version === loadVersion) {
      editor.markSaved(revision);
      const complete = equations.every(({ svg }) => svg);
      say(complete ? fileHandle ? 'saved' : 'download' : 'math-missing', !complete);
    }
  } catch (error) {
    if (version === loadVersion) say('error-save', error);
  } finally {
    busy = false;
    status();
  }
}

async function present(reading = false) {
  if (busy) return;
  document.activeElement?.blur();
  const { model } = editor;
  const index = model.slides.findIndex(slide => slide.id === slideId);
  const version = loadVersion;
  try {
    const equations = await math.all(model);
    if (version === loadVersion) presentation.open(model, equations, index, reading);
  } catch (error) { say('error-present', error); }
}

function addObject(prefix, content, slide = slideId, layout = null, show = null) {
  if (!lesson.slides.some(item => item.id === slide)) return;
  const id = nextLectureId(lesson, prefix);
  if (edit(draft => { changeSlide(draft, slide).objects.push({ id, content, ...(layout ? { layout } : {}), ...(show ? { show } : {}) }); }) && slide === slideId) {
    themes.show(false);
    objectId = id;
    cellPath = null;
    canvas.select(id, null);
    inspector();
    // A new shape is usually placed first: the arrow keys move it.
    revealProperties();
    if (layout) { canvas.focus(id); return; }
    const field = get('object-properties').querySelector('textarea, input');
    field?.focus();
    field?.select();
  }
}

function bindTitle(id, property) {
  const element = get(id);
  element.addEventListener('input', () => {
    if (!element.value.trim()) return;
    edit(draft => { (property === 'lesson' ? draft : changeSlide(draft)).title = element.value; },
      { group: `title:${property}`, preserveFields: true });
  });
  element.addEventListener('blur', () => {
    editor.endGroup();
    if (element.value.trim()) return;
    element.value = property === 'lesson' ? lesson.title : currentSlide().title;
    say('error-empty', true);
  });
}

function reorder(offset, id = slideId) {
  const index = lesson.slides.findIndex(slide => slide.id === id);
  if (index === -1) return;
  if (index + offset < 0 || index + offset >= lesson.slides.length) return;
  edit(draft => { [draft.slides[index], draft.slides[index + offset]] = [draft.slides[index + offset], draft.slides[index]]; });
}

function translate() {
  document.documentElement.lang = language;
  get('language').value = language;
  for (const element of document.querySelectorAll('[data-label]')) element.textContent = label(element.dataset.label);
  for (const element of document.querySelectorAll('[data-aria]')) {
    element.setAttribute('aria-label', label(element.dataset.aria));
    if (element.tagName === 'BUTTON') element.title = label(element.dataset.aria);
  }
  render();
}

get('language').addEventListener('change', event => {
  language = event.target.value;
  storage.set('eevl-language', language);
  get('status').textContent = '';
  translate();
});
get('new-lesson').addEventListener('click', () => {
  if (!mayDiscard()) return;
  loadVersion++;
  install(themes.start(blank()), 'aula.html');
  themes.show(false);
  revealProperties();
  get('lesson-title').select();
});
get('open-lesson').addEventListener('click', async () => {
  if (!mayDiscard()) return;
  if (!window.showOpenFilePicker || location.protocol === 'file:') {
    get('lesson-file').click();
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }] });
    const version = ++loadVersion;
    await openFile(await handle.getFile(), handle, version);
  } catch (error) {
    if (error.name === 'SecurityError') get('lesson-file').click();
    else if (error.name !== 'AbortError') say('error-open', error);
  }
});
get('lesson-file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) void openFile(file, null, ++loadVersion);
});
get('reference').addEventListener('click', openReference);
get('check-lesson').addEventListener('click', async () => {
  const model = lesson;
  try {
    const issues = await findIssues(model.slides.some(({ objects }) => objects.some(({ content }) => isLectureApp(content))));
    if (model === lesson) checkDialog.open(model, issues);
  } catch (error) { say('error-apps', error); }
});
get('ai-guide').addEventListener('click', async () => {
  try {
    const embedded = get('lecture-guide');
    const response = embedded ? null : await fetch('../../docs/EEVL-LECTURE-AI.md');
    if (response && !response.ok) throw new Error(response.statusText);
    const text = embedded ? JSON.parse(embedded.textContent) : await response.text();
    try {
      await navigator.clipboard.writeText(text);
      say('ai-guide-copied');
    } catch {
      // Some browsers do not let a local file use the clipboard.
      downloadBlob(new Blob([text], { type: 'text/markdown' }), 'guia-ia-eevl-lecture.md');
      say('ai-guide-saved');
    }
  } catch (error) { say('error-copy', error); }
});
get('organize').addEventListener('click', () => {
  get('grid-list').replaceChildren(...lesson.slides.map((slide, index) => slideItem(slide, index, true)));
  get('slide-grid').showModal();
});
get('close-grid').addEventListener('click', () => get('slide-grid').close());
get('save-lesson').addEventListener('click', save);
get('present').addEventListener('click', () => void present());
get('read').addEventListener('click', () => void present(true));
get('theme').addEventListener('click', () => { if (get('theme').getAttribute('aria-pressed') === 'true') toolbar.showPanel('inspector', true); });
get('undo').addEventListener('click', () => { editor.undo(); render(); });
get('redo').addEventListener('click', () => { editor.redo(); render(); });
get('add-slide').addEventListener('click', () => {
  const id = nextLectureId(lesson, 'slide');
  slideId = id;
  clearSelection();
  edit(draft => draft.slides.push({ id, title: `${label('slide')} ${draft.slides.length + 1}`, objects: [] }));
  themes.show(false);
  get('workspace').scrollTo(0, 0);
  revealProperties();
  get('slide-title').select();
});
get('earlier').addEventListener('click', () => reorder(-1));
get('later').addEventListener('click', () => reorder(1));
get('duplicate-slide').addEventListener('click', () => placeSlide(duplicateLectureSlide(currentSlide(), lesson)));
get('templates').addEventListener('click', () => templateDialog.open(lesson, name => {
  const current = currentSlide();
  const slide = lectureTemplateSlide(name, lesson);
  const empty = !current.objects.length;
  // The address of the slide and its theme stay, and so does a title that someone wrote.
  const given = messages.slide.some(word => new RegExp(`^${word} \\d+$`).test(current.title)) ? slide.title : current.title;
  placeSlide(empty ? { ...slide, id: current.id, title: given, ...(current.theme ? { theme: current.theme } : {}) } : slide, empty);
}));
get('delete-slide').addEventListener('click', () => {
  if (lesson.slides.length < 2) return;
  const index = lesson.slides.indexOf(currentSlide());
  if (edit(draft => { draft.slides.splice(index, 1); })) {
    themes.show(false);
    get('slide-title').focus();
  }
});
get('add-text').addEventListener('click', () => addObject('texto', { tag: 'p', attrs: {}, children: [label('added-text')] }));
get('add-equation').addEventListener('click', () => addObject('equacao', { tag: 'p', attrs: {}, children: [
  { tag: 'code', attrs: { 'data-math': 'display' }, children: ['v(t) = V_0\\, e^{-t/\\tau}'] },
] }));
get('add-code').addEventListener('click', () => addObject('codigo', { tag: 'pre', attrs: {}, children: [
  { tag: 'code', attrs: {}, children: [label('added-code')] },
] }));
function addShape(prefix, shape, width, height) {
  const { objects } = currentSlide();
  const step = objects.filter(({ content }) => isLectureShape(content)).length % 8 * 24;
  const layer = Math.max(0, ...objects.map(({ layout }) => layout?.layer ?? 0));
  addObject(prefix, { tag: 'div', attrs: { 'data-shape': shape }, children: [] }, slideId, { x: 280 + step, y: 120 + step, width, height, layer });
}
get('add-shape').addEventListener('click', () => addShape('forma', 'box', 220, 96));
get('add-arrow').addEventListener('click', () => addShape('seta', 'arrow', 220, 16));
get('workspace').addEventListener('click', event => {
  if (!objectId || event.target.closest('.stage-object, .inline-edit')) return;
  editor.endGroup();
  clearSelection();
  canvas.select(null, null);
  inspector();
});
get('add-reading').addEventListener('click', () => addObject('leitura', { tag: 'p', attrs: {}, children: [label('added-text')] }, slideId, null, 'reading'));
get('add-app').addEventListener('click', () => void appDialog.open(content => addObject(isLectureApp(content) ? 'aplicativo' : 'link', content)));
get('add-image').addEventListener('click', () => get('image-file').click());
get('image-file').addEventListener('change', async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    say('error-image', true);
    return;
  }
  const version = loadVersion;
  const slide = slideId;
  const vector = file.type === 'image/svg+xml';
  let removed = 0;
  const reader = new FileReader();
  reader.onload = () => {
    if (version !== loadVersion) return;
    addObject('imagem', { tag: 'img', attrs: { src: reader.result, alt: '' }, children: [] }, slide);
    if (removed) say('svg-cleaned');
  };
  reader.onerror = () => { if (version === loadVersion) say('error-image', reader.error); };
  if (!vector) { reader.readAsDataURL(file); return; }
  try {
    const clean = cleanLectureSvg(await file.text(), window);
    ({ removed } = clean);
    reader.readAsDataURL(new Blob([clean.svg], { type: 'image/svg+xml' }));
  } catch (error) { if (version === loadVersion) say('error-image', error); }
});

bindTitle('lesson-title', 'lesson');
bindTitle('slide-title', 'slide');
document.addEventListener('keydown', event => {
  if (event.key === 'F5' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    void present();
    return;
  }
  // On the object itself, not in a field or handle.
  const onObject = !!objectId && document.activeElement?.dataset?.object === objectId;
  if (onObject && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); removeObject(); return; }
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 's') { event.preventDefault(); void save(); return; }
  if (document.activeElement?.closest('input, textarea, select')) return;
  if (key === 'd' && objectId && !document.querySelector('dialog[open]')) { event.preventDefault(); duplicateObject(); return; }
  if (key === 'z' || key === 'y') {
    event.preventDefault();
    if (key === 'y' || event.shiftKey) editor.redo();
    else editor.undo();
    render();
    if (objectId) canvas.focus(objectId);
  }
});
translate();
install(themes.start(blank()), 'aula.html');
get('status').textContent = '';
// Examples open by address too, as in the other EEVL applications.
if (new URLSearchParams(location.search).get('example') === 'sistemas-arquivos') void openReference();
