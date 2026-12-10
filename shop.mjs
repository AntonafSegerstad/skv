import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { categories } from './public/catalog.mjs';
import { assess } from './public/compatibility.mjs';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const day = 86400000;
const cookieName = 'kretsverket_session';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const clean = value => typeof value === 'string' ? value.trim() : '';
const invalidSalt = randomBytes(16).toString('hex');

class ShopError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireValue(condition, status, message) {
  if (!condition) throw new ShopError(status, message);
}

async function readBody(request) {
  requireValue(request.headers['content-type']?.split(';')[0] === 'application/json', 415, 'Skicka uppgifterna som JSON.');
  requireValue(!(Number(request.headers['content-length']) > 16384), 413, 'För stora uppgifter.');
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    requireValue(length <= 16384, 413, 'För stora uppgifter.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new ShopError(400, 'Ogiltiga uppgifter.');
  }
}

function addressFrom(body) {
  const address = { name: clean(body?.name), street: clean(body?.street), postcode: clean(body?.postcode), city: clean(body?.city) };
  requireValue([address.name, address.street, address.city].every(value => value.length > 0 && value.length <= 120 && !/[\x00-\x1f]/.test(value)),
    400, 'Ange mottagare, gatuadress och ort.');
  requireValue(/^\d{3} ?\d{2}$/.test(address.postcode), 400, 'Ange ett svenskt postnummer med fem siffror.');
  const digits = address.postcode.replace(' ', '');
  address.postcode = digits.slice(0, 3) + ' ' + digits.slice(3);
  return address;
}

