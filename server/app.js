// HTTP-server: katalog-API + statiska filer. Inga externa beroenden.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCatalogStore } from './catalogStore.js';
import { openDb } from './db.js';
import { createAccountApi } from './accountApi.js';
import { deliveryPlan, slotAvailability } from '../shared/delivery.js';
import { securityHeaders } from './security.js';
import { evaluateBuild, summarize } from '../shared/build.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STATIC_DIRS = { '/shared/': resolve(ROOT, 'shared'), '/': resolve(ROOT, 'public') };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const MAX_BODY = 64 * 1024;

export function createApp({ catalogFile, seedFile, supplementFile, presetsFile, deliveryFile, dbFile = ':memory:', corsOrigin = '', apiBaseUrl = '', secureCookies = false, forceHttps = false, trustProxy = false, rateLimits = {}, now = () => new Date() }) {
  const store = createCatalogStore({ catalogFile, seedFile, supplementFile, presetsFile, deliveryFile });
  const db = openDb(dbFile);
  let accountApi; // skapas nedan när hjälpfunktionerna finns

  function cors(req, res) {
    if (!corsOrigin) return;
    const origin = req.headers.origin;
    const allowed = corsOrigin === '*' ? '*' : corsOrigin.split(',').map((s) => s.trim()).includes(origin) ? origin : null;
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', allowed);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
  }

  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  async function readJsonBody(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) { const e = new Error('too-large'); e.status = 413; throw e; }
      chunks.push(c);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  async function serveStatic(pathname, res) {
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { decoded = null; }
    if (decoded && !decoded.includes('\0')) {
      for (const [prefix, dir] of Object.entries(STATIC_DIRS)) {
        if (!decoded.startsWith(prefix)) continue;
        let rel = decoded.slice(prefix.length);
        if (rel === '' || rel.endsWith('/')) rel += 'index.html';
        const file = resolve(dir, rel);
        if (!file.startsWith(dir + sep)) break; // sökväg utanför tillåten mapp
        try {
          const data = await readFile(file);
          res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
          res.end(data);
          return;
        } catch { break; }
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Sidan finns inte.');
  }

  accountApi = createAccountApi({ db, store, json, readJsonBody, corsOrigin, secureCookies, trustProxy, rateLimits, now });

  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    try {
      // KR-050: i drift bakom proxy (t.ex. Render) skickas okrypterade anrop vidare till HTTPS – även API-anrop
      if (forceHttps && req.headers['x-forwarded-proto'] === 'http') {
        res.writeHead(308, { Location: `https://${req.headers.host}${req.url}` });
        res.end();
        return;
      }
      // Säkerhetshuvuden. HSTS bara när anslutningen är krypterad (KR-050).
      securityHeaders(res, { https: secureCookies || req.headers['x-forwarded-proto'] === 'https', apiBaseUrl });
      cors(req, res);
      if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) { res.writeHead(204); res.end(); return; }

      if (pathname === '/api/catalog' && req.method === 'GET') {
        const r = store.get();
        return r.ok ? json(res, 200, r.catalog) : json(res, 503, { error: `Katalogen är inte tillgänglig just nu. ${r.error}` });
      }

      if (pathname === '/api/presets' && req.method === 'GET') {
        const r = store.getPresets();
        return r.ok ? json(res, 200, { presets: r.presets }) : json(res, 503, { error: 'Färdiga byggen är inte tillgängliga just nu.' });
      }

      if (pathname === '/api/delivery/slots' && req.method === 'GET') {
        const d = store.getDelivery();
        if (!d.ok) return json(res, 503, { error: 'Leveranstiderna är inte tillgängliga just nu.' });
        const n = Number(new URL(req.url, 'http://localhost').searchParams.get('computers') ?? 1);
        const computers = Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1;
        const c = d.config;
        const plan = deliveryPlan(c, now());
        return json(res, 200, {
          date: plan.date, deadline: plan.deadline.toISOString(), bookable: plan.bookable, computers,
          slots: slotAvailability(c, plan, db.bookedOn(plan.date), computers),
          blackouts: c.blackouts, maxComputersPerTrip: c.maxComputersPerTrip,
          assembly: c.assembly, giftWrap: c.giftWrap, paymentTermsDays: c.invoice.paymentTermsDays,
        });
      }

      if (pathname === '/api/build/validate' && req.method === 'POST') {
        let body;
        try { body = await readJsonBody(req); } catch (e) { return e.status === 413 ? json(res, 413, { error: 'Anropet är för stort.' }) : json(res, 400, { error: 'Ogiltig begäran: förväntade JSON.' }); }
        if (!body || typeof body !== 'object' || !body.selection || typeof body.selection !== 'object' || Array.isArray(body.selection)) {
          return json(res, 400, { error: 'Ogiltig begäran: "selection" måste vara ett objekt.' });
        }
        const r = store.get();
        if (!r.ok) return json(res, 503, { error: 'Katalogen är inte tillgänglig, bygget kan inte kontrolleras.' });
        const summary = summarize(evaluateBuild(body.selection, r.catalog));
        return json(res, summary.unknownIds.length ? 422 : 200, summary);
      }

      if ((pathname.startsWith('/api/account/') || pathname.startsWith('/api/orders')) && (await accountApi(req, res, pathname))) return;

      if (pathname.startsWith('/api/')) return json(res, 404, { error: 'Okänd API-adress.' });

      if (pathname === '/config.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`window.KRETS_CONFIG = ${JSON.stringify({ apiBaseUrl })};\n`);
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
      await serveStatic(pathname, res);
    } catch (err) {
      console.error('[server] fel vid', req.method, pathname, err?.code ?? err?.name ?? 'okänt');
      if (!res.headersSent) json(res, 500, { error: 'Ett internt fel uppstod.' });
      else res.end();
    }
  });
  // DoS: tidsgränser för långsamma anrop (t.ex. slowloris)
  server.requestTimeout = 30000;
  server.headersTimeout = 20000;
  server.on('close', () => db.close());
  return server;
}
