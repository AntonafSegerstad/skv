import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../../public/js/apiClient.js';
import { CATEGORIES } from '../../shared/catalog.js';

const emptyCats = () => Object.fromEntries(CATEGORIES.map((c) => [c.key, []]));
const jsonRes = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('KR-001: hämtar katalogen från konfigurerad bas-URL utan cache', async () => {
  let called;
  const api = createApiClient({ baseUrl: 'https://api.exempel.se/', fetchImpl: async (url, opts) => { called = { url, opts }; return jsonRes(200, { categories: { ...emptyCats(), cpu: [{ id: 'a', vendor: 'A', model: 'B' }] } }); } });
  const r = await api.fetchCatalog();
  assert.equal(called.url, 'https://api.exempel.se/api/catalog');
  assert.equal(called.opts.cache, 'no-store');
  assert.equal(r.ok, true);
  assert.equal(r.catalog.categories.cpu[0].id, 'a');
});

test('KR-037: nätverksfel ger begripligt fel, ingen krasch', async () => {
  const api = createApiClient({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  const r = await api.fetchCatalog();
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, 'network');
  assert.match(r.error.message, /försök igen/i);
});

test('KR-037: HTTP-fel ger fel med status', async () => {
  const api = createApiClient({ fetchImpl: async () => jsonRes(503, { error: 'x' }) });
  const r = await api.fetchCatalog();
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, 'http');
  assert.match(r.error.message, /503/);
});

test('ogiltigt svar (fel format eller ej JSON) ger fel', async () => {
  for (const fetchImpl of [
    async () => jsonRes(200, { foo: 1 }),
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }),
  ]) {
    const r = await createApiClient({ fetchImpl }).fetchCatalog();
    assert.equal(r.ok, false);
    assert.equal(r.error.kind, 'invalid');
  }
});

test('KR-038: giltig tom katalog är inte ett fel', async () => {
  const r = await createApiClient({ fetchImpl: async () => jsonRes(200, { categories: emptyCats() }) }).fetchCatalog();
  assert.equal(r.ok, true);
  assert.equal(r.isEmpty, true);
});

test('KR-052: validateBuild skickar urvalet till servern och tolkar 422 som svar', async () => {
  let body;
  const api = createApiClient({ fetchImpl: async (url, opts) => { body = JSON.parse(opts.body); return jsonRes(422, { canAddToCart: false, reasons: ['x'], unknownIds: [{ category: 'cpu', id: 'q' }] }); } });
  const r = await api.validateBuild({ cpu: 'q' });
  assert.deepEqual(body, { selection: { cpu: 'q' } });
  assert.equal(r.ok, true);
  assert.equal(r.summary.canAddToCart, false);
});

test('D-13: fetchPresets hämtar färdiga byggen och hanterar fel utan krasch', async () => {
  const ok = await createApiClient({ fetchImpl: async (url) => { assert.match(url, /\/api\/presets$/); return jsonRes(200, { presets: [{ id: 'p', name: 'P', selection: { cpu: 'a', ram: 'r' } }, { bad: 1 }] }); } }).fetchPresets();
  assert.equal(ok.ok, true);
  assert.equal(ok.presets.length, 1);
  assert.deepEqual(ok.presets[0].selection.ram, ['r']);
  const net = await createApiClient({ fetchImpl: async () => { throw new TypeError('x'); } }).fetchPresets();
  assert.equal(net.ok, false);
  const bad = await createApiClient({ fetchImpl: async () => jsonRes(200, { nope: 1 }) }).fetchPresets();
  assert.equal(bad.ok, false);
});

test('steg 2: kontoanrop skickar JSON med cookies och returnerar fält-fel utan krasch', async () => {
  let seen;
  const api = createApiClient({ fetchImpl: async (url, opts) => { seen = { url, opts }; return { ok: false, status: 400, json: async () => ({ error: 'Kontrollera', errors: { email: 'fel' } }) }; } });
  const r = await api.account.register({ email: 'x' });
  assert.equal(seen.url, '/api/account/register');
  assert.equal(seen.opts.method, 'POST');
  assert.equal(seen.opts.credentials, 'same-origin');
  assert.equal(seen.opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(r, { ok: false, status: 400, data: { error: 'Kontrollera', errors: { email: 'fel' } }, error: 'Kontrollera', errors: { email: 'fel' } });
  const net = await createApiClient({ fetchImpl: async () => { throw new TypeError('x'); } }).account.me();
  assert.equal(net.ok, false);
  assert.equal(net.status, 0);
  assert.match(net.error, /försök igen/i);
});
