// KR-050: krypterad anslutning i drift.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/app.js';

const dir = mkdtempSync(join(tmpdir(), 'krets-https-'));
let server, base;
before(async () => {
  server = createApp({ catalogFile: join(dir, 'c.json'), seedFile: new URL('../../data/Katalog.txt', import.meta.url), dbFile: ':memory:', forceHttps: true });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('KR-050: okrypterade anrop bakom proxy omdirigeras till HTTPS', async () => {
  const r = await fetch(`${base}/#konto`, { headers: { 'x-forwarded-proto': 'http', host: 'kretsverket.example' }, redirect: 'manual' });
  assert.equal(r.status, 308);
  assert.equal(r.headers.get('location'), `https://${new URL(base).host}/`); // fetch tillåter inte eget Host-huvud
  const api = await fetch(`${base}/api/account/login`, { method: 'POST', headers: { 'x-forwarded-proto': 'http', host: 'kretsverket.example', 'content-type': 'application/json' }, body: '{}', redirect: 'manual' });
  assert.equal(api.status, 308, 'även API-anrop – inloggningsuppgifter skickas aldrig okrypterat');
});

test('KR-050: krypterade anrop får HSTS och säkra cookies', async () => {
  const r = await fetch(`${base}/api/account/register`, {
    method: 'POST', headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Https Test', email: `https-${Date.now()}@exempel.se`, password: 'julklapp2026!', street: 'Gatan 1', postalCode: '12345', city: 'Ort' }),
  });
  assert.equal(r.status, 201);
  assert.match(r.headers.get('strict-transport-security'), /max-age=\d+/);
  assert.match(r.headers.get('set-cookie'), /; Secure/);
});
