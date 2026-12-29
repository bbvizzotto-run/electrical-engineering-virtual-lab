// The fonts of a still picture of an application (lesson-picture.js). An application in the file of a lesson has none: there,
// lecture/embedded/fonts.js takes the place of this module.

/** The letters that the page loaded, among the `families` that it uses, as the rules of a style with their files inside. */
export async function pictureFonts(document, families) {
  const used = [...families].join(',').replace(/["']/g, '').toLowerCase().split(',').map(name => name.trim());
  const clean = name => name.replace(/["']/g, '').toLowerCase();
  const loaded = [...document.fonts ?? []].filter(face => face.status === 'loaded' && used.includes(clean(face.family)));
  if (!loaded.length) return '';
  const rules = [];
  const visit = (list, base) => { for (const rule of list) {
    if (rule.cssRules) visit(rule.cssRules, base);
    else if (rule.style?.src !== undefined || rule.style?.getPropertyValue?.('src')) rules.push({ style: rule.style, base });
    else if (rule.styleSheet) { try { visit(rule.styleSheet.cssRules, rule.styleSheet.href ?? base); } catch { /* another site */ } }
  } };
  for (const sheet of document.styleSheets) { try { visit(sheet.cssRules, sheet.href ?? document.baseURI); } catch { /* another site */ } }
  const weight = value => ({ normal: '400', bold: '700' })[value || 'normal'] ?? value;
  const parts = await Promise.all(loaded.map(async face => {
    const rule = rules.find(({ style }) => clean(style.getPropertyValue('font-family')) === clean(face.family) && weight(style.getPropertyValue('font-weight')) === weight(face.weight)
      && (style.getPropertyValue('font-style') || 'normal') === face.style && (style.getPropertyValue('unicode-range') || 'U+0-10FFFF').toUpperCase() === face.unicodeRange.toUpperCase());
    const address = rule && /url\((["']?)([^"')]+)\1\)/.exec(rule.style.getPropertyValue('src'))?.[2];
    if (!address) return '';
    try {
      const bytes = new Uint8Array(await (await fetch(new URL(address, rule.base))).arrayBuffer());
      let characters = '';
      for (let at = 0; at < bytes.length; at += 8192) characters += String.fromCharCode(...bytes.subarray(at, at + 8192));
      return `@font-face{font-family:"${clean(face.family) && face.family.replace(/["']/g, '')}";font-weight:${face.weight};font-style:${face.style};${face.unicodeRange && face.unicodeRange !== 'U+0-10FFFF' ? `unicode-range:${face.unicodeRange};` : ''}src:url(data:font/woff2;base64,${btoa(characters)})}`;
    } catch { return ''; }
  }));
  return parts.join('');
}
