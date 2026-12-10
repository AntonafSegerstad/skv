import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateCatalog } from './public/catalog.mjs';
import { createShop } from './shop.mjs';

const seed = new URL('./data/catalog.json', import.meta.url);
const storageData = new URL('./data/storage-connections.json', import.meta.url);
const assets = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['public/app.mjs', 'text/javascript; charset=utf-8']],
  ['/navigation.mjs', ['public/navigation.mjs', 'text/javascript; charset=utf-8']],
  ['/shop.mjs', ['public/shop.mjs', 'text/javascript; charset=utf-8']],
  ['/welcome.mjs', ['public/welcome.mjs', 'text/javascript; charset=utf-8']],
  ['/catalog.mjs', ['public/catalog.mjs', 'text/javascript; charset=utf-8']],
  ['/compatibility.mjs', ['public/compatibility.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['public/styles.css', 'text/css; charset=utf-8']],
  ['/julverkstad.jpg', ['public/julverkstad.jpg', 'image/jpeg']],
  ['/jingle-bells.wav', ['public/jingle-bells.wav', 'audio/wav']],
  ['/jingle-bells-intro.wav', ['public/jingle-bells-intro.wav', 'audio/wav']],
  ['/fonts/vt323.ttf', ['design/80s/fonts/VT323-Regular.ttf', 'font/ttf']],
  ['/fonts/ibm-plex-mono.ttf', ['design/80s/fonts/IBMPlexMono-Regular.ttf', 'font/ttf']],
]);
const readJson = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));

const publicFields = {
  cpu: ['socket', 'cores', 'threads', 'boost_ghz', 'tdp_w', 'supported_chipsets', 'ram_type'],
  gpu: ['vram_gb', 'length_mm', 'tgp_w'],
  motherboard: ['socket', 'chipset', 'form_factor', 'ram_type', 'ram_slots', 'ram_max_gb', 'm2_slots',
    'pcie_gen', 'storage_connections', 'storage_connections_source'],
  ram: ['ram_type', 'capacity_gb', 'kit', 'speed_mtps'],
  storage: ['interface', 'form_factor', 'capacity_gb'],
  psu: ['wattage_w', 'form_factor', 'efficiency'],
  case: ['form_factor', 'supports_form_factors', 'max_gpu_length_mm', 'max_cpu_cooler_mm'],
};

const pick = (record, fields) => Object.fromEntries(fields.filter(field => Object.hasOwn(record, field))
  .map(field => [field, record[field]]));

function publicCatalog(catalog) {
  return Object.fromEntries(Object.entries(publicFields).map(([category, fields]) => [
    category,
    catalog[category].map(part => {
      const product = pick(part, ['id', 'vendor', 'model', 'source', ...fields]);
      if (Array.isArray(product.storage_connections)) {
        product.storage_connections = product.storage_connections.map(connection =>
          pick(connection, ['name', 'interface', 'available', 'm2_sizes', 'pcie_gen']));
      }
      return product;
    }),
  ]));
}

