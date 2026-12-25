// i18n.js of an application inside the file of the lesson: one language, the one of the lesson.
import {language, messages} from './data.js';

export {language};
export const t = key => messages[key] ?? key;
