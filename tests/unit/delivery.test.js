// Steg 3: leveransfönster, kapacitet, orderstatus och faktura (D-20–D-24).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateDeliveryConfig, deliveryPlan, windowCapacity, slotAvailability, orderStatus, invoiceFor, STATUS_STEPS } from '../../shared/delivery.js';

const config = JSON.parse(readFileSync(new URL('../../data/delivery.json', import.meta.url), 'utf8'));
const at = (iso) => new Date(iso);

test('KR-029/KR-030: konfigurationen är giltig – fönster överlappar inte och ligger aldrig under Kalle Anka', () => {
  assert.deepEqual(validateDeliveryConfig(config), []);
  const bad = { ...config, windows: [...config.windows, ['15:00', '15:30']] };
  assert.ok(validateDeliveryConfig(bad).some((e) => /Kalle Anka/.test(e)));
  const overlap = { ...config, windows: [['08:00', '10:00'], ['09:00', '11:00']] };
  assert.ok(validateDeliveryConfig(overlap).some((e) => /överlappar/.test(e)));
});

test('D-20: leverans endast på julafton; bokning mot nästa julafton vars sista beställningsdag inte passerat', () => {
  const p = deliveryPlan(config, at('2026-12-10T12:00:00+01:00'));
  assert.equal(p.date, '2026-12-24');
  assert.equal(p.bookable, true);
  assert.equal(p.windows.length, 6);
  assert.ok(p.windows.every((w) => w.start.toISOString().startsWith('2026-12-24')));
  assert.ok(!p.windows.some((w) => w.label.startsWith('15')), 'inget fönster 15–16');
  assert.equal(p.windows[0].id, '2026-12-24T08:00');
  // efter sista beställningsdag → nästa år
  const late = deliveryPlan(config, at('2026-12-23T08:00:00+01:00'));
  assert.equal(late.date, '2027-12-24');
});

test('KR-032: antal stopp per fönster följer restid och tid per stopp; KR-031: max 6 datorer', () => {
  const p = deliveryPlan(config, at('2026-12-10T12:00:00+01:00'));
  assert.deepEqual(windowCapacity(config, p.windows[0]), { stops: 4, computers: 6 }); // 120 / (20 + 10)
  assert.deepEqual(windowCapacity(config, p.windows[3]), { stops: 2, computers: 6 }); // 14–15
});

test('KR-031/KR-033/KR-044: fullbokade fönster och för tung last erbjuds inte', () => {
  const p = deliveryPlan(config, at('2026-12-10T12:00:00+01:00'));
  const booked = { '2026-12-24T08:00': { stops: 4, computers: 4 }, '2026-12-24T10:00': { stops: 1, computers: 5 } };
  const slots = slotAvailability(config, p, booked, 2);
  const s08 = slots.find((s) => s.id === '2026-12-24T08:00');
  const s10 = slots.find((s) => s.id === '2026-12-24T10:00');
  const s12 = slots.find((s) => s.id === '2026-12-24T12:00');
  assert.equal(s08.available, false); assert.match(s08.reason, /Fullbokad/);
  assert.equal(s10.available, false); assert.match(s10.reason, /last/i); // 5 + 2 > 6
  assert.equal(s12.available, true); assert.equal(s12.remainingStops, 4);
  assert.equal(slotAvailability(config, p, {}, 7).every((s) => !s.available), true, '7 datorer får aldrig plats');
});

test('KR-036/D-23: status räknas fram från tiden, även efter leverans', () => {
  const order = { createdAt: '2026-12-10T12:00:00+01:00', delivery: { start: '2026-12-24T12:00:00+01:00', end: '2026-12-24T14:00:00+01:00' } };
  const s = (iso) => orderStatus(order, config, at(iso)).code;
  assert.equal(s('2026-12-10T13:00:00+01:00'), 'ordered');
  assert.equal(s('2026-12-23T09:00:00+01:00'), 'assembly');
  assert.equal(s('2026-12-24T09:00:00+01:00'), 'ready');
  assert.equal(s('2026-12-24T12:30:00+01:00'), 'on_the_way');
  assert.equal(s('2026-12-24T14:00:00+01:00'), 'delivered');
  assert.equal(s('2027-01-15T10:00:00+01:00'), 'delivered');
  const st = orderStatus(order, config, at('2026-12-24T09:00:00+01:00'));
  assert.equal(st.steps.length, STATUS_STEPS.length);
  assert.deepEqual(st.steps.map((x) => x.state), ['done', 'done', 'current', 'todo', 'todo']);
  assert.match(st.label, /Inslagen/);
});

test('D-24: faktura med 14 dagars betalningstid och momsspecifikation', () => {
  const inv = invoiceFor({ orderNumber: 'KV-20261210-ABC234', createdAt: '2026-12-10T12:00:00+01:00', totalKr: 24393 }, config);
  assert.equal(inv.invoiceNumber, 'F-20261210-ABC234');
  assert.equal(inv.invoiceDate, '2026-12-10');
  assert.equal(inv.dueDate, '2026-12-24');
  assert.equal(inv.paymentTermsDays, 14);
  assert.equal(inv.totalKr, 24393);
  assert.equal(inv.vatKr, 4878.6); // 24393 − 24393 / 1,25
  assert.equal(inv.netKr, 19514.4);
});
