// Serves dist-wiki/ as GitHub Pages does, for the test of the demo: under /bluebanquise-ui/, a folder
// by its index.html, a file without its .html, and 404.html with the status 404 for the rest.
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const [root, base, port] = process.argv.slice(2);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};
const stat = (path) => statSync(join(root, path), { throwIfNoEntry: false });

createServer((request, response) => {
  const send = (status, file) => {
    response.writeHead(status, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    });
    response.end(readFileSync(join(root, file)));
  };
  const { pathname, search } = new URL(request.url, 'http://localhost');
  // normalize: the path of a request stays under the root.
  const path = normalize(`/${decodeURIComponent(pathname).slice(base.length)}`);
  if (!pathname.startsWith(base)) return send(404, '404.html');
  if (stat(path)?.isFile()) return send(200, path);
  if (stat(`${path}.html`)?.isFile()) return send(200, `${path}.html`);
  if (stat(join(path, 'index.html'))?.isFile()) {
    if (path.endsWith('/')) return send(200, join(path, 'index.html'));
    response.writeHead(301, { Location: `${pathname}/${search}` });
    return response.end();
  }
  return send(404, '404.html');
}).listen(Number(port));
