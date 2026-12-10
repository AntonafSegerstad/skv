// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('../server/db');
const { createApp, ASSEMBLY_FEE_ORE } = require('../server/app');
const D = require('../server/delivery');

const parts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'parts.txt'), 'utf8'));
const BUILD = {
  cpu: 'cpu-r5-9600x', motherboard: 'mb-b650-tomahawk', ram: ['ram-ddr5-32gb-6000'], gpu: 'gpu-rtx-5060-ti-16gb',
  storage: ['ssd-sn850x-2tb'], psu: 'psu-750w-gold', case: 'case-h7-flow',
};
const YEAR = 2026;
const at = (hhmm, day = 24) => D.localTime(YEAR, hhmm, day);

// ---------- pure delivery rules ----------
test('postal codes map to the zone the sleigh passes', () => {
  assert.equal(D.zoneForAddress('111 22', 'Sweden').id, 'stockholm');
  assert.equal(D.zoneForAddress('98199', 'Sverige').id, 'norrbotten');
  assert.equal(D.zoneForAddress('211 22', 'Sweden').id, 'skane');
  assert.equal(D.zoneForAddress('411 36', 'Sweden').id, 'west');
  assert.equal(D.zoneForAddress('123', 'Sweden'), null, 'invalid postal code');
  assert.equal(D.zoneForAddress('111 22', 'Norway'), null, 'outside Sweden');
  for (let p = 10; p <= 98; p++) assert.ok(D.zoneForAddress(`${p}000`, 'Sweden'), `prefix ${p} has a zone`);
});

test('every zone is visited in order and slots do not overlap', () => {
  const starts = D.ZONES.flatMap((z) => z.slots.map((s) => Number(s.slice(0, 2))));
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  assert.equal(new Set(starts).size, starts.length);
});

test('times are Swedish local time (CET, UTC+1)', () => {
  assert.equal(new Date(at('15:00')).toISOString(), '2026-12-24T14:00:00.000Z');
  assert.equal(D.hhmm(at('15:20')), '15:20');
});

// ---------- API ----------
let server;
let port;
let db;
let clock = Date.UTC(2026, 11, 10, 12); // 10 December
let trackClock = clock;

