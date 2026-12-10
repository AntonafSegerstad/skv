// Steg 3: leveranstider, bokning med kapacitetskontroll, status och faktura via API:t (D-20–D-24).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/app.js';

const dir = mkdtempSync(join(tmpdir(), 'krets-del-'));
const clock = { now: new Date('2026-12-10T12:00:00+01:00') };
let server, base;
before(async () => {
  server = createApp({
    catalogFile: join(dir, 'catalog.json'), seedFile: new URL('../../data/Katalog.txt', import.meta.url),
    supplementFile: new URL('../../data/catalog-supplement.json', import.meta.url), presetsFile: new URL('../../data/presets.json', import.meta.url),
    deliveryFile: new URL('../../data/delivery.json', import.meta.url),
    dbFile: join(dir, 'kunder.db'), now: () => clock.now,
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const presets = JSON.parse(readFileSync(new URL('../../data/presets.json', import.meta.url), 'utf8')).presets;
const address = { street: 'Tomtegatan 1', postalCode: '123 45', city: 'Mora' };
let n = 0;
async function customer() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    let json = null; try { json = await res.json(); } catch { /* tomt */ }
    return { status: res.status, body: json };
  };
  n += 1;
  const r = await call('POST', '/api/account/register', { name: `Kund ${n}`, email: `leverans${n}-${Date.now()}@exempel.se`, password: 'julklapp2026!', ...address });
  assert.equal(r.status, 201);
  return call;
}
const order = (call, windowId, { builds = [{ selection: presets[0].selection }], requestId = `req-${Math.random().toString(36).slice(2, 12)}`, addr = address } = {}) =>
  call('POST', '/api/orders', { requestId, builds, delivery: { windowId, address: addr } });

test('KR-029/KR-033: lediga tider är julaftonens fönster, aldrig 15–16 (Kalle Anka)', async () => {
  const r = await (await fetch(`${base}/api/delivery/slots?computers=1`)).json();
  assert.equal(r.date, '2026-12-24');
  assert.deepEqual(r.slots.map((s) => s.label), ['08:00–10:00', '10:00–12:00', '12:00–14:00', '14:00–15:00', '16:00–18:00', '18:00–20:00']);
  assert.ok(r.slots.every((s) => s.available));
  assert.match(r.blackouts[0].reason, /Kalle Anka/);
  assert.equal(r.paymentTermsDays, 14);
});

test('KR-028/KR-034/D-22/D-24: beställning sparar adress, leveranstid, montering, inslagning och faktura', async () => {
  const call = await customer();
  const r = await order(call, '2026-12-24T10:00', { addr: { street: 'Renvägen 7', postalCode: '98138', city: 'Kiruna' } });
  assert.equal(r.status, 201);
  const o = r.body.order;
  assert.deepEqual(o.delivery.address, { street: 'Renvägen 7', postalCode: '981 38', city: 'Kiruna' });
  assert.equal(o.delivery.label, '10:00–12:00');
  assert.equal(o.delivery.date, '2026-12-24');
  assert.equal(o.assembly, true);
  assert.equal(o.giftWrap, true);
  assert.equal(o.status.code, 'ordered');
  assert.equal(o.invoice.dueDate, '2026-12-24');
  assert.equal(o.invoice.paymentTermsDays, 14);
  assert.match(o.invoice.invoiceNumber, /^F-\d{8}-/);
});

test('beställning utan giltig leveranstid eller adress avvisas och sparas inte', async () => {
  const call = await customer();
  assert.equal((await call('POST', '/api/orders', { requestId: 'req-utan-lev-1', builds: [{ selection: presets[0].selection }] })).status, 400);
  assert.equal((await order(call, '2026-12-24T15:00')).status, 400, 'Kalle Anka-tid finns inte');
  assert.equal((await order(call, '2026-12-25T10:00')).status, 400);
  const bad = await order(call, '2026-12-24T08:00', { addr: { street: '', postalCode: '1', city: '' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.postalCode);
  assert.equal((await call('GET', '/api/account/orders')).body.orders.length, 0);
});

test('KR-031: en beställning som gör att släden överskrider lastgränsen erbjuds inte', async () => {
  const call = await customer();
  const seven = Array.from({ length: 7 }, () => ({ selection: presets[0].selection }));
  const r = await order(call, '2026-12-24T16:00', { builds: seven });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /last|datorer/i);
  const slots = await (await fetch(`${base}/api/delivery/slots?computers=7`)).json();
  assert.ok(slots.slots.every((s) => !s.available));
});

test('KR-032/KR-044: vid två samtidiga försök att boka sista platsen bekräftas högst ett', async () => {
  const first = await customer();
  assert.equal((await order(first, '2026-12-24T14:00')).status, 201); // 14–15 rymmer 2 stopp
  const [a, b] = [await customer(), await customer()];
  const results = await Promise.all([order(a, '2026-12-24T14:00'), order(b, '2026-12-24T14:00')]);
  const codes = results.map((r) => r.status).sort();
  assert.deepEqual(codes, [201, 409]);
  const loser = results.find((r) => r.status === 409);
  assert.match(loser.body.error, /välj en ny tid/i);
  assert.equal(loser.body.code, 'slot_full');
  const slot = (await (await fetch(`${base}/api/delivery/slots?computers=1`)).json()).slots.find((s) => s.id === '2026-12-24T14:00');
  assert.equal(slot.available, false);
  assert.match(slot.reason, /Fullbokad/);
});

test('KR-045: upprepat köpförsök bokar inte släden två gånger', async () => {
  const call = await customer();
  const before = (await (await fetch(`${base}/api/delivery/slots?computers=1`)).json()).slots.find((s) => s.id === '2026-12-24T18:00').remainingStops;
  const rs = await Promise.all([1, 2, 3].map(() => order(call, '2026-12-24T18:00', { requestId: 'req-samma-forsok' })));
  assert.equal(new Set(rs.map((r) => r.body.order.orderNumber)).size, 1);
  const after = (await (await fetch(`${base}/api/delivery/slots?computers=1`)).json()).slots.find((s) => s.id === '2026-12-24T18:00').remainingStops;
  assert.equal(after, before - 1);
});

test('KR-036/D-23: kunden kan följa status fram till och efter leverans', async () => {
  const call = await customer();
  const o = (await order(call, '2026-12-24T12:00')).body.order;
  const status = async () => (await call('GET', `/api/account/orders/${o.orderNumber}`)).body.order.status.code;
  try {
    clock.now = new Date('2026-12-23T10:00:00+01:00'); assert.equal(await status(), 'assembly');
    clock.now = new Date('2026-12-24T09:00:00+01:00'); assert.equal(await status(), 'ready');
    clock.now = new Date('2026-12-24T12:15:00+01:00'); assert.equal(await status(), 'on_the_way');
    clock.now = new Date('2026-12-26T10:00:00+01:00'); assert.equal(await status(), 'delivered');
  } finally {
    clock.now = new Date('2026-12-10T12:00:00+01:00');
  }
});

test('D-20: efter sista beställningsdag kan årets julafton inte bokas', async () => {
  const call = await customer();
  try {
    clock.now = new Date('2026-12-23T08:00:00+01:00');
    const slots = await (await fetch(`${base}/api/delivery/slots?computers=1`)).json();
    assert.equal(slots.date, '2027-12-24');
    assert.equal((await order(call, '2026-12-24T08:00')).status, 400);
  } finally {
    clock.now = new Date('2026-12-10T12:00:00+01:00');
  }
});

// ---------- D-26: gästbeställningar ----------
const guestCall = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch { /* tomt */ }
  return { status: res.status, body: json };
};
const guest = { name: 'Gäst Gästsson', email: 'Gast@Exempel.se', phone: '' };

test('D-26: gäst kan beställa utan konto med namn, e-post, adress och leveranstid', async () => {
  const r = await guestCall('POST', '/api/orders', { requestId: 'req-gast-0001', builds: [{ selection: presets[0].selection }], guest, delivery: { windowId: '2026-12-24T16:00', address } });
  assert.equal(r.status, 201);
  assert.equal(r.body.guest, true);
  assert.match(r.body.order.orderNumber, /^KV-/);
  assert.equal(r.body.order.invoice.paymentTermsDays, 14);
  assert.equal(r.body.order.contact.email, 'gast@exempel.se');
  // samma gästförsök igen → samma order (KR-045)
  const again = await guestCall('POST', '/api/orders', { requestId: 'req-gast-0001', builds: [{ selection: presets[0].selection }], guest, delivery: { windowId: '2026-12-24T16:00', address } });
  assert.equal(again.body.order.orderNumber, r.body.order.orderNumber);
});

test('D-26/KR-039: gästbeställning utan giltiga kontaktuppgifter stoppas', async () => {
  const r = await guestCall('POST', '/api/orders', { requestId: 'req-gast-0002', builds: [{ selection: presets[0].selection }], guest: { name: '', email: 'nej' }, delivery: { windowId: '2026-12-24T16:00', address } });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.name);
  assert.ok(r.body.errors.email);
  const none = await guestCall('POST', '/api/orders', { requestId: 'req-gast-0003', builds: [{ selection: presets[0].selection }], delivery: { windowId: '2026-12-24T16:00', address } });
  assert.equal(none.status, 400);
});

test('D-26/KR-036/KR-046: beställning följs med ordernummer + e-post; fel e-post ger inget', async () => {
  const placed = (await guestCall('POST', '/api/orders', { requestId: 'req-gast-0004', builds: [{ selection: presets[0].selection }], guest, delivery: { windowId: '2026-12-24T16:00', address } })).body.order;
  const ok = await guestCall('POST', '/api/orders/track', { orderNumber: placed.orderNumber, email: ' GAST@exempel.se ' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.order.status.code, 'ordered');
  assert.equal(ok.body.order.invoice.invoiceNumber, placed.invoice.invoiceNumber);
  const wrong = await guestCall('POST', '/api/orders/track', { orderNumber: placed.orderNumber, email: 'annan@exempel.se' });
  assert.equal(wrong.status, 404);
  assert.match(wrong.body.error, /Ingen beställning/);
  // kontokund kan också följa sin order på samma sätt
  const call = await customer();
  const mine = (await order(call, '2026-12-24T16:00')).body.order;
  const me = (await call('GET', '/api/account/me')).body;
  assert.equal((await guestCall('POST', '/api/orders/track', { orderNumber: mine.orderNumber, email: me.email })).status, 200);
});

test('D-26: gästbeställningar syns inte i någon kontohistorik och gästen kan inte logga in', async () => {
  const call = await customer();
  const mine = (await call('GET', '/api/account/orders')).body.orders;
  assert.ok(mine.every((o) => !o.contact || o.contact.email !== 'gast@exempel.se'));
  const login = await guestCall('POST', '/api/account/login', { email: 'gast@kretsverket.invalid', password: '!' });
  assert.equal(login.status, 401);
});

test('KR-027: montering och inslagning kopplas till varje bygge i beställningen', async () => {
  const call = await customer();
  const r = await order(call, '2026-12-24T18:00', { builds: [{ name: 'Första', selection: presets[0].selection }, { name: 'Andra', selection: presets[1].selection }] });
  assert.equal(r.status, 201);
  for (const b of r.body.order.builds) { assert.equal(b.assembly, true); assert.equal(b.giftWrap, true); }
});
