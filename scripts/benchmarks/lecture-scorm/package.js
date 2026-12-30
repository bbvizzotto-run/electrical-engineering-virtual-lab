// The .zip of a SCORM 1.2 activity with a lesson: imsmanifest.xml at the root, and one SCO. Prototype of L11k.0.
import { sha256Text } from '../../../assets/js/evlm/sha256.js';
import { createLectureAnswers } from '../../../assets/js/lecture/question-answers.js';
import { zipStore } from '../../../assets/js/zip-store.js';
import { lectureScorm } from './adapter.js';

const escaped = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** The page of buildLecturePage with the adapter before its engine, and with the hash of the adapter in its policy. */
export function lectureScormPage(page) {
  const script = `(${lectureScorm})(window, (${createLectureAnswers})());`;
  if (/<\/script|<!-{2}/i.test(script)) throw new Error('O adaptador contém um delimitador de HTML.');
  const hash = `'sha256-${btoa(String.fromCharCode(...sha256Text(script).match(/../g).map(pair => parseInt(pair, 16))))}'`;
  const engine = '<script data-eevl-lecture-player>', policy = 'script-src ';
  if (page.split(engine).length !== 2 || !page.includes(policy)) throw new Error('A página não é a de uma aula salva.');
  return page.replace(policy, () => `${policy}${hash} `).replace(engine, () => `<script data-eevl-lecture-scorm>${script}</script>\n${engine}`);
}

export const lectureScormManifest = (title, id) => `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="eevl-${id}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="aula">
    <organization identifier="aula">
      <title>${escaped(title)}</title>
      <item identifier="item-1" identifierref="pagina" isvisible="true">
        <title>${escaped(title)}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="pagina" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>
`;

export function lectureScormZip({ page, title, id }) {
  const bytes = text => new TextEncoder().encode(text);
  return zipStore([{ name: 'imsmanifest.xml', data: bytes(lectureScormManifest(title, id)) }, { name: 'index.html', data: bytes(lectureScormPage(page)) }]);
}