test.before(async () => {
  db = openDatabase(':memory:');
  const app = createApp({ db, parts, now: () => clock, trackingNow: () => trackClock });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.after(() => server.close());

function request(method, urlPath, { body, cookie, raw } = {}) {
  return new Promise((resolve, reject) => {
    const data = method === 'GET' ? undefined : JSON.stringify(body || {});
    const headers = { host: `localhost:${port}` };
    if (method !== 'GET') Object.assign(headers, { 'content-type': 'application/json', origin: `http://localhost:${port}` });
    if (cookie) headers.cookie = cookie;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      if (raw) { resolve(res); return; }
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        const setCookie = res.headers['set-cookie'] ? res.headers['set-cookie'][0] : null;
        resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null, cookie: setCookie ? setCookie.split(';')[0] : null });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function register(username, postal_code, city) {
  const r = await request('POST', '/api/register', { body: {
    username, email: `${username}@example.com`, password: 'jingle bells all the way',
    first_name: 'Test', last_name: 'User', street: 'Gatan 1', postal_code, city, country: 'Sweden',
  } });
  assert.equal(r.status, 201);
  return r.cookie;
}

let anna;
let bob;
let annaOrder;

test('slots are offered only for the customer\'s zone', async () => {
  anna = await register('annatest', '111 22', 'Stockholm');
  const r = await request('GET', '/api/delivery/slots?computers=1&assembly=1', { cookie: anna });
  assert.equal(r.status, 200);
  assert.equal(r.json.zone.id, 'stockholm');
  assert.deepEqual(r.json.slots.map((s) => s.id), ['15:00', '16:00']);
  assert.equal(r.json.date, '2026-12-24');
  assert.equal(r.json.units_needed, D.UNITS_ASSEMBLED);
  assert.ok(r.json.slots.every((s) => s.available));
  const anon = await request('GET', '/api/delivery/slots');
  assert.equal(anon.status, 401);
});

test('home delivery with assembly books space and charges the assembly fee', async () => {
  const r = await request('POST', '/api/orders', { cookie: anna, body: {
    computers: [{ parts: BUILD }], assembly: true, delivery: { method: 'home', slot: '15:00' },
  } });
  assert.equal(r.status, 201);
  assert.equal(r.json.assembly_fee_ore, ASSEMBLY_FEE_ORE);
  assert.equal(r.json.delivery.method, 'home');
  assert.equal(r.json.delivery.slot_label, '15:00–16:00');
  annaOrder = r.json.order_number;
  assert.match(annaOrder, /^KV-\d{4}-\d{6}$/);
  const slots = await request('GET', '/api/delivery/slots?computers=1&assembly=1', { cookie: anna });
  assert.equal(slots.json.slots[0].remaining_units, D.SLEIGH_UNITS_PER_SLOT - D.UNITS_ASSEMBLED);
});

test('a slot in another zone is rejected', async () => {
  const r = await request('POST', '/api/orders', { cookie: anna, body: {
    computers: [{ parts: BUILD }], delivery: { method: 'home', slot: '21:00' },
  } });
  assert.equal(r.status, 409);
});

test('when the sleigh is full the slot cannot be booked', async () => {
  db.prepare('INSERT INTO sleigh_reservations (year, slot, units, note) VALUES (?, ?, ?, ?)').run(YEAR, 'stockholm@16:00', 11, 'test');
  const slots = await request('GET', '/api/delivery/slots?computers=1&assembly=0', { cookie: anna });
  const s16 = slots.json.slots.find((s) => s.id === '16:00');
  assert.equal(s16.remaining_units, 1);
  assert.equal(s16.available, false, '1 unit left, unassembled computer needs 2');
  const r = await request('POST', '/api/orders', { cookie: anna, body: {
    computers: [{ parts: BUILD }], delivery: { method: 'home', slot: '16:00' },
  } });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /no longer available/);
});

test('pickup orders need no slot and are never charged for delivery', async () => {
  const r = await request('POST', '/api/orders', { cookie: anna, body: { computers: [{ parts: BUILD }], delivery: { method: 'pickup' } } });
  assert.equal(r.status, 201);
  assert.equal(r.json.delivery.method, 'pickup');
  const none = await request('POST', '/api/orders', { cookie: anna, body: { computers: [{ parts: BUILD }] } });
  assert.equal(none.status, 400);
});

const login = async (identifier) => (await request('POST', '/api/login', { body: { identifier, password: 'jingle bells all the way' } })).cookie;

test('no bookings once the sleigh has left on Christmas Eve', async () => {
  const saved = clock;
  clock = at('08:45'); // jumping the clock forward also expires the old session (30 min idle), so log in again
  const cookie = await login('annatest');
  const r = await request('GET', '/api/delivery/slots?computers=1', { cookie });
  assert.ok(r.json.slots.every((s) => !s.available));
  clock = saved;
  anna = await login('annatest');
});

test('tracking follows the sleigh through the day until delivered', async () => {
  const get = async () => (await request('GET', `/api/orders/${annaOrder}/tracking`, { cookie: anna })).json;

  trackClock = Date.UTC(2026, 11, 10, 12);
  let t = await get();
  assert.equal(t.status, 'assembling');
  assert.equal(t.customer.zone_name, 'Stockholm');

  trackClock = at('07:00');
  t = await get();
  assert.equal(t.status, 'waiting');
  assert.ok(t.steps.find((s) => s.key === 'assembled').done);

  trackClock = at('13:30');
  t = await get();
  assert.equal(t.status, 'on_the_way');
  assert.match(t.location, /Gävleborg and Dalarna/);
  assert.match(t.headline, /2 areas before yours/);
  assert.ok(t.sleigh.progress > 0 && t.sleigh.progress < 1);

  trackClock = at('15:01');
  t = await get();
  assert.equal(t.status, 'arriving');
  assert.match(t.eta, /Arriving in about \d+ minutes?/);

  trackClock = at('16:30');
  t = await get();
  assert.equal(t.status, 'delivered');
  assert.equal(t.done, true);
  assert.ok(t.steps.every((s) => s.done));
});

test('customers cannot track other customers\' orders', async () => {
  bob = await register('bobtest', '211 22', 'Malmö');
  const r = await request('GET', `/api/orders/${annaOrder}/tracking`, { cookie: bob });
  assert.equal(r.status, 404);
  const bad = await request('GET', '/api/orders/..%2f..%2fetc/tracking', { cookie: anna });
  assert.equal(bad.status, 404);
  const anon = await request('GET', `/api/orders/${annaOrder}/tracking`);
  assert.equal(anon.status, 401);
});

test('live tracking stream sends status events', async () => {
  const res = await request('GET', `/api/orders/${annaOrder}/tracking/stream`, { cookie: anna, raw: true });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/event-stream/);
  const first = await new Promise((resolve) => {
    let buf = '';
    res.on('data', (c) => {
      buf += c;
      const m = /event: status\ndata: (.*)\n\n/.exec(buf);
      if (m) resolve(JSON.parse(m[1]));
    });
  });
  assert.equal(first.order_number, annaOrder);
  res.destroy();
});

test('account shows assembly and delivery details', async () => {
  const r = await request('GET', '/api/account', { cookie: anna });
  const o = r.json.orders.find((x) => x.order_number === annaOrder);
  assert.equal(o.assembly, true);
  assert.equal(o.delivery.method, 'home');
  assert.equal(o.delivery.zone, 'Stockholm');
});
