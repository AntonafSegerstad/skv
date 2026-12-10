'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createApp } = require('../server');
const { openDb } = require('../lib/db');

const GOOD = {
  cpu: 'cpu-r5-9600x',
  motherboard: 'mb-b650-tomahawk',
  ram: 'ram-ddr5-32gb-6000',
  gpu: 'gpu-rtx-5060-ti-16gb',
  storage: ['ssd-sn850x-2tb'],
  psu: 'psu-750w-gold',
  case: 'case-h7-flow',
};

let server, base, db;
const clock = { now: new Date(2026, 11, 7, 9, 0) };

test.before(async () => {
  db = openDb(':memory:');
  server = http.createServer(createApp({ db, now: () => clock.now }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function client() {
  let cookie = '';
  return async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}

async function registered(email) {
  const c = client();
  const r = await c('POST', '/api/auth/register', { email, password: 'hemligt-losen', name: 'Test Testsson' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const a = await c('POST', '/api/me/addresses', { recipient: 'Test', street: 'Tomtegatan 1', postal_code: '12345', city: 'Nordpolen' });
  assert.equal(a.status, 201);
  return { c, addressId: a.data.addresses[0].id };
}

test('KR-001: katalog-API per kategori och komponent', async () => {
  const c = client();
  const all = await c('GET', '/api/catalog');
  assert.equal(all.status, 200);
  assert.equal(all.data.categories.length, 7);
  const cpus = await c('GET', '/api/catalog/cpu');
  assert.equal(cpus.data.items.length, 30);
  const one = await c('GET', '/api/components/cpu-r5-9600x');
  assert.equal(one.data.model, 'Ryzen 5 9600X');
  assert.equal((await c('GET', '/api/components/nope')).status, 404);
  assert.equal((await c('GET', '/api/catalog/nope')).status, 404);
});

test('KR-019/020/021/042/043/048: konto, inloggning, utloggning', async () => {
  const c = client();
  const bad = await c('POST', '/api/auth/register', { email: 'inte-epost', password: 'kort', name: '' });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.fields.email && bad.data.fields.password && bad.data.fields.name);

  assert.equal((await c('POST', '/api/auth/register', { email: 'a@test.se', password: 'hemligt-losen', name: 'A' })).status, 201);
  assert.equal((await c('GET', '/api/me')).data.email, 'a@test.se');
  const dup = await client()('POST', '/api/auth/register', { email: 'A@test.se', password: 'annat-losen1', name: 'A2' });
  assert.equal(dup.status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM customers').get().n >= 1, true);

  const row = db.prepare("SELECT * FROM customers WHERE email = 'a@test.se'").get();
  assert.notEqual(row.password_hash, 'hemligt-losen');
  assert.ok(row.password_salt.length >= 32);

  await c('POST', '/api/auth/logout');
  assert.equal((await c('GET', '/api/me')).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { email: 'a@test.se', password: 'fel-losenord' })).status, 401);
  assert.equal((await c('POST', '/api/auth/login', { email: 'a@test.se', password: 'hemligt-losen' })).status, 200);
  assert.equal((await c('GET', '/api/me')).status, 200);
});

test('KR-022/023/025/026: uppgifter, adresser och bonus sparas', async () => {
  const { c } = await registered('b@test.se');
  assert.equal((await c('PUT', '/api/me', { email: 'b@test.se', name: 'Nytt Namn', phone: '070-123 45 67' })).status, 200);
  assert.equal((await c('PUT', '/api/me/bonus', { member: true })).data.bonus.member, true);
  const bad = await c('POST', '/api/me/addresses', { recipient: 'x', street: 'y', postal_code: '12', city: 'z' });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.fields.postal_code);
  await c('POST', '/api/auth/logout');
  await c('POST', '/api/auth/login', { email: 'b@test.se', password: 'hemligt-losen' });
  const me = (await c('GET', '/api/me')).data;
  assert.equal(me.name, 'Nytt Namn');
  assert.equal(me.bonus.member, true);
  assert.equal(me.addresses[0].postal_code, '123 45');
});

test('KR-035/045/046/024: beställning, idempotens och åtkomst', async () => {
  const { c, addressId } = await registered('c@test.se');
  const order = { idempotency_key: 'nyckel-0001', build: GOOD, assembly: true, address_id: addressId, delivery_date: '2026-12-24', route_id: 'S0800' };
  const first = await c('POST', '/api/orders', order);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.match(first.data.order_number, /^KV-/);
  const again = await c('POST', '/api/orders', order);
  assert.equal(again.data.order_number, first.data.order_number);
  assert.equal((await c('GET', '/api/orders')).data.orders.length, 1);

  const other = await registered('d@test.se');
  assert.equal((await other.c('GET', `/api/orders/${first.data.order_number}`)).status, 404);
  assert.equal((await other.c('GET', '/api/orders')).data.orders.length, 0);
  assert.equal((await client()('GET', '/api/orders')).status, 401);

  // annan kunds adress kan inte användas
  const steal = await other.c('POST', '/api/orders', { ...order, idempotency_key: 'nyckel-0002' });
  assert.equal(steal.status, 400);
});

test('KR-017/052: ogiltigt bygge kan inte beställas via direkt anrop', async () => {
  const { c, addressId } = await registered('e@test.se');
  const r = await c('POST', '/api/orders', {
    idempotency_key: 'nyckel-0003',
    build: { ...GOOD, motherboard: 'mb-z890-tomahawk' },
    assembly: false,
    address_id: addressId,
    delivery_date: '2026-12-24',
    route_id: 'S0830',
  });
  assert.equal(r.status, 422);
  assert.ok(r.data.check.conflicts.length);
});

test('KR-031/033/044: fullbokad tid kan inte bokas, samtidiga försök ger högst en bokning', async () => {
  const users = await Promise.all(['f1', 'f2', 'f3'].map((n) => registered(`${n}@test.se`)));
  // S1000 på julafton: lastgräns 4 enheter = två monterade datorer
  const tries = users.map((u, i) =>
    u.c('POST', '/api/orders', { idempotency_key: `samtidig-${i}-xx`, build: GOOD, assembly: true, address_id: u.addressId, delivery_date: '2026-12-24', route_id: 'S1000' })
  );
  const results = await Promise.all(tries);
  assert.equal(results.filter((r) => r.status === 201).length, 2, JSON.stringify(results.map((r) => r.status)));
  assert.equal(results.filter((r) => r.status === 409).length, 1);
  const slots = (await users[0].c('GET', '/api/delivery/slots?assembly=1')).data.slots;
  assert.equal(slots.find((s) => s.date === '2026-12-24' && s.route_id === 'S1000').available, false);
});

test('B05/KR-036: levererad beställning syns som tidigare inköp med status', async () => {
  const { c, addressId } = await registered('g@test.se');
  const r = await c('POST', '/api/orders', { idempotency_key: 'nyckel-0010', build: GOOD, assembly: false, address_id: addressId, delivery_date: '2026-12-24', route_id: 'S0900' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.status, 'Beställd');
  const saved = clock.now;
  clock.now = new Date(2026, 11, 24, 9, 30);
  try {
    // Sessionen gäller 7 dagar, så logga in igen efter tidshoppet till julafton.
    await c('POST', '/api/auth/login', { email: 'g@test.se', password: 'hemligt-losen' });
    assert.equal((await c('GET', `/api/orders/${r.data.order_number}`)).data.status, 'Levererad');
  } finally {
    clock.now = saved;
  }
});

test('Julafton: 15–16 kan inte bokas (Kalle Anka) och andra datum nekas', async () => {
  const { c, addressId } = await registered('h@test.se');
  const base = { build: GOOD, assembly: true, address_id: addressId };
  const kalle = await c('POST', '/api/orders', { ...base, idempotency_key: 'nyckel-0020', delivery_date: '2026-12-24', route_id: 'S1500' });
  assert.equal(kalle.status, 409);
  assert.match(kalle.data.error, /Kalle Anka/);
  const fel = await c('POST', '/api/orders', { ...base, idempotency_key: 'nyckel-0021', delivery_date: '2026-12-23', route_id: 'S0800' });
  assert.equal(fel.status, 409);
  const slots = (await c('GET', '/api/delivery/slots?assembly=1')).data;
  assert.ok(slots.slots.every((s) => s.date === '2026-12-24'));
  assert.deepEqual(slots.config.blackouts.map((b) => [b.start, b.end]), [['15:00', '16:00']]);
});

test('Bygglistan: kontrollen ger utgråning och förslag, och slumpat bygge går att beställa', async () => {
  const c = client();
  const chk = await c('POST', '/api/build/check', { build: { ...GOOD, motherboard: 'mb-z890-tomahawk' } });
  assert.equal(chk.status, 200);
  assert.equal(chk.data.status, 'conflict');
  assert.ok(chk.data.suggestions.length);
  assert.ok(Object.keys(chk.data.blocked).length);
  const rnd = await c('POST', '/api/build/random');
  assert.equal(rnd.status, 200);
  assert.equal(rnd.data.check.status, 'ok');
  const again = await c('POST', '/api/build/check', { build: rnd.data.build });
  assert.equal(again.data.approved, true);
});

test('KR-049: interna fel visar inga detaljer, ogiltig JSON ger 400', async () => {
  const res = await fetch(base + '/api/build/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oj' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(!/at |stack/i.test(body.error));
});

test('statiska filer och skydd mot katalogvandring', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.equal((await fetch(base + '/..%2fserver.js')).status, 404);
});