function send(response, status, contentType, body) {
  response.writeHead(status, { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  response.end(body);
}

const json = (response, status, data) => send(response, status, 'application/json; charset=utf-8', JSON.stringify(data));

function sendAudio(response, audio, range) {
  response.setHeader('Accept-Ranges', 'bytes');
  if (!range) return send(response, 200, 'audio/wav', audio);

  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (match && (match[1] || match[2])) {
    const [, first, last] = match;
    const start = first ? Number(first) : Math.max(0, audio.length - Number(last));
    const end = first && last ? Math.min(Number(last), audio.length - 1) : audio.length - 1;
    if (start <= end) {
      response.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + audio.length);
      response.setHeader('Content-Length', end - start + 1);
      return send(response, 206, 'audio/wav', audio.subarray(start, end + 1));
    }
  }
  response.setHeader('Content-Range', 'bytes */' + audio.length);
  return send(response, 416, 'audio/wav', '');
}

export function createApp({
  catalogPath = process.env.CATALOG_PATH || seed,
  catalogUrl = process.env.CATALOG_API_URL || '/api/catalog',
  allowedOrigin = process.env.CATALOG_ALLOWED_ORIGIN,
  databasePath = ':memory:',
  delivery,
  now = Date.now,
  publicOrigin,
} = {}) {
  const secureCookies = publicOrigin?.startsWith('https://') ?? false;
  const apiAddress = new URL(catalogUrl, 'http://localhost');
  if (!['http:', 'https:'].includes(apiAddress.protocol) || apiAddress.username || apiAddress.password) {
    throw new Error('Ogiltig katalogadress.');
  }
  const connectSources = "'self'" + (catalogUrl === '/api/catalog' ? '' : ' ' + apiAddress.origin);
  const loadCatalog = async () => {
    const catalog = validateCatalog(await readJson(catalogPath));
    if (catalogPath === seed) {
      const supplemental = await readJson(storageData);
      for (const board of catalog.motherboard) {
        if (Object.hasOwn(supplemental, board.id)) {
          const entry = supplemental[board.id];
          board.storage_connections = entry.connections;
          board.storage_connections_source = entry.source;
        }
      }
      validateCatalog(catalog);
    }
    return catalog;
  };
  const shop = createShop({
    databasePath, delivery, now, publicOrigin, secureCookies, json,
    loadCatalog: catalogUrl === '/api/catalog' ? loadCatalog : async () => { throw new Error('Varukorgen kräver samma katalogkälla.'); },
  });
  const server = createServer(async (request, response) => {
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src " + connectSources);
    if (secureCookies) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const path = request.url.split('?')[0];
    if (path.startsWith('/api/shop/')) return shop.handle(request, response, path.slice('/api/shop/'.length));
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return json(response, 405, { error: 'Metoden stöds inte.' });
    }
    if (path === '/api/catalog') {
      if (allowedOrigin) {
        response.setHeader('Vary', 'Origin');
        if (request.headers.origin === allowedOrigin) response.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      }
      try {
        return json(response, 200, publicCatalog(await loadCatalog()));
      } catch {
        return json(response, 503, { error: 'Katalogen är tillfälligt otillgänglig.' });
      }
    }
    if (path === '/config.json') return json(response, 200, { catalogUrl });
    const asset = assets.get(path);
    if (!asset) return json(response, 404, { error: 'Sidan finns inte.' });
    try {
      const body = await readFile(new URL(asset[0], import.meta.url));
      if (asset[1] === 'audio/wav') return sendAudio(response, body, request.headers.range);
      return send(response, 200, asset[1], body);
    } catch {
      return json(response, 500, { error: 'Sidan kunde inte läsas.' });
    }
  });
  server.once('close', shop.close);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  const production = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  const configuredOrigin = process.env.PUBLIC_ORIGIN;
  const publicOrigin = configuredOrigin ? new URL(configuredOrigin).origin : undefined;
  if (production && (!publicOrigin?.startsWith('https://') || !process.env.DATABASE_PATH || !process.env.DELIVERY_CONFIG_PATH)) {
    throw new Error('Drift kräver PUBLIC_ORIGIN med HTTPS, en beständig DATABASE_PATH och DELIVERY_CONFIG_PATH.');
  }
  const databasePath = resolve(process.env.DATABASE_PATH || 'var/kretsverket-booking.sqlite');
  await mkdir(dirname(databasePath), { recursive: true });
  const delivery = process.env.DELIVERY_CONFIG_PATH ? await readJson(resolve(process.env.DELIVERY_CONFIG_PATH)) :
    await readJson(new URL('./data/delivery.json', import.meta.url));
  createApp({ databasePath, delivery, publicOrigin }).listen(port, process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    () => console.log('Kretsverket körs på ' + (publicOrigin || 'http://localhost:' + port)));
}
