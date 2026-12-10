// Steg 2: konto, kunduppgifter, bonus och inköp (D-17–D-19).
// Åtkomst styrs enbart av sessionen – kund-ID tas aldrig från anropet (KR-046, KR-047).
import { randomBytes } from 'node:crypto';
import { validateProfile, validateAddress, validateContact, normalizeEmail } from '../shared/account.js';
import { deliveryPlan, windowCapacity, orderStatus, invoiceFor } from '../shared/delivery.js';
import { evaluateBuild, partList } from '../shared/build.js';
import { groupParts } from '../shared/cart.js';
import { buildTotal } from '../shared/pricing.js';
import { hashPassword, verifyPassword, burnPasswordCheck, newToken, hashToken } from './auth.js';
import { clientIp, createLimiter, securityLog, pseudonym } from './security.js';

const COOKIE = 'krets_session';
const LOGIN_MAX_FAILS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,100}$/;

function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export const profileOf = (c) => ({
  name: c.name, email: c.email, phone: c.phone, street: c.street, postalCode: c.postal_code, city: c.city,
  bonus: { member: c.bonus_member === 1, since: c.bonus_since }, createdAt: c.created_at,
});

/** Order till API-format, med leverans, status (D-23) och faktura (D-24) uträknade vid läsning. */
function orderOf(row, config, now) {
  const base = { orderNumber: row.order_number, createdAt: row.created_at, totalKr: row.total_kr, builds: JSON.parse(row.builds_json) };
  const delivery = row.delivery_window ? {
    windowId: row.delivery_window, date: row.delivery_window.slice(0, 10), start: row.delivery_start, end: row.delivery_end, label: row.delivery_label,
    address: { street: row.delivery_street, postalCode: row.delivery_postal_code, city: row.delivery_city },
  } : null;
  const status = delivery && config ? orderStatus({ createdAt: row.created_at, delivery }, config, now) : { code: 'ordered', label: row.status, steps: null };
  return {
    ...base, delivery, computers: row.computers, status,
    contact: row.guest_email ? { name: row.guest_name, email: row.guest_email, phone: row.guest_phone } : undefined,
    assembly: Boolean(delivery), giftWrap: Boolean(delivery),
    invoice: config ? invoiceFor(base, config) : null,
  };
}

