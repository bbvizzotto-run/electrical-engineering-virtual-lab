// The mark left in the place of a content that did not come: [Image: what it shows]. No DOM here.

/** Names by language, as the import writes them. */
export const LECTURE_STAND_INS = Object.freeze({
  pt: Object.freeze({ image: 'Imagem', drawing: 'Desenho', video: 'Vídeo', audio: 'Áudio', canvas: 'Gráfico interativo', iframe: 'Página incorporada', other: 'Conteúdo incorporado' }),
  en: Object.freeze({ image: 'Image', drawing: 'Drawing', video: 'Video', audio: 'Audio', canvas: 'Interactive graphic', iframe: 'Embedded page', other: 'Embedded content' }),
  es: Object.freeze({ image: 'Imagen', drawing: 'Dibujo', video: 'Video', audio: 'Audio', canvas: 'Gráfico interactivo', iframe: 'Página incrustada', other: 'Contenido incrustado' }),
});

// The instructions for an AI ask for "Figura".
const NAMES = [...new Set([...Object.values(LECTURE_STAND_INS).flatMap(Object.values), 'Figura', 'Figure'])];
const MARK = new RegExp(`^\\[((?:${NAMES.join('|')})(?:\\s+\\d+)?(?:\\s*:[^\\]]*)?)\\]$`, 'iu');

/** What is still to insert, when the text is only this mark, or null. Any other text in brackets is a text. */
export const lectureStandIn = text => MARK.exec(text.replace(/\s+/g, ' ').trim())?.[1].trim() ?? null;
