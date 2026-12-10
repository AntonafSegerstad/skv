// Steg 2: konto, kunduppgifter, bonus och inköp via API:t (D-17–D-19).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../../server/app.js';

const dir = mkdtempSync(join(tmpdir(), 'krets-acc-'));
const dbFile = join(dir, 'kunder.db');
let server, base;
before(async () => {
  server = createApp({
    catalogFile: join(dir, 'catalog.json'), seedFile: new URL('../../data/Katalog.txt', import.meta.url),
    supplementFile: new URL('../../data/catalog-supplement.json', import.meta.url), presetsFile: new URL('../../data/presets.json', import.meta.url),
    deliveryFile: new URL('../../data/delivery.json', import.meta.url),
    dbFile, now: () => new Date('2026-12-10T12:00:00+01:00'), // fast klocka: julafton 2026 är bokningsbar
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

/** Enkel klient med egen cookie (en "webbläsare" per kund). */
function client() {
  let cookie = '';
  return {
    get cookie() { return cookie; },
    async call(method, path, body, extraHeaders = {}) {
      const headers = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...extraHeaders };
      const res = await fetch(base + path, { method, headers, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) { const v = set.split(';')[0]; cookie = v.endsWith('=') ? '' : v; }
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { /* tomt svar */ }
      return { status: res.status, body: json, setCookie: set };
    },
  };
}

const person = (email, extra = {}) => ({ name: 'Test Testsson', email, password: 'julklapp2026!', street: 'Tomtegatan 1', postalCode: '123 45', city: 'Stockholm', ...extra });
// Steg 3: varje köp kräver leveranstid och adress. Fönstren roteras så att släden inte blir full.
const WINDOWS = ['08:00', '10:00', '12:00', '16:00', '18:00'].map((t) => `2026-12-24T${t}`);
let w = 0;
const delivery = () => ({ windowId: WINDOWS[w++ % WINDOWS.length], address: { street: 'Tomtegatan 1', postalCode: '12345', city: 'Mora' } });
const presets = JSON.parse(readFileSync(new URL('../../data/presets.json', import.meta.url), 'utf8')).presets;

test('KR-019/KR-050: konto skapas, kunden loggas in med HttpOnly-cookie och lösenordet syns aldrig', async () => {
  const c = client();
  const r = await c.call('POST', '/api/account/register', person('ny@exempel.se'));
  assert.equal(r.status, 201);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /SameSite=Lax/i);
  const me = await c.call('GET', '/api/account/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.email, 'ny@exempel.se');
  assert.equal(me.body.postalCode, '123 45');
  assert.equal(me.body.bonus.member, false);
  assert.doesNotMatch(JSON.stringify(me.body), /julklapp|password|hash/i);
});

test('KR-039: ogiltiga uppgifter stoppas och anger vad som ska rättas', async () => {
  const r = await client().call('POST', '/api/account/register', { name: '', email: 'x', password: 'kort', street: '', postalCode: '1', city: '' });
  assert.equal(r.status, 400);
  for (const f of ['name', 'email', 'password', 'street', 'postalCode', 'city']) assert.ok(r.body.errors[f], f);
});

test('KR-043: dubbelt konto med samma e-post (oavsett skiftläge) skapas inte', async () => {
  const a = client();
  assert.equal((await a.call('POST', '/api/account/register', person('dubbel@exempel.se'))).status, 201);
  const b = await client().call('POST', '/api/account/register', person('DUBBEL@exempel.se', { password: 'annat-lösenord-123' }));
  assert.equal(b.status, 409);
  assert.ok(b.body.errors.email);
  const db = new DatabaseSync(dbFile);
  assert.equal(db.prepare("select count(*) n from customers where email = 'dubbel@exempel.se'").get().n, 1);
  db.close();
});

test('KR-020/KR-042: inloggning med rätt uppgifter ger åtkomst, fel uppgifter nekas begripligt', async () => {
  await client().call('POST', '/api/account/register', person('login@exempel.se'));
  const ok = client();
  assert.equal((await ok.call('POST', '/api/account/login', { email: ' LOGIN@exempel.se ', password: 'julklapp2026!' })).status, 200);
  assert.equal((await ok.call('GET', '/api/account/me')).body.email, 'login@exempel.se');
  for (const creds of [{ email: 'login@exempel.se', password: 'fel-lösenord!!' }, { email: 'finns-inte@exempel.se', password: 'julklapp2026!' }]) {
    const bad = client();
    const r = await bad.call('POST', '/api/account/login', creds);
    assert.equal(r.status, 401);
    assert.match(r.body.error, /Inloggningen misslyckades/);
    assert.equal((await bad.call('GET', '/api/account/me')).status, 401);
  }
});

test('KR-021/KR-047: efter utloggning och utan inloggning nekas skyddade uppgifter, även vid direkt anrop', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('ut@exempel.se'));
  const oldCookie = c.cookie;
  assert.equal((await c.call('POST', '/api/account/logout', {})).status, 204);
  assert.equal((await c.call('GET', '/api/account/me')).status, 401);
  // gammal cookie fungerar inte heller
  const res = await fetch(`${base}/api/account/me`, { headers: { cookie: oldCookie } });
  assert.equal(res.status, 401);
  const anon = client();
  for (const [m, p, b] of [['GET', '/api/account/me'], ['PUT', '/api/account/me', person('x@exempel.se')], ['POST', '/api/account/bonus', { member: true }], ['GET', '/api/account/orders']]) {
    assert.equal((await anon.call(m, p, b)).status, 401, `${m} ${p}`);
  }
});

test('KR-022/KR-023: ändrade uppgifter och adress sparas och finns kvar efter ny inloggning', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('andra@exempel.se'));
  const bad = await c.call('PUT', '/api/account/me', person('andra@exempel.se', { postalCode: 'abc' }));
  assert.equal(bad.status, 400);
  const up = await c.call('PUT', '/api/account/me', { name: 'Nytt Namn', email: 'andra@exempel.se', street: 'Renvägen 7', postalCode: '98765', city: 'Kiruna', phone: '070-123 45 67' });
  assert.equal(up.status, 200);
  await c.call('POST', '/api/account/logout', {});
  const again = client();
  await again.call('POST', '/api/account/login', { email: 'andra@exempel.se', password: 'julklapp2026!' });
  const me = (await again.call('GET', '/api/account/me')).body;
  assert.deepEqual([me.name, me.street, me.postalCode, me.city, me.phone], ['Nytt Namn', 'Renvägen 7', '987 65', 'Kiruna', '070-123 45 67']);
});