function makeOrderNumber() {
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rnd = [...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join('');
  return `KV-${date}-${rnd}`;
}

export function createAccountApi({ db, store, json, readJsonBody, corsOrigin = '', secureCookies = false, trustProxy = false, rateLimits = {}, now = () => new Date() }) {
  // A07: begränsning av försök – per konto och per IP-adress. Gränserna kan ändras (t.ex. i testmiljö).
  const limits = {
    loginPerAccount: createLimiter(rateLimits.loginPerAccount ?? LOGIN_MAX_FAILS, LOGIN_WINDOW_MS),
    loginPerIp: createLimiter(rateLimits.loginPerIp ?? 30, LOGIN_WINDOW_MS),
    registerPerIp: createLimiter(rateLimits.registerPerIp ?? 20, LOGIN_WINDOW_MS),
    trackPerIp: createLimiter(rateLimits.trackPerIp ?? 30, LOGIN_WINDOW_MS),
  };
  const ipOf = (req) => clientIp(req, trustProxy);
  const deliveryConfig = () => { const d = store.getDelivery(); return d.ok ? d.config : null; };
  const toOrder = (row) => orderOf(row, deliveryConfig(), now());

  const isHttps = (req) => secureCookies || req.socket?.encrypted || req.headers['x-forwarded-proto'] === 'https';

  function setSessionCookie(req, res, token, maxAgeMs) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
    if (isHttps(req)) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }
  function clearSessionCookie(req, res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`);
  }

  function currentCustomer(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    return token ? db.sessionCustomer(hashToken(token)) : null;
  }

  /** Ny session vid inloggning/registrering. En eventuell tidigare session tas bort (ingen sessionsfixering). */
  async function startSession(req, res, customerId) {
    const previous = parseCookies(req.headers.cookie)[COOKIE];
    if (previous) db.deleteSession(hashToken(previous));
    const token = newToken();
    const ttl = db.createSession(hashToken(token), customerId);
    setSessionCookie(req, res, token, ttl);
  }

  /** Skrivande anrop: kräver JSON och samma ursprung (skydd mot förfalskade anrop från andra webbplatser). */
  function guardWrite(req, res) {
    const type = String(req.headers['content-type'] ?? '');
    if (!type.toLowerCase().startsWith('application/json')) { json(res, 415, { error: 'Anropet måste skickas som JSON.' }); return false; }
    const origin = req.headers.origin;
    if (origin) {
      const own = `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`;
      const allowed = corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
      if (origin !== own && !allowed.includes(origin)) { securityLog('nekat anrop från annat ursprung', { ip: pseudonym(ipOf(req)) }); json(res, 403, { error: 'Anropet nekades.' }); return false; }
    }
    return true;
  }

  async function body(req, res) {
    try { return await readJsonBody(req); } catch (e) { json(res, e.status === 413 ? 413 : 400, { error: e.status === 413 ? 'Anropet är för stort.' : 'Ogiltig begäran: förväntade JSON.' }); return undefined; }
  }

  function requireCustomer(req, res) {
    const c = currentCustomer(req);
    if (!c) json(res, 401, { error: 'Du behöver logga in för att se det här.' });
    return c;
  }

  // ---------- Hanterare ----------
  async function register(req, res) {
    if (!guardWrite(req, res)) return;
    const ip = ipOf(req);
    if (limits.registerPerIp.blocked(ip)) {
      securityLog('kontoregistrering spärrad', { ip: pseudonym(ip) });
      return json(res, 429, { error: 'För många nya konton från din anslutning. Vänta en stund och försök igen.' });
    }
    const b = await body(req, res); if (b === undefined) return;
    limits.registerPerIp.hit(ip);
    const v = validateProfile(b, { requirePassword: true });
    if (!v.ok) return json(res, 400, { error: 'Kontrollera de markerade fälten.', errors: v.errors });
    const hash = await hashPassword(v.value.password);
    const r = db.createCustomer(v.value, hash);
    if (!r.ok) return json(res, 409, { error: 'Det finns redan ett konto med den e-postadressen.', errors: { email: 'Det finns redan ett konto med den e-postadressen. Logga in i stället.' } });
    await startSession(req, res, r.id);
    return json(res, 201, profileOf(db.customerById(r.id)));
  }

  async function login(req, res) {
    if (!guardWrite(req, res)) return;
    const b = await body(req, res); if (b === undefined) return;
    const email = normalizeEmail(b?.email);
    const password = typeof b?.password === 'string' ? b.password : '';
    const ip = ipOf(req);
    if (limits.loginPerAccount.blocked(email) || limits.loginPerIp.blocked(ip)) {
      return json(res, 429, { error: 'För många misslyckade försök. Vänta en stund och försök igen.' });
    }
    const c = email ? db.customerByEmail(email) : null;
    const ok = c ? await verifyPassword(password, c.password_hash) : (await burnPasswordCheck(password), false);
    if (!ok) {
      // A09: spärrar loggas när de inträffar – med pseudonymer, aldrig e-post eller lösenord
      if (limits.loginPerAccount.hit(email) === limits.loginPerAccount.max) securityLog('inloggning spärrad för konto', { konto: pseudonym(email), ip: pseudonym(ip) });
      if (limits.loginPerIp.hit(ip) === limits.loginPerIp.max) securityLog('inloggning spärrad för IP-adress', { ip: pseudonym(ip) });
      return json(res, 401, { error: 'Inloggningen misslyckades. Kontrollera e-postadress och lösenord.' });
    }
    limits.loginPerAccount.reset(email);
    await startSession(req, res, c.id);
    return json(res, 200, profileOf(c));
  }

  async function logout(req, res) {
    if (!guardWrite(req, res)) return;
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) db.deleteSession(hashToken(token));
    clearSessionCookie(req, res);
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
  }

  async function updateMe(req, res, c) {
    if (!guardWrite(req, res)) return;
    const b = await body(req, res); if (b === undefined) return;
    const v = validateProfile(b);
    if (!v.ok) return json(res, 400, { error: 'Kontrollera de markerade fälten.', errors: v.errors });
    const r = db.updateCustomer(c.id, v.value);
    if (!r.ok) return json(res, 409, { error: 'E-postadressen används redan av ett annat konto.', errors: { email: 'E-postadressen används redan av ett annat konto.' } });
    return json(res, 200, profileOf(db.customerById(c.id)));
  }

  async function bonus(req, res, c) {
    if (!guardWrite(req, res)) return;
    const b = await body(req, res); if (b === undefined) return;
    if (typeof b?.member !== 'boolean') return json(res, 400, { error: 'Ange om du vill vara medlem (member: true eller false).' });
    if ((c.bonus_member === 1) !== b.member) db.setBonus(c.id, b.member);
    return json(res, 200, profileOf(db.customerById(c.id)));
  }

  /** c = inloggad kund, eller null för gästbeställning (D-26). */
  async function placeOrder(req, res, c) {
    if (!guardWrite(req, res)) return;
    const b = await body(req, res); if (b === undefined) return;
    let guest = null;
    if (!c) {
      const v = validateContact(b?.guest);
      if (!v.ok) return json(res, 400, { error: 'Fyll i dina kontaktuppgifter för att beställa som gäst.', errors: v.errors });
      guest = v.value;
    }
    const customerId = c ? c.id : db.guestCustomerId;
    const requestId = b?.requestId;
    const builds = b?.builds;
    if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId) || !Array.isArray(builds) || builds.length < 1 || builds.length > 20) {
      return json(res, 400, { error: 'Ogiltig beställning: varukorgen är tom eller anropet är felaktigt.' });
    }
    const cat = store.get();
    if (!cat.ok) return json(res, 503, { error: 'Katalogen är inte tillgänglig just nu, köpet kunde inte genomföras. Försök igen.' });

    // KR-052: samma kontroller som i webbläsaren, priser räknas här – klientens uppgifter används inte
    const items = [];
    for (const [i, raw] of builds.entries()) {
      const ev = evaluateBuild(raw?.selection, cat.catalog);
      if (!ev.canAddToCart) {
        return json(res, 422, { error: `Bygge ${i + 1} kan inte köpas: ${ev.reasons.join(' ')}`, buildIndex: i });
      }
      const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 100) : null;
      items.push({ name, parts: groupParts(ev.parts), totalKr: buildTotal(partList(ev.parts)).totalKr });
    }
    const totalKr = items.reduce((n, x) => n + x.totalKr, 0);

    // Steg 3: leveranstid på julafton och leveransadress (KR-028, KR-029, KR-033)
    const cfg = deliveryConfig();
    if (!cfg) return json(res, 503, { error: 'Leveranstiderna är inte tillgängliga just nu, köpet kunde inte genomföras.' });
    const plan = deliveryPlan(cfg, now());
    const win = plan.bookable ? plan.windows.find((w) => w.id === b?.delivery?.windowId) : null;
    const addr = validateAddress(b?.delivery?.address);
    if (!win || !addr.ok) {
      return json(res, 400, {
        error: !win ? 'Välj en av de erbjudna leveranstiderna.' : 'Kontrollera leveransadressen.',
        errors: { ...(!win ? { windowId: 'Välj en av de erbjudna leveranstiderna.' } : {}), ...addr.errors },
      });
    }
    const computers = items.length;
    const cap = windowCapacity(cfg, win);
    // KR-031/KR-032/KR-044: kontrolleras på nytt i samma transaktion som bokningen
    const checkCapacity = () => {
      const booked = db.bookedOn(plan.date)[win.id] ?? { stops: 0, computers: 0 };
      if (computers > cap.computers - booked.computers) {
        return { code: 'too_heavy', error: computers > cap.computers
          ? `För stor last: släden rymmer högst ${cap.computers} datorer per tur. Dela upp beställningen.`
          : `För stor last: släden har bara plats för ${cap.computers - booked.computers} datorer till kl. ${win.label}. Välj en ny tid.` };
      }
      if (booked.stops + 1 > cap.stops) return { code: 'slot_full', error: `Tiden ${win.label} hann bli fullbokad. Välj en ny tid.` };
      return null;
    };
    const r = db.createOrder(customerId, requestId, makeOrderNumber, {
      guest,
      // KR-027/D-22: montering och inslagning kopplas till varje bygge
      status: 'Beställd', totalKr, builds: items.map((x) => ({ ...x, assembly: cfg.assembly?.always !== false, giftWrap: cfg.giftWrap?.always !== false })), computers, createdAt: now().toISOString(),
      delivery: { windowId: win.id, start: win.start.toISOString(), end: win.end.toISOString(), label: win.label, address: addr.value },
    }, checkCapacity);
    if (r.rejected) return json(res, 409, { error: r.rejected.error, code: r.rejected.code });
    return json(res, r.created ? 201 : 200, { order: toOrder(r.row), duplicate: !r.created, guest: !c });
  }

  async function track(req, res) {
    if (!guardWrite(req, res)) return;
    const b = await body(req, res); if (b === undefined) return;
    const ip = ipOf(req);
    if (limits.trackPerIp.blocked(ip)) return json(res, 429, { error: 'För många försök. Vänta en stund och försök igen.' });
    const orderNumber = typeof b?.orderNumber === 'string' ? b.orderNumber.trim().toUpperCase() : '';
    const row = /^KV-\d{8}-[A-Z0-9]{6}$/.test(orderNumber) ? db.orderForTracking(orderNumber, normalizeEmail(b?.email)) : null;
    if (!row) {
      if (limits.trackPerIp.hit(ip) === limits.trackPerIp.max) securityLog('orderuppföljning spärrad', { ip: pseudonym(ip) });
      return json(res, 404, { error: 'Ingen beställning hittades med det ordernumret och den e-postadressen. Kontrollera uppgifterna.' });
    }
    return json(res, 200, { order: toOrder(row) });
  }

  /** Returnerar true om anropet hanterades. */
  return async function handle(req, res, pathname) {
    const m = req.method;
    if (pathname === '/api/account/register' && m === 'POST') { await register(req, res); return true; }
    if (pathname === '/api/account/login' && m === 'POST') { await login(req, res); return true; }
    if (pathname === '/api/account/logout' && m === 'POST') { await logout(req, res); return true; }
    // D-26: beställning som kontokund eller gäst
    if (pathname === '/api/orders' && m === 'POST') { await placeOrder(req, res, currentCustomer(req)); return true; }
    // D-26/KR-036: följ beställning med ordernummer + e-post (KR-046: fel e-post ger samma svar som okänd order)
    if (pathname === '/api/orders/track' && m === 'POST') { await track(req, res); return true; }

    const routes = [
      ['GET', /^\/api\/account\/me$/, (c) => json(res, 200, profileOf(c))],
      ['PUT', /^\/api\/account\/me$/, (c) => updateMe(req, res, c)],
      ['POST', /^\/api\/account\/bonus$/, (c) => bonus(req, res, c)],
      ['GET', /^\/api\/account\/orders$/, (c) => json(res, 200, { orders: db.ordersForCustomer(c.id).map(toOrder) })],
      ['GET', /^\/api\/account\/orders\/([A-Za-z0-9-]{1,40})$/, (c, match) => {
        const row = db.orderByNumber(c.id, match[1]);
        return row ? json(res, 200, { order: toOrder(row) }) : json(res, 404, { error: 'Beställningen finns inte.' });
      }],
    ];
    for (const [method, re, fn] of routes) {
      const match = re.exec(pathname);
      if (!match) continue;
      if (method !== m) continue;
      const c = requireCustomer(req, res);
      if (c) await fn(c, match);
      return true;
    }
    return false;
  };
}
