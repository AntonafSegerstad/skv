'use strict';
// Kretsverket – webbserver och API. Kör: node server.js  (se README.md)
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadCatalog, CATEGORIES } = require('./lib/catalog');
const { checkBuild, blockedOptions, suggestAlternatives, randomBuild } = require('./lib/compat');
const { openDb, hashPassword, verifyPassword, sha256, transaction } = require('./lib/db');
const delivery = require('./lib/delivery');

const SESSION_DAYS = 7;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// ---------- validering (KR-039, B04) ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}
function validateProfile(body, { requirePassword }) {
  const fieldErrors = {};
  const email = str(body.email).toLowerCase();
  const name = str(body.name);
  const phone = str(body.phone);
  if (!email) fieldErrors.email = 'Ange din e-postadress.';
  else if (!EMAIL_RE.test(email) || email.length > 254) fieldErrors.email = 'Ange en e-postadress i formatet namn@exempel.se.';
  if (!name) fieldErrors.name = 'Ange ditt namn.';
  else if (name.length > 100) fieldErrors.name = 'Namnet får vara högst 100 tecken.';
  if (phone && !/^\+?[0-9 ()-]{6,20}$/.test(phone)) fieldErrors.phone = 'Telefonnumret får bara innehålla siffror, mellanslag, bindestreck och +.';
  if (requirePassword) {
    const pw = typeof body.password === 'string' ? body.password : '';
    if (pw.length < 10) fieldErrors.password = 'Lösenordet måste ha minst 10 tecken.';
    else if (pw.length > 200) fieldErrors.password = 'Lösenordet får vara högst 200 tecken.';
  }
  return { fieldErrors, value: { email, name, phone: phone || null } };
}
function validateAddress(body) {
  const fieldErrors = {};
  const v = {
    label: str(body.label).slice(0, 50) || null,
    recipient: str(body.recipient),
    street: str(body.street),
    postal_code: str(body.postal_code).replace(/\s/g, ''),
    city: str(body.city),
  };
  if (!v.recipient) fieldErrors.recipient = 'Ange mottagarens namn.';
  if (!v.street) fieldErrors.street = 'Ange gatuadress.';
  if (!/^\d{5}$/.test(v.postal_code)) fieldErrors.postal_code = 'Ange postnummer med fem siffror, till exempel 123 45.';
  if (!v.city) fieldErrors.city = 'Ange ort.';
  for (const k of ['recipient', 'street', 'city']) if (v[k].length > 100) fieldErrors[k] = 'Högst 100 tecken.';
  if (!fieldErrors.postal_code) v.postal_code = `${v.postal_code.slice(0, 3)} ${v.postal_code.slice(3)}`;
  return { fieldErrors, value: v };
}
function failIfErrors(fieldErrors) {
  if (Object.keys(fieldErrors).length) throw new HttpError(400, 'Rätta de markerade fälten.', { fields: fieldErrors });
}