test('KR-043: e-post kan inte ändras till en adress som redan används', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('egen@exempel.se'));
  await client().call('POST', '/api/account/register', person('upptagen@exempel.se'));
  const r = await c.call('PUT', '/api/account/me', person('upptagen@exempel.se'));
  assert.equal(r.status, 409);
});

test('KR-025/KR-026: bonusmedlemskap sparas och finns kvar efter ny inloggning', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('bonus@exempel.se'));
  const join_ = await c.call('POST', '/api/account/bonus', { member: true });
  assert.equal(join_.status, 200);
  assert.equal(join_.body.bonus.member, true);
  assert.ok(join_.body.bonus.since);
  const again = client();
  await again.call('POST', '/api/account/login', { email: 'bonus@exempel.se', password: 'julklapp2026!' });
  assert.equal((await again.call('GET', '/api/account/me')).body.bonus.member, true);
  assert.equal((await again.call('POST', '/api/account/bonus', { member: false })).body.bonus.member, false);
  assert.equal((await again.call('POST', '/api/account/bonus', { member: 'ja' })).status, 400);
});

test('KR-024/KR-035/KR-052: slutfört köp får unikt ordernummer, priser räknas av servern och syns i historiken', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('kop@exempel.se'));
  const empty = await c.call('GET', '/api/account/orders');
  assert.deepEqual(empty.body.orders, []);
  const r = await c.call('POST', '/api/orders', { requestId: 'req-0001-aaaa', builds: [{ name: presets[1].name, selection: presets[1].selection, totalKr: 1 }], delivery: delivery() });
  assert.equal(r.status, 201);
  assert.match(r.body.order.orderNumber, /^KV-\d{8}-[A-Z0-9]{6}$/);
  assert.ok(r.body.order.totalKr > 1, 'klientens pris ignoreras');
  const hist = (await c.call('GET', '/api/account/orders')).body.orders;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].orderNumber, r.body.order.orderNumber);
  assert.equal(hist[0].builds[0].name, presets[1].name);
  assert.ok(hist[0].builds[0].parts.length >= 6);
});

