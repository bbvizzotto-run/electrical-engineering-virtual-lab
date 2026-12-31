"""What is in each public presentation, read straight from its XML: python3 -I truth.py <folder> > truth.json. The text of a slide is all its a:t, without what is only for who does not know the content (mc:Fallback)."""
import json, re, sys, zipfile
from pathlib import Path
from lxml import etree

A, P, MC, R = ('{http://schemas.openxmlformats.org/' + x + '}' for x in ('drawingml/2006/main', 'presentationml/2006/main', 'markup-compatibility/2006', 'officeDocument/2006/relationships'))
found = {}
for path in sorted(Path(sys.argv[1]).rglob('*.pptx')):
    try:
        with zipfile.ZipFile(path) as z:
            parse = lambda name: etree.fromstring(z.read(name), etree.XMLParser(resolve_entities=False, no_network=True))
            rels = {r.get('Id'): r.get('Target') for r in parse('ppt/_rels/presentation.xml.rels')}
            slides = [rels[s.get(R + 'id')] for s in parse('ppt/presentation.xml').iter(P + 'sldId')]
            text, pictures = [], 0
            for target in slides:
                root = parse(('ppt/' + target).replace('ppt//ppt/', 'ppt/') if not target.startswith('/') else target[1:])
                for other in list(root.iter(MC + 'Fallback')): other.getparent().remove(other)
                text += [t.text or '' for t in root.iter(A + 't')]; pictures += sum(1 for _ in root.iter(P + 'pic'))
            found[str(path.relative_to(sys.argv[1]))] = {'slides': len(slides), 'text': re.sub(r'\s+', '', ''.join(text)), 'pictures': pictures, 'bytes': path.stat().st_size}
    except Exception as error: found[str(path.relative_to(sys.argv[1]))] = {'error': type(error).__name__, 'bytes': path.stat().st_size}
print(json.dumps(found, ensure_ascii=False))