function createApp({ catalog = loadCatalog(), db = openDb(), now = () => new Date(), secureCookies = false } = {}) {
  // ---------- hjälpfunktioner ----------
  function send(res, status, data, headers = {}) {
    const body = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(body);
  }
  async function readJson(req) {
    if (!/application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Skicka data som JSON.');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100_000) throw new HttpError(413, 'För stor förfrågan.');
      chunks.push(chunk);
    }
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      return parsed;
    } catch {
      throw new HttpError(400, 'Ogiltig JSON.');
    }
  }
  function parseCookies(req) {
    const out = {};
    for (const part of (req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
  }
  function sessionCookie(token, maxAge) {
    return `kv_session=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;
  }
  function currentCustomer(req) {
    const token = parseCookies(req).kv_session;
    if (!token) return null;
    const row = db
      .prepare('SELECT c.* FROM sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .get(sha256(token), now().getTime());
    return row || null;
  }
  // KR-047: skyddade uppgifter kräver inloggning även vid direkt anrop.
  function requireCustomer(req) {
    const c = currentCustomer(req);
    if (!c) throw new HttpError(401, 'Du behöver logga in för att se detta.');
    return c;
  }
  function publicCustomer(c) {
    const addresses = db
      .prepare('SELECT id, label, recipient, street, postal_code, city FROM addresses WHERE customer_id = ? ORDER BY id')
      .all(c.id);
    return {
      email: c.email,
      name: c.name,
      phone: c.phone,
      bonus: { member: !!c.bonus_member, since: c.bonus_since },
      addresses: addresses.map((a) => ({ ...a })),
    };
  }
  function createSession(res, customerId) {
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)').run(
      sha256(token),
      customerId,
      now().getTime() + SESSION_DAYS * 86400_000
    );
    res.setHeader('Set-Cookie', sessionCookie(token, SESSION_DAYS * 86400));
  }
  function bookedFor(date, routeId) {
    const r = db
      .prepare('SELECT COUNT(*) AS stops, COALESCE(SUM(load_units), 0) AS units FROM orders WHERE delivery_date = ? AND route_id = ?')
      .get(date, routeId);
    return { stops: Number(r.stops), units: Number(r.units) };
  }
  function orderView(o) {
    const build = JSON.parse(o.build_json);
    const parts = [];
    for (const { key, label } of CATEGORIES) {
      const ids = key === 'storage' ? build.storage : build[key] ? [build[key]] : [];
      for (const id of ids) {
        const c = catalog.byId.get(id);
        const quantity = key === 'ram' ? build.ram_count || 1 : 1;
        parts.push({ id, category: key, category_label: label, model: c ? c.model : '(borttagen ur katalogen)', vendor: c ? c.vendor : null, quantity });
      }
    }
    const route = delivery.findRoute(o.route_id);
    return {
      order_number: o.order_number,
      created_at: o.created_at,
      status: delivery.orderStatus(o, now()),
      assembly: !!o.assembly,
      address: JSON.parse(o.address_json),
      delivery: { date: o.delivery_date, route_id: o.route_id, start: route && route.start, end: route && route.end },
      parts,
      parts_total_ore: o.parts_total_ore,
      assembly_fee_ore: o.assembly_fee_ore,
      total_ore: o.parts_total_ore + o.assembly_fee_ore,
    };
  }
  function newOrderNumber() {
    const d = now();
    const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return `KV-${date}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

  // Katalog-API (KR-001, KR-002)
  route('GET', /^\/api\/catalog$/, () => ({
    meta: catalog.meta,
    performance_tiers: catalog.performance_tiers,
    categories: CATEGORIES.map((c) => ({ ...c, count: catalog.components[c.key].length })),
    components: catalog.components,
  }));
  route('GET', /^\/api\/catalog\/([a-z]+)$/, (req, m) => {
    const cat = CATEGORIES.find((c) => c.key === m[1]);
    if (!cat) throw new HttpError(404, `Kategorin "${m[1]}" finns inte.`);
    return { category: cat.key, label: cat.label, items: catalog.components[cat.key] };
  });
  route('GET', /^\/api\/components\/([^/]+)$/, (req, m) => {
    const c = catalog.byId.get(decodeURIComponent(m[1]));
    if (!c) throw new HttpError(404, 'Komponenten finns inte i katalogen.');
    return c;
  });
  route('GET', /^\/api\/compatibility-rules$/, () => ({ rules: catalog.meta.compatibility_rules }));

  // Bygglista (KR-006 – KR-018)
  route('POST', /^\/api\/build\/check$/, async (req) => {
    const body = await readJson(req);
    const result = checkBuild(catalog, body.build);
    if (result.status === 'invalid') return result;
    // Delar som inte passar med nuvarande val gråas ut, och konflikter får förslag på ersättare.
    return { ...result, blocked: blockedOptions(catalog, body.build), suggestions: suggestAlternatives(catalog, body.build, result) };
  });

  // Slumpat, komplett och kompatibelt bygge med ett knapptryck.
  route('POST', /^\/api\/build\/random$/, () => {
    const build = randomBuild(catalog);
    if (!build) throw new HttpError(503, 'Det gick inte att slumpa fram ett kompatibelt bygge just nu. Försök igen.');
    return { build, check: checkBuild(catalog, build) };
  });

  // Konto (KR-019 – KR-026, KR-042, KR-043)
  route('POST', /^\/api\/auth\/register$/, async (req, m, res) => {
    const body = await readJson(req);
    const { fieldErrors, value } = validateProfile(body, { requirePassword: true });
    failIfErrors(fieldErrors);
    const { hash, salt } = hashPassword(body.password);
    let id;
    try {
      id = db
        .prepare('INSERT INTO customers (email, password_hash, password_salt, name, phone, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(value.email, hash, salt, value.name, value.phone, now().toISOString()).lastInsertRowid;
    } catch (e) {
      if (/UNIQUE/.test(e.message))
        throw new HttpError(409, 'Det finns redan ett konto med den e-postadressen. Logga in i stället.', {
          fields: { email: 'E-postadressen används redan.' },
        });
      throw e;
    }
    createSession(res, Number(id));
    return [201, publicCustomer(db.prepare('SELECT * FROM customers WHERE id = ?').get(id))];
  });
  route('POST', /^\/api\/auth\/login$/, async (req, m, res) => {
    const body = await readJson(req);
    const email = str(body.email).toLowerCase();
    const pw = typeof body.password === 'string' ? body.password : '';
    const c = email ? db.prepare('SELECT * FROM customers WHERE email = ?').get(email) : null;
    // Samma meddelande oavsett om e-post eller lösenord är fel (KR-042).
    if (!c || !verifyPassword(pw, c.password_salt, c.password_hash))
      throw new HttpError(401, 'Inloggningen misslyckades. Kontrollera e-postadress och lösenord.');
    createSession(res, c.id);
    return publicCustomer(c);
  });
  route('POST', /^\/api\/auth\/logout$/, (req, m, res) => {
    const token = parseCookies(req).kv_session;
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return { ok: true };
  });
  route('GET', /^\/api\/me$/, (req) => publicCustomer(requireCustomer(req)));
  route('PUT', /^\/api\/me$/, async (req) => {
    const c = requireCustomer(req);
    const body = await readJson(req);
    const { fieldErrors, value } = validateProfile(body, { requirePassword: false });
    failIfErrors(fieldErrors);
    try {
      db.prepare('UPDATE customers SET email = ?, name = ?, phone = ? WHERE id = ?').run(value.email, value.name, value.phone, c.id);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'E-postadressen används av ett annat konto.', { fields: { email: 'E-postadressen används redan.' } });
      throw e;
    }
    return publicCustomer(db.prepare('SELECT * FROM customers WHERE id = ?').get(c.id));
  });
  route('POST', /^\/api\/me\/addresses$/, async (req) => {
    const c = requireCustomer(req);
    const { fieldErrors, value } = validateAddress(await readJson(req));
    failIfErrors(fieldErrors);
    const count = db.prepare('SELECT COUNT(*) AS n FROM addresses WHERE customer_id = ?').get(c.id).n;
    if (count >= 10) throw new HttpError(400, 'Du kan spara högst 10 adresser.');
    db.prepare('INSERT INTO addresses (customer_id, label, recipient, street, postal_code, city) VALUES (?, ?, ?, ?, ?, ?)').run(
      c.id, value.label, value.recipient, value.street, value.postal_code, value.city
    );
    return [201, publicCustomer(c)];
  });
  route('PUT', /^\/api\/me\/addresses\/(\d+)$/, async (req, m) => {
    const c = requireCustomer(req);
    const { fieldErrors, value } = validateAddress(await readJson(req));
    failIfErrors(fieldErrors);
    // KR-046: endast egna adresser
    const r = db
      .prepare('UPDATE addresses SET label = ?, recipient = ?, street = ?, postal_code = ?, city = ? WHERE id = ? AND customer_id = ?')
      .run(value.label, value.recipient, value.street, value.postal_code, value.city, Number(m[1]), c.id);
    if (!r.changes) throw new HttpError(404, 'Adressen finns inte.');
    return publicCustomer(c);
  });
  route('DELETE', /^\/api\/me\/addresses\/(\d+)$/, (req, m) => {
    const c = requireCustomer(req);
    const r = db.prepare('DELETE FROM addresses WHERE id = ? AND customer_id = ?').run(Number(m[1]), c.id);
    if (!r.changes) throw new HttpError(404, 'Adressen finns inte.');
    return publicCustomer(c);
  });
  // Bonus (B06: gå med / avsluta)
  route('PUT', /^\/api\/me\/bonus$/, async (req) => {
    const c = requireCustomer(req);
    const body = await readJson(req);
    if (typeof body.member !== 'boolean') throw new HttpError(400, 'Ange om du vill vara bonusmedlem.');
    db.prepare('UPDATE customers SET bonus_member = ?, bonus_since = ? WHERE id = ?').run(
      body.member ? 1 : 0,
      body.member ? (c.bonus_member ? c.bonus_since : now().toISOString()) : null,
      c.id
    );
    return publicCustomer(db.prepare('SELECT * FROM customers WHERE id = ?').get(c.id));
  });

  // Leverans (KR-029 – KR-033)
  route('GET', /^\/api\/delivery\/slots$/, (req, m, res, url) => {
    const assembly = url.searchParams.get('assembly') === '1';
    return {
      assembly,
      config: {
        work_hours: `${delivery.CONFIG.workStart}–${delivery.CONFIG.workEnd}`,
        delivery_day: delivery.CONFIG.deliveryDay,
        slot_minutes: delivery.CONFIG.slotMinutes,
        blackouts: delivery.CONFIG.blackouts,
        load_limit_units: delivery.CONFIG.loadLimitUnits,
        units_per_order: delivery.unitsFor(assembly),
        assembly_fee_ore: delivery.CONFIG.assemblyFeeOre,
      },
      slots: delivery.listSlots({ now: now(), assembly, bookedFor }),
    };
  });

  // Beställning (KR-027, KR-028, KR-033 – KR-036, KR-044 – KR-046, KR-052)
  route('POST', /^\/api\/orders$/, async (req) => {
    const c = requireCustomer(req);
    const body = await readJson(req);
    const key = str(body.idempotency_key);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) throw new HttpError(400, 'Beställningsförsöket saknar giltig nyckel. Ladda om sidan och försök igen.');
    // KR-045: samma försök ger samma beställning
    const existing = db.prepare('SELECT * FROM orders WHERE customer_id = ? AND idempotency_key = ?').get(c.id, key);
    if (existing) return [200, { ...orderView(existing), duplicate: true }];

    const check = checkBuild(catalog, body.build);
    if (!check.approved)
      throw new HttpError(422, 'Bygget kan inte beställas. Det är ofullständigt, har konflikter eller kan inte bedömas.', { check });
    if (typeof body.assembly !== 'boolean') throw new HttpError(400, 'Ange om du vill ha montering.');
    const address = db
      .prepare('SELECT label, recipient, street, postal_code, city FROM addresses WHERE id = ? AND customer_id = ?')
      .get(Number(body.address_id), c.id);
    if (!address) throw new HttpError(400, 'Välj en av dina sparade leveransadresser.', { fields: { address_id: 'Välj en leveransadress.' } });

    const date = str(body.delivery_date);
    const routeId = str(body.route_id);
    return transaction(db, () => {
      // KR-044: kapaciteten kontrolleras på nytt inne i transaktionen.
      const err = delivery.validateSlot({ now: now(), assembly: body.assembly, date, routeId, booked: bookedFor(date, routeId) });
      if (err) throw new HttpError(409, err, { fields: { slot: err } });
      const units = delivery.unitsFor(body.assembly);
      let number;
      for (let i = 0; i < 5; i++) {
        number = newOrderNumber();
        if (!db.prepare('SELECT 1 FROM orders WHERE order_number = ?').get(number)) break;
      }
      db.prepare(
        `INSERT INTO orders (order_number, customer_id, idempotency_key, build_json, assembly, address_json, delivery_date, route_id,
          load_units, parts_total_ore, assembly_fee_ore, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        number, c.id, key, JSON.stringify(check.build), body.assembly ? 1 : 0, JSON.stringify({ ...address }), date, routeId,
        units, check.total_ore, body.assembly ? delivery.CONFIG.assemblyFeeOre : 0, now().toISOString()
      );
      return [201, orderView(db.prepare('SELECT * FROM orders WHERE order_number = ?').get(number))];
    });
  });
  route('GET', /^\/api\/orders$/, (req) => {
    const c = requireCustomer(req);
    const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC').all(c.id).map(orderView);
    return { orders };
  });
  route('GET', /^\/api\/orders\/([A-Za-z0-9-]+)$/, (req, m) => {
    const c = requireCustomer(req);
    const o = db.prepare('SELECT * FROM orders WHERE order_number = ? AND customer_id = ?').get(m[1], c.id);
    if (!o) throw new HttpError(404, 'Beställningen finns inte.'); // även för andra kunders ordrar (KR-046)
    return orderView(o);
  });

  // ---------- statiska filer ----------
  function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, { error: 'Hittades inte.' });
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, { error: 'Hittades inte.' });
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  }

  return async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'");
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const url = new URL(req.url, 'http://localhost');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Metoden stöds inte.' });
        return serveStatic(req, res, url.pathname);
      }
      const matching = routes.filter((r) => r.pattern.test(url.pathname));
      if (!matching.length) throw new HttpError(404, 'API-adressen finns inte.');
      const r = matching.find((x) => x.method === req.method);
      if (!r) throw new HttpError(405, 'Metoden stöds inte.');
      const result = await r.handler(req, url.pathname.match(r.pattern), res, url);
      const [status, data] = Array.isArray(result) ? result : [200, result];
      send(res, status, data);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.details || {}) });
      // KR-049: inga interna felspår till kunden och inga förfrågningsdata i loggen.
      console.error(`[${new Date().toISOString()}] ${req.method} ${url.pathname} -> ${e && e.name}: ${e && e.message}`);
      send(res, 500, { error: 'Något gick fel hos oss. Inget har sparats. Försök igen om en stund.' });
    }
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const tls = process.env.TLS_CERT && process.env.TLS_KEY;
  const secure = !!tls || process.env.SECURE_COOKIES === '1';
  const handler = createApp({ secureCookies: secure });
  const server = tls
    ? https.createServer({ cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }, handler)
    : http.createServer(handler);
  server.listen(port, () => {
    console.log(`Kretsverket körs på ${tls ? 'https' : 'http'}://localhost:${port}`);
  });
}

module.exports = { createApp, HttpError };
