'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../lib/delivery');

const MONDAY = new Date(2026, 11, 7, 9, 0); // måndag 7 dec 2026
const empty = () => ({ stops: 0, units: 0 });

test('KR-029: tomten levererar bara på julafton, varje halvtimme 08–20', () => {
  const slots = d.listSlots({ now: MONDAY, assembly: true, bookedFor: empty });
  assert.ok(slots.every((s) => s.date === '2026-12-24'));
  assert.equal(slots.length, 24);
  assert.equal(slots[0].start, '08:00');
  assert.equal(slots.at(-1).end, '20:00');
  for (const s of slots) {
    const [h1, m1] = s.start.split(':').map(Number);
    const [h2, m2] = s.end.split(':').map(Number);
    assert.equal(h2 * 60 + m2 - (h1 * 60 + m1), 30);
  }
});

test('Kalle Anka: 15.00–16.00 är stängt och anges med skäl', () => {
  const slots = d.listSlots({ now: MONDAY, assembly: false, bookedFor: empty });
  const closed = slots.filter((s) => s.closed);
  assert.deepEqual(closed.map((s) => s.start), ['15:00', '15:30']);
  for (const s of closed) {
    assert.equal(s.available, false);
    assert.match(s.reason, /Kalle Anka/);
  }
  assert.ok(slots.find((s) => s.start === '14:30').available);
  assert.ok(slots.find((s) => s.start === '16:00').available);
  assert.match(d.validateSlot({ now: MONDAY, assembly: false, date: '2026-12-24', routeId: 'S1530', booked: empty() }), /Kalle Anka/);
});

test('Om ledtiden inte hinns före julafton erbjuds nästa års julafton', () => {
  const late = new Date(2026, 11, 23, 9, 0);
  const slots = d.listSlots({ now: late, assembly: true, bookedFor: empty });
  assert.ok(slots.every((s) => s.date === '2027-12-24'));
  assert.match(d.validateSlot({ now: late, assembly: true, date: '2026-12-24', routeId: 'S0800', booked: empty() }), /för tidig/);
});

test('KR-030: luckorna överlappar inte (en släde)', () => {
  const r = d.CONFIG.routes;
  for (let i = 1; i < r.length; i++) assert.ok(r[i].start >= r[i - 1].end);
});

test('KR-031: lastgränsen stoppar en bokning', () => {
  const slots = d.listSlots({ now: MONDAY, assembly: true, bookedFor: () => ({ stops: 1, units: 3 }) });
  assert.ok(slots.every((s) => !s.available));
  const parts = d.listSlots({ now: MONDAY, assembly: false, bookedFor: () => ({ stops: 1, units: 3 }) });
  assert.ok(parts.filter((s) => !s.closed).every((s) => s.available));
});

test('KR-032: antal stopp per lucka begränsas av restid och tid per stopp', () => {
  const route = d.CONFIG.routes[0];
  const max = d.maxStopsForRoute(route);
  assert.ok(max >= 1);
  assert.ok(d.routeDuration(max) <= 30);
  assert.ok(d.routeDuration(max + 1) > 30);
  const err = d.validateSlot({ now: MONDAY, assembly: false, date: '2026-12-24', routeId: 'S0800', booked: { stops: max, units: 0 } });
  assert.match(err, /fullbokad/i);
});

test('validateSlot: annat datum än julafton och okänd lucka nekas', () => {
  assert.match(d.validateSlot({ now: MONDAY, assembly: true, date: '2026-12-09', routeId: 'S0800', booked: empty() }), /julafton/);
  assert.match(d.validateSlot({ now: MONDAY, assembly: true, date: '2027-12-24', routeId: 'S0800', booked: empty() }), /långt fram/);
  assert.ok(d.validateSlot({ now: MONDAY, assembly: true, date: '2026-12-24', routeId: 'S0815', booked: empty() }));
  assert.equal(d.validateSlot({ now: MONDAY, assembly: true, date: '2026-12-24', routeId: 'S0800', booked: empty() }), null);
});

test('B08: orderstatus följer tiden', () => {
  const order = { delivery_date: '2026-12-24', route_id: 'S0900', assembly: 1, created_at: MONDAY.toISOString() };
  assert.equal(d.orderStatus(order, MONDAY), 'Beställd');
  assert.equal(d.orderStatus(order, new Date(2026, 11, 8, 12)), 'Under montering');
  assert.equal(d.orderStatus(order, new Date(2026, 11, 24, 7)), 'Klar för leverans');
  assert.equal(d.orderStatus(order, new Date(2026, 11, 24, 9, 10)), 'På väg');
  assert.equal(d.orderStatus(order, new Date(2026, 11, 24, 9, 30)), 'Levererad');
});

test('Äldre beställningar med gamla rutt-ID:n får fortfarande status', () => {
  const order = { delivery_date: '2026-12-10', route_id: 'R1', assembly: 0, created_at: MONDAY.toISOString() };
  assert.equal(d.orderStatus(order, new Date(2026, 11, 10, 11)), 'Levererad');
});
