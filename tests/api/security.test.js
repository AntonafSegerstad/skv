// OWASP Top 10 (2021) – säkerhetstester för API:t och servern.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp } from '../../server/app.js';

const dir = mkdtempSync(join(tmpdir(), 'krets-sec-'));
let server, base, port;
const logs = [];
const origError = console.error; const origWarn = console.warn;
before(async () => {
  console.error = (...a) => logs.push(a.join(' ')); console.warn = (...a) => logs.push(a.join(' '));
  server = createApp({
    catalogFile: join(dir, 'c.json'), seedFile: new URL('../../data/Katalog.txt', import.meta.url),
    deliveryFile: new URL('../../data/delivery.json', import.meta.url), dbFile: ':memory:',
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(() => { server.close(); console.error = origError; console.warn = origWarn; });

const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const person = (email) => ({ name: 'Säker Testsson', email, password: 'julklapp2026!', street: 'Gatan 1', postalCode: '12345', city: 'Ort' });

test('A05: säkerhetshuvuden på sidor och API – CSP, inbäddningsskydd, nosniff, referrer, COOP', async () => {
  for (const path of ['/', '/api/catalog']) {
    const r = await fetch(base + path);
    const csp = r.headers.get('content-security-policy') ?? '';
    assert.match(csp, /default-src 'self'/, path);
    assert.match(csp, /script-src 'self'(;|$)/, `${path}: inga inline-skript tillåts`);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/, path);
    assert.match(csp, /frame-ancestors 'none'/, path);
    assert.match(csp, /object-src 'none'/, path);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', path);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
    assert.ok(r.headers.get('referrer-policy'), path);
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin', path);
    assert.ok(r.headers.get('permissions-policy'), path);
    assert.equal(r.headers.get('x-powered-by'), null, path);
  }
});

test('A03: SQL-injektion i inloggning och spårning behandlas som vanlig text', async () => {
  for (const email of ["' OR 1=1 --", "a@b.se' OR '1'='1", 'x@y.se"; DROP TABLE customers; --']) {
    const r = await post('/api/account/login', { email, password: "' OR '1'='1" });
    assert.equal(r.status, 401, email);
  }
  const t = await post('/api/orders/track', { orderNumber: "KV-20261210-AAAAAA' OR '1'='1", email: "' OR 1=1 --" });
  assert.equal(t.status, 404);
  assert.equal((await post('/api/account/register', person('efter-injektion@exempel.se'))).status, 201, 'tabellen finns kvar');
});

test('A01: sökvägar utanför webbroten och okända metoder nekas', async () => {
  for (const p of ['/..%2f..%2fserver%2fapp.js', '/%2e%2e/data/kretsverket.db', '/shared/..%2f..%2fpackage.json', '/data/catalog-store.json']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
  const trace = await new Promise((resolve) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/', method: 'TRACE' }, (res) => { res.resume(); resolve(res.statusCode); });
    req.end();
  });
  assert.equal(trace, 405);
});

test('A04: för stora anrop avvisas', async () => {
  const big = JSON.stringify({ selection: { cpu: 'x'.repeat(70 * 1024) } });
  const r = await post('/api/build/validate', big);
  assert.equal(r.status, 413);
});

test('A07: inloggning begränsas även per IP-adress (många olika e-postadresser)', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await post('/api/account/login', { email: `finns-inte-${i}@exempel.se`, password: 'fel-lösenord-1' });
  assert.equal(last.status, 429);
});

test('A07: kontoregistrering begränsas per IP-adress', async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await post('/api/account/register', person(`massregistrering-${i}-${Date.now()}@exempel.se`));
  assert.equal(last.status, 429);
});

test('A07: inloggning ersätter tidigare session (ingen sessionsfixering)', async () => {
  // ny server så att IP-spärrar från andra tester inte påverkar
  const s2 = createApp({ catalogFile: join(dir, 'c2.json'), seedFile: new URL('../../data/Katalog.txt', import.meta.url), dbFile: ':memory:' });
  await new Promise((r) => s2.listen(0, r));
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  try {
    const reg = await fetch(`${b2}/api/account/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(person('fix@exempel.se')) });
    const oldCookie = reg.headers.get('set-cookie').split(';')[0];
    const login = await fetch(`${b2}/api/account/login`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: oldCookie }, body: JSON.stringify({ email: 'fix@exempel.se', password: 'julklapp2026!' }) });
    const newCookie = login.headers.get('set-cookie').split(';')[0];
    assert.notEqual(newCookie, oldCookie);
    assert.equal((await fetch(`${b2}/api/account/me`, { headers: { cookie: oldCookie } })).status, 401, 'gamla sessionen är ogiltig');
    assert.equal((await fetch(`${b2}/api/account/me`, { headers: { cookie: newCookie } })).status, 200);
  } finally { s2.close(); }
});

test('A09/KR-049: säkerhetshändelser loggas utan e-post, lösenord eller token', () => {
  const sec = logs.filter((l) => l.includes('[säkerhet]'));
  assert.ok(sec.some((l) => /spärr/i.test(l)), 'spärrar loggas');
  for (const l of logs) {
    assert.doesNotMatch(l, /julklapp2026|fel-lösenord|@exempel\.se/, `logg innehåller känsliga uppgifter: ${l}`);
  }
});

test('DoS: servern har tidsgränser för långsamma anrop', () => {
  assert.ok(server.requestTimeout > 0 && server.requestTimeout <= 60000);
  assert.ok(server.headersTimeout > 0 && server.headersTimeout <= 60000);
});
