import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { getCatalog } from './src/catalog.mjs';
import { checkCompatibility, validateSelectedIds } from './src/check-compatibility.mjs';
import { addBuildToCart, getCart, removeBuildFromCart, resetCart } from './src/cart.mjs';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = join(process.cwd(), 'public');
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.ttf': 'font/ttf', '.json': 'application/json; charset=utf-8'
};
let cachedCatalog = null;
let catalogCacheExpiresAt = 0;

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body));
}

async function readJson(request) {
  let text = '';
  for await (const chunk of request) text += chunk;
  try { return JSON.parse(text); } catch { throw new Error('Ogiltigt JSON-format.'); }
}

async function loadCatalog(response) {
  try {
    if (cachedCatalog && Date.now() < catalogCacheExpiresAt) return cachedCatalog;
    cachedCatalog = await getCatalog();
    catalogCacheExpiresAt = Date.now() + 60_000;
    return cachedCatalog;
  }
  catch { send(response, 503, { error: 'Katalogen kan inte laddas just nu. Försök igen.' }); return null; }
}

async function serveStatic(pathname, response) {
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = normalize(join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) return send(response, 404, 'Sidan finns inte.', 'text/plain; charset=utf-8');
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('Not a file');
    send(response, 200, await readFile(filePath), CONTENT_TYPES[extname(filePath)] || 'application/octet-stream');
  } catch { send(response, 404, 'Sidan finns inte.', 'text/plain; charset=utf-8'); }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (request.method === 'GET' && url.pathname === '/api/catalog') {
    const catalog = await loadCatalog(response);
    if (catalog) send(response, 200, { components: catalog });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/cart') return send(response, 200, { items: getCart() });
  if (request.method === 'DELETE' && url.pathname === '/api/cart') { resetCart(); return send(response, 204, ''); }
  if (request.method === 'DELETE' && url.pathname.startsWith('/api/cart/')) {
    const id = decodeURIComponent(url.pathname.slice('/api/cart/'.length));
    return send(response, removeBuildFromCart(id) ? 204 : 404, '');
  }
  if (request.method === 'POST' && url.pathname === '/api/availability') {
    try {
      const catalog = await loadCatalog(response);
      if (!catalog) return;
      const body = await readJson(request);
      const selected = validateSelectedIds(body.selectedComponentIds, catalog);
      const availability = Object.fromEntries(catalog.map((candidate) => {
        const otherSelections = selected.filter((component) => component.category !== candidate.category);
        return [candidate.id, checkCompatibility([...otherSelections, candidate]).errors.length === 0];
      }));
      return send(response, 200, { availability });
    } catch (error) { return send(response, 400, { error: error.message }); }
  }
  if (request.method === 'POST' && (url.pathname === '/api/compatibility' || url.pathname === '/api/cart')) {
    try {
      const catalog = await loadCatalog(response);
      if (!catalog) return;
      const body = await readJson(request);
      const selected = validateSelectedIds(body.selectedComponentIds, catalog);
      const result = checkCompatibility(selected);
      if (url.pathname === '/api/compatibility') return send(response, 200, result);
      if (result.status !== 'Kompatibelt') return send(response, 400, { error: 'Bygget kan inte läggas i varukorgen.', result });
      return send(response, 201, { item: addBuildToCart(selected), result });
    } catch (error) { return send(response, 400, { error: error.message }); }
  }
  return serveStatic(url.pathname, response);
});

server.listen(PORT, () => console.log(`Kretsverket kör på http://localhost:${PORT}`));
