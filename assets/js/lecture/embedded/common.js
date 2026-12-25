// common.js of an application inside the file of the lesson: no catalog, update, offline copy or choice of theme and language.
import {lessonView} from '../../lesson-view.js';
import {language} from './data.js';

export async function initialize() {
  document.documentElement.dataset.theme = lessonView.theme || 'light';
  document.documentElement.lang = language;
}