async function passwordHash(password, salt) {
  return derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

function buildSummary(build, catalog) {
  requireValue(build && Array.isArray(build.storage) && build.storage.length > 0 && build.storage.length <= 64 &&
    Number.isSafeInteger(build.ramQuantity) && build.ramQuantity > 0 && build.ramQuantity <= 64, 422, 'Kontrollera lagring och antal minneskit.');
  const stored = { ramQuantity: build.ramQuantity };
  const resolved = { ramQuantity: build.ramQuantity };
  const parts = {};
  for (const category of Object.keys(categories)) {
    const ids = category === 'storage' ? build.storage : [build[category]];
    const products = ids.map(id => typeof id === 'string' && catalog[category].find(product => product.id === id));
    requireValue(products.every(Boolean), 422, 'Bygget innehåller saknade eller inaktuella komponenter. Öppna bygget och kontrollera valen.');
    stored[category] = category === 'storage' ? ids : ids[0];
    resolved[category] = category === 'storage' ? products : products[0];
    parts[category] = products.map(product => product.vendor + ' ' + product.model);
  }
  const result = assess(resolved);
  requireValue(result.canConfirm, 422, 'Bygget innehåller en kompatibilitetskonflikt. Öppna bygget och kontrollera valen.');
  return { build: stored, parts, verified: result.ready };
}

function deliveryConfig(delivery) {
  const date = delivery?.date ?? '2026-12-24';
  const time = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const slots = [...(delivery?.slots ?? [])].sort((first, second) => first.start.localeCompare(second.start));
  if (!/^20\d{2}-12-24$/.test(date) || slots.some((slot, index) =>
    !time(slot.start) || !time(slot.end) || slot.start >= slot.end ||
    !Number.isSafeInteger(slot.capacity) || slot.capacity < 1 || (index > 0 && slots[index - 1].end > slot.start))) {
    throw new Error('Ogiltig leveranskonfiguration för julafton.');
  }
  return { date, slots };
}

export function createShop({ databasePath, delivery, now, publicOrigin, secureCookies, loadCatalog, json }) {
  const schedule = deliveryConfig(delivery);
  const db = new DatabaseSync(databasePath, { timeout: 5000 });
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL, address TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, customer TEXT REFERENCES customers(id), expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS carts (
      owner TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (owner, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bookings (
      number TEXT PRIMARY KEY, customer TEXT NOT NULL REFERENCES customers(id),
      attempt TEXT NOT NULL, slot TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (customer, attempt)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS bookings_slot ON bookings(slot);
  `);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const attempts = new Map();
  let activeAuthentication = 0;

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function allowAuthentication(request, email) {
    const timestamp = now();
    for (const [key, entry] of attempts) {
      if (entry.expires <= timestamp) attempts.delete(key);
    }
    const keys = [[ 'peer:' + request.socket.remoteAddress, 30 ], [ 'email:' + email, 8 ]];
    for (const [key, limit] of keys) {
      requireValue((attempts.get(key)?.count ?? 0) < limit && attempts.size < 1000 && activeAuthentication < 2,
        429, 'För många försök just nu. Vänta en stund och försök igen.');
    }
    for (const [key] of keys) {
      const entry = attempts.get(key) ?? { count: 0, expires: timestamp + 10 * 60000 };
      entry.count++;
      attempts.set(key, entry);
    }
  }

  function setCookie(response, token, maxAge) {
    response.setHeader('Set-Cookie', cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge +
      (secureCookies ? '; Secure' : ''));
  }

  function activeSession(request) {
    const token = request.headers.cookie?.match(/(?:^|;\s*)kretsverket_session=([a-f0-9]{64})(?=;|$)/)?.[1];
    return token ? get('SELECT token, customer FROM sessions WHERE token = ? AND expires > ?', digest(token), now()) : undefined;
  }

  function requireActive(session) {
    if (session) requireValue(get('SELECT token FROM sessions WHERE token = ? AND expires > ?', session.token, now()),
      401, 'Din session har löpt ut. Öppna sidan på nytt.');
  }

  function issueSession(customer) {
    run('DELETE FROM carts WHERE owner IN (SELECT token FROM sessions WHERE expires <= ? AND customer IS NULL)', now());
    run('DELETE FROM sessions WHERE expires <= ?', now());
    const token = randomBytes(32).toString('hex');
    const session = { token: digest(token), customer };
    run('INSERT INTO sessions VALUES (?, ?, ?)', session.token, customer, now() + 7 * day);
    return { token, session };
  }

  const owner = session => session?.customer ?? session?.token;
  const rows = session => owner(session) ? all('SELECT id, data FROM carts WHERE owner = ? ORDER BY rowid', owner(session))
    .map(row => ({ ...JSON.parse(row.data), id: row.id })) : [];
  const revision = cart => digest(JSON.stringify(cart));
  const slotKey = start => schedule.date + 'T' + start;
  const startsAt = start => Date.parse(slotKey(start) + ':00+01:00');
  const used = start => get('SELECT COUNT(*) AS count FROM bookings WHERE slot = ?', slotKey(start)).count;

  function state(session) {
    const customer = session?.customer && get('SELECT email, address FROM customers WHERE id = ?', session.customer);
    const cart = rows(session);
    return {
      account: customer ? { email: customer.email } : null,
      address: customer?.address ? JSON.parse(customer.address) : null,
      cart,
      revision: revision(cart),
      delivery: { date: schedule.date, slots: schedule.slots
        .filter(slot => startsAt(slot.start) > now() && used(slot.start) < slot.capacity)
        .map(({ start, end }) => ({ start, end })) },
    };
  }

  function requireOrigin(request) {
    const host = request.headers.host ?? '';
    const local = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) ? 'http://' + host : undefined;
    const expected = publicOrigin || local;
    requireValue(expected && request.headers.origin === expected, 403, 'Begäran måste komma från Kretsverkets webbplats.');
  }

  async function authenticate(request, response, session, registering) {
    const body = await readBody(request);
    const email = clean(body.email).toLowerCase();
    const password = body.password;
    requireValue(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
      typeof password === 'string' && password.length >= 12 && password.length <= 128,
    400, 'Ange en e-postadress och ett lösenord med minst 12 och högst 128 tecken.');
    allowAuthentication(request, email);
    activeAuthentication++;
    try {
      const customer = get('SELECT id, salt, password_hash FROM customers WHERE email = ?', email);
      const salt = registering ? randomBytes(16).toString('hex') : customer?.salt ?? invalidSalt;
      const hash = await passwordHash(password, salt);
      if (registering) {
        requireValue(!get('SELECT id FROM customers WHERE email = ?', email), 409, 'Kontot kunde inte skapas. Prova att logga in.');
      } else {
        const valid = timingSafeEqual(hash, Buffer.from(customer?.password_hash ?? '0'.repeat(128), 'hex'));
        requireValue(customer && valid, 401, 'E-postadressen eller lösenordet stämmer inte.');
      }
      const customerId = customer?.id ?? randomUUID();
      const issued = transaction(() => {
        if (registering) run('INSERT INTO customers (id, email, salt, password_hash) VALUES (?, ?, ?, ?)',
          customerId, email, salt, hash.toString('hex'));
        if (session?.customer == null && session?.token) {
          requireActive(session);
          const own = new Map(rows({ customer: customerId }).map(item => [item.id, item]));
          const guest = rows(session).filter(item => JSON.stringify(item) !== JSON.stringify(own.get(item.id)));
          requireValue(own.size + guest.length <= 20, 409, 'Ta bort några gästbyggen innan varukorgarna kan slås ihop.');
          for (const { id, ...item } of guest) {
            run('INSERT INTO carts VALUES (?, ?, ?)', customerId, own.has(id) ? randomUUID() : id, JSON.stringify(item));
          }
          run('DELETE FROM carts WHERE owner = ?', session.token);
        }
        if (session) run('DELETE FROM sessions WHERE token = ?', session.token);
        return issueSession(customerId);
      });
      setCookie(response, issued.token, 7 * 86400);
      return json(response, registering ? 201 : 200, state(issued.session));
    } finally {
      activeAuthentication--;
    }
  }

  async function catalogForOrder() {
    try {
      return await loadCatalog();
    } catch {
      throw new ShopError(503, 'Katalogen är tillfälligt otillgänglig. Försök igen.');
    }
  }

  const bookingFor = (customer, attempt) => get('SELECT data FROM bookings WHERE customer = ? AND attempt = ?', customer, attempt);

  async function checkout(request, response, session) {
    requireValue(session?.customer, 401, 'Logga in för att boka leverans.');
    const body = await readBody(request);
    requireValue(uuid(body.attempt), 400, 'Bokningsförsöket saknar en giltig identifierare.');
    const previous = bookingFor(session.customer, body.attempt);
    if (previous) return json(response, 200, { booking: JSON.parse(previous.data), state: state(session) });
    const address = addressFrom(body.address);
    const slot = schedule.slots.find(entry => entry.start === body.slot);
    requireValue(slot && startsAt(slot.start) > now(), 409, 'Tiden är inte längre bokningsbar. Välj ett nytt intervall.');
    const catalog = await catalogForOrder();
    const result = transaction(() => {
      requireActive(session);
      const previous = bookingFor(session.customer, body.attempt);
      if (previous) return { status: 200, booking: JSON.parse(previous.data) };
      const cart = rows(session);
      requireValue(cart.length && body.revision === revision(cart), 409, 'Varukorgen har ändrats. Granska den på nytt.');
      requireValue(used(slot.start) < slot.capacity && startsAt(slot.start) > now(), 409, 'Tiden är fullbokad eller har passerat. Välj ett nytt intervall.');
      const builds = cart.map(item => buildSummary(item.build, catalog));
      requireValue(builds.every((item, index) => item.verified === cart[index].verified &&
        JSON.stringify(item.parts) === JSON.stringify(cart[index].parts)),
      409, 'Katalogen har ändrats. Öppna bygget från varukorgen och spara det på nytt.');
      const booking = { number: randomUUID(), date: schedule.date, start: slot.start, end: slot.end, address, builds };
      run('INSERT INTO bookings VALUES (?, ?, ?, ?, ?)', booking.number, session.customer, body.attempt, slotKey(slot.start), JSON.stringify(booking));
      if (body.saveAddress === true) run('UPDATE customers SET address = ? WHERE id = ?', JSON.stringify(address), session.customer);
      run('DELETE FROM carts WHERE owner = ?', owner(session));
      return { status: 201, booking };
    });
    return json(response, result.status, { booking: result.booking, state: state(session) });
  }

  async function handle(request, response, path) {
    try {
      let session = activeSession(request);
      const method = request.method;
      if (method === 'GET' && path === 'state') return json(response, 200, state(session));
      if (method !== 'GET') requireOrigin(request);
      if (method === 'POST' && (path === 'register' || path === 'login')) {
        return await authenticate(request, response, session, path === 'register');
      }
      if (method === 'POST' && path === 'logout') {
        if (session) {
          if (!session.customer) run('DELETE FROM carts WHERE owner = ?', owner(session));
          run('DELETE FROM sessions WHERE token = ?', session.token);
        }
        setCookie(response, '', 0);
        return json(response, 200, state());
      }
      if (method === 'PUT' && path === 'address') {
        requireValue(session?.customer, 401, 'Logga in för att spara en adress.');
        const address = addressFrom(await readBody(request));
        requireActive(session);
        run('UPDATE customers SET address = ? WHERE id = ?', JSON.stringify(address), session.customer);
        return json(response, 200, state(session));
      }
      if (method === 'PUT' && path === 'cart') {
        const body = await readBody(request);
        requireValue(uuid(body.id), 400, 'Ogiltig varukorgsrad.');
        const data = buildSummary(body.build, await catalogForOrder());
        const issued = transaction(() => {
          requireActive(session);
          const created = session ? undefined : issueSession(null);
          session ??= created.session;
          const existing = get('SELECT id FROM carts WHERE owner = ? AND id = ?', owner(session), body.id);
          requireValue(body.editing !== true || existing, 404, 'Bygget finns inte längre i din varukorg.');
          requireValue(rows(session).length < 20 || existing,
            409, 'Varukorgen är full.');
          run('INSERT INTO carts VALUES (?, ?, ?) ON CONFLICT(owner, id) DO UPDATE SET data = excluded.data',
            owner(session), body.id, JSON.stringify(data));
          return created;
        });
        if (issued) setCookie(response, issued.token, 7 * 86400);
        return json(response, 200, state(session));
      }
      if (method === 'DELETE' && path.startsWith('cart/')) {
        const id = path.slice(5);
        requireValue(uuid(id) && session && run('DELETE FROM carts WHERE owner = ? AND id = ?', owner(session), id).changes,
          404, 'Bygget finns inte i din varukorg.');
        return json(response, 200, state(session));
      }
      if (method === 'POST' && path === 'bookings') return await checkout(request, response, session);
      return json(response, 404, { error: 'Funktionen finns inte.' });
    } catch (error) {
      if (!(error instanceof ShopError)) console.error('Fel i kundflödet', error.code ?? error.name);
      if (!response.destroyed) return json(response, error instanceof ShopError ? error.status : 500,
        { error: error instanceof ShopError ? error.message : 'Ändringen kunde inte sparas. Försök igen.' });
    }
  }

  return { handle, close: () => db.close() };
}
