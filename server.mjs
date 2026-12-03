import { createServer } from 'node:http';
import { access, copyFile, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const categories = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case'];
const mimeTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

function isValidCatalog(data) {
  return data && typeof data === 'object' && categories.every((category) => Array.isArray(data[category]));
}

async function readCatalog(catalogPath) {
  const data = JSON.parse(await readFile(catalogPath, 'utf8'));
  if (!isValidCatalog(data)) throw new Error('invalid catalog');
  return data;
}

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(body);
}

export function createApp({ catalogPath = join(root, 'data', 'runtime-catalog.json'), publicPath = join(root, 'public') } = {}) {
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/api/catalog') {
      try {
        send(response, 200, JSON.stringify(await readCatalog(catalogPath)));
      } catch {
        send(response, 500, JSON.stringify({ error: 'Katalogdata är ogiltig.' }));
      }
      return;
    }
    if (request.method !== 'GET') {
      send(response, 405, JSON.stringify({ error: 'Metoden stöds inte.' }));
      return;
    }
    if (url.pathname === '/src/compatibility.mjs') {
      try {
        send(response, 200, await readFile(join(root, 'src', 'compatibility.mjs')), 'text/javascript; charset=utf-8');
      } catch {
        send(response, 404, 'Filen hittades inte.', 'text/plain; charset=utf-8');
      }
      return;
    }
    if (url.pathname.startsWith('/fonts/')) {
      const fontName = url.pathname.slice('/fonts/'.length);
      if (!['Arimo-Variable.ttf', 'IBMPlexMono-Regular.ttf'].includes(fontName)) {
        send(response, 404, 'Filen hittades inte.', 'text/plain; charset=utf-8');
        return;
      }
      try {
        send(response, 200, await readFile(join(root, 'design', '90s', 'fonts', fontName)), 'font/ttf');
      } catch {
        send(response, 404, 'Filen hittades inte.', 'text/plain; charset=utf-8');
      }
      return;
    }
    const requested = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const filePath = normalize(join(publicPath, requested));
    if (!filePath.startsWith(normalize(publicPath))) {
      send(response, 404, 'Sidan hittades inte.', 'text/plain; charset=utf-8');
      return;
    }
    try {
      const content = await readFile(filePath);
      send(response, 200, content, mimeTypes[extname(filePath)] ?? 'application/octet-stream');
    } catch {
      send(response, 404, 'Sidan hittades inte.', 'text/plain; charset=utf-8');
    }
  });
}

export async function ensureRuntimeCatalog() {
  const runtimePath = join(root, 'data', 'runtime-catalog.json');
  try {
    await access(runtimePath, constants.F_OK);
  } catch {
    await copyFile(join(root, 'data', 'catalog.json'), runtimePath);
  }
  return runtimePath;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const catalogPath = await ensureRuntimeCatalog();
  const server = createApp({ catalogPath });
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Kretsverket kör på http://localhost:${port}`));
}
