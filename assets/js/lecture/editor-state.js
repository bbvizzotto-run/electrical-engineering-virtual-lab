import { LECTURE_VERSION, validateLecture } from './document.js';
import { lectureIds, lectureReferenced } from './numbering.js';

export function blankLecture(lang, title, slideTitle) {
  return { version: LECTURE_VERSION, lang, title, slides: [{ id: 'slide-1', title: slideTitle, objects: [] }] };
}

/** A free id. One that a reference still points to is not free: the reference would take the new object for the one that was removed. */
export function nextLectureId(lesson, prefix, taken = []) {
  const used = new Set([...lectureIds(lesson), ...lectureReferenced(lesson), ...taken]);
  let number = 1;
  while (used.has(`${prefix}-${number}`)) number++;
  return `${prefix}-${number}`;
}

/**
 * A copy that nothing shares with the original but its texts, which never change. An image or the audio of a narration has megabytes,
 * and structuredClone would write them again in each of the steps that can be undone.
 */
export function copyLecture(value) {
  if (Array.isArray(value)) return value.map(copyLecture);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyLecture(item)]));
}
/** The same content in the same order, as the texts of JSON.stringify would tell. */
function isSameLecture(one, other) {
  if (one === other) return true;
  if (!one || !other || typeof one !== 'object' || typeof other !== 'object' || Array.isArray(one) !== Array.isArray(other)) return false;
  const [keys, others] = [one, other].map(item => Object.keys(item).filter(key => item[key] !== undefined));
  return keys.length === others.length && keys.every((key, index) => key === others[index] && isSameLecture(one[key], other[key]));
}

export function createLectureEditor(initial, limit = 40) {
  const undo = [];
  const redo = [];
  let serial = 0;
  let current = snapshot(initial);
  let saved = current.revision;
  let lastGroup = null;

  function snapshot(model) {
    validateLecture(model);
    return { revision: ++serial, model: copyLecture(model) };
  }

  return {
    get model() { return copyLecture(current.model); },
    get revision() { return current.revision; },
    get dirty() { return current.revision !== saved; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    change(operation, group = null) {
      const draft = copyLecture(current.model);
      operation(draft);
      if (isSameLecture(draft, current.model)) return false;
      const next = snapshot(draft);
      if (group === null || group !== lastGroup) {
        undo.push(current);
        if (undo.length > limit) undo.shift();
      }
      lastGroup = group;
      redo.length = 0;
      current = next;
      return true;
    },
    open(model, { unsaved = false } = {}) {
      current = snapshot(model);
      undo.length = 0;
      redo.length = 0;
      saved = unsaved ? null : current.revision;
      lastGroup = null;
    },
    endGroup() { lastGroup = null; },
    markSaved(revision = current.revision) { saved = revision; lastGroup = null; },
    undo() {
      if (!undo.length) return;
      redo.push(current);
      current = undo.pop();
      lastGroup = null;
    },
    redo() {
      if (!redo.length) return;
      undo.push(current);
      current = redo.pop();
      lastGroup = null;
    },
  };
}

export function lectureNodeAt(node, path) {
  return path.reduce((part, index) => part.children[index], node);
}

export function lectureTextPaths(node, path = []) {
  if (typeof node === 'string') return [{ path, value: node }];
  return node.children.flatMap((child, index) => lectureTextPaths(child, [...path, index]));
}