test('KR-045: samma köpförsök (requestId) skapar högst en beställning', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('dubbelklick@exempel.se'));
  const body = { requestId: 'req-dubbel-0001', builds: [{ selection: presets[0].selection }], delivery: delivery() };
  const results = await Promise.all([c.call('POST', '/api/orders', body), c.call('POST', '/api/orders', body), c.call('POST', '/api/orders', body)]);
  const numbers = new Set(results.map((x) => x.body.order.orderNumber));
  assert.equal(numbers.size, 1);
  assert.equal((await c.call('GET', '/api/account/orders')).body.orders.length, 1);
});

test('KR-052/KR-040: ogiltigt bygge ger inget köp och ingen bekräftelse', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('ogiltig@exempel.se'));
  const r = await c.call('POST', '/api/orders', { requestId: 'req-ogiltig-01', builds: [{ selection: { cpu: 'cpu-r5-9600x' } }], delivery: delivery() });
  assert.equal(r.status, 422);
  assert.ok(r.body.error);
  assert.equal(r.body.order, undefined);
  assert.equal((await c.call('GET', '/api/account/orders')).body.orders.length, 0);
  assert.equal((await c.call('POST', '/api/orders', { requestId: 'x', builds: [] })).status, 400);
});

test('KR-046: en kund kan inte läsa en annan kunds beställning', async () => {
  const a = client(); const b = client();
  await a.call('POST', '/api/account/register', person('a-kund@exempel.se'));
  await b.call('POST', '/api/account/register', person('b-kund@exempel.se'));
  const order = (await a.call('POST', '/api/orders', { requestId: 'req-a-000001', builds: [{ selection: presets[0].selection }], delivery: delivery() })).body.order;
  assert.equal((await a.call('GET', `/api/account/orders/${order.orderNumber}`)).status, 200);
  assert.equal((await b.call('GET', `/api/account/orders/${order.orderNumber}`)).status, 404);
  assert.equal((await b.call('GET', '/api/account/orders')).body.orders.length, 0);
});

test('KR-048/KR-049: lösenord finns inte i klartext i databasen och fel läcker inga interna detaljer', async () => {
  const db = new DatabaseSync(dbFile);
  const rows = db.prepare("select password_hash from customers where email <> 'gast@kretsverket.invalid'").all();
  assert.equal(db.prepare("select password_hash from customers where email = 'gast@kretsverket.invalid'").get().password_hash, '!', 'gästposten saknar lösenord');
  db.close();
  assert.ok(rows.length > 0);
  for (const r of rows) { assert.doesNotMatch(r.password_hash, /julklapp/); assert.match(r.password_hash, /^scrypt\$/); }
  const r = await client().call('POST', '/api/account/login', '{ trasig json');
  assert.equal(r.status, 400);
  assert.doesNotMatch(JSON.stringify(r.body), /SyntaxError|at .*\.js|sqlite/i);
});

test('skydd mot förfalskade anrop: skrivande konto-anrop kräver JSON och samma ursprung', async () => {
  const c = client();
  await c.call('POST', '/api/account/register', person('csrf@exempel.se'));
  const form = await fetch(`${base}/api/account/bonus`, { method: 'POST', headers: { cookie: c.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'member=true' });
  assert.equal(form.status, 415);
  const cross = await fetch(`${base}/api/account/bonus`, { method: 'POST', headers: { cookie: c.cookie, 'content-type': 'application/json', origin: 'https://ond.example' }, body: '{"member":true}' });
  assert.equal(cross.status, 403);
});

test('upprepade felaktiga inloggningar begränsas tillfälligt', async () => {
  await client().call('POST', '/api/account/register', person('spärr@exempel.se'));
  let last;
  for (let i = 0; i < 11; i++) last = await client().call('POST', '/api/account/login', { email: 'spärr@exempel.se', password: 'fel-fel-fel-fel' });
  assert.equal(last.status, 429);
  assert.match(last.body.error, /försök igen/i);
});
