// Serves the study with the policy of the Lecture editor. The library is not in this repository: `library` is the folder of the npm package.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url)), here = fileURLToPath(new URL('.', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json' };
export const editorPolicy = async () => /Content-Security-Policy" content="([^"]+)"/.exec(await readFile(join(root, 'experiments/lecture-l2/index.html'), 'utf8'))[1];

export async function serve(library, policy) {
  const places = [['/lib/', library], ['/fonts/', join(root, 'assets/vendor/katex/fonts')], ['/katex/', join(root, 'assets/vendor/katex')], ['/', here]];
  const server = http.createServer(async (request, response) => {
    try {
      const { pathname, searchParams } = new URL(request.url, 'http://x'), path = normalize(decodeURIComponent(pathname));
      const [prefix, folder] = places.find(([start]) => path.startsWith(start));
      const body = await readFile(join(folder, path.slice(prefix.length) || 'page.html'));
      // Only for the comparison of the drawings: the same page with the attributes allowed.
      const rules = searchParams.get('attributes') === '1' ? `${policy}; style-src-attr 'unsafe-inline'` : policy;
      response.writeHead(200, { 'content-type': `${MIME[extname(path)] ?? 'text/html'}; charset=utf-8`, 'content-security-policy': rules, 'cache-control': 'no-store' }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  const port = await new Promise(done => server.listen(0, '127.0.0.1', () => done(server.address().port)));
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}
