'use strict';
// Leveransplanering för tomten och släden (KR-029 – KR-033, KR-044).
// Värdena nedan är våra beslut för B07 och B08 och dokumenteras i README.md.

// Tomten levererar bara på julafton (24/12), i halvtimmesluckor.
// 15.00–16.00 är stängt: då visas Kalle Anka på SVT och tomten tittar.
const DELIVERY_DAY = '12-24'; // MM-DD
const DELIVERY_START = '08:00';
const DELIVERY_END = '20:00';
const SLOT_MIN = 30;
const BLACKOUTS = [{ start: '15:00', end: '16:00', reason: 'Kalle Anka visas på SVT 15.00–16.00 – då tittar tomten på tv.' }];

function hhmm(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}
function overlaps(aStart, aEnd, bStart, bEnd) {
  return minutes(aStart) < minutes(bEnd) && minutes(bStart) < minutes(aEnd);
}
/** Halvtimmesluckor över hela leveransdagen, inklusive de som är stängda. Luckorna överlappar inte (KR-030). */
function buildSlots() {
  const out = [];
  for (let t = minutes(DELIVERY_START); t + SLOT_MIN <= minutes(DELIVERY_END); t += SLOT_MIN) {
    const start = hhmm(t);
    const end = hhmm(t + SLOT_MIN);
    const blackout = BLACKOUTS.find((b) => overlaps(start, end, b.start, b.end));
    out.push({ id: `S${start.replace(':', '')}`, start, end, closed: blackout ? blackout.reason : null });
  }
  return out;
}

const CONFIG = {
  workDays: [1, 2, 3, 4, 5], // måndag–fredag (används för monteringens ledtid)
  workStart: DELIVERY_START,
  workEnd: DELIVERY_END,
  closedDates: ['12-24', '12-25', '12-26', '12-31', '01-01'], // MM-DD, verkstaden monterar inte dessa dagar
  deliveryDay: DELIVERY_DAY,
  slotMinutes: SLOT_MIN,
  blackouts: BLACKOUTS,
  // Varje lucka är en egen rutt för släden.
  routes: [],
  loadLimitUnits: 4, // slädens lastgräns per lucka
  unitsAssembled: 2, // en monterad dator i kartong
  unitsParts: 1, // omonterade delar
  // Tomtens släde är snabb: 5 + 5 + 5 + 5 + 5 = 25 min för två stopp, så två stopp hinns med per halvtimme.
  travelDepotMin: 5, // depå → första stopp, och sista stopp → depå
  travelBetweenStopsMin: 5,
  stopMin: 5, // tid per stopp
  assemblyLeadWorkDays: 2, // montering tar två arbetsdagar
  partsLeadWorkDays: 1,
  assemblyFeeOre: 49900, // fiktiv avgift, exkl. moms (B09)
};

CONFIG.routes = buildSlots();
// Rutter från före julaftonsmodellen, så att äldre beställningar fortfarande får rätt status.
const LEGACY_ROUTES = [
  { id: 'R1', start: '08:00', end: '10:00' },
  { id: 'R2', start: '10:30', end: '12:30' },
  { id: 'R3', start: '13:30', end: '15:30' },
];
function findRoute(id) {
  return CONFIG.routes.find((r) => r.id === id) || LEGACY_ROUTES.find((r) => r.id === id) || null;
}

const STATUSES = ['Beställd', 'Under montering', 'Klar för leverans', 'På väg', 'Levererad'];

function pad(n) {
  return String(n).padStart(2, '0');
}
function ymd(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return ymd(d) === s ? d : null;
}
function atTime(dateStr, hhmm) {
  const d = parseYmd(dateStr);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}
function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function isWorkDay(d) {
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return CONFIG.workDays.includes(d.getDay()) && !CONFIG.closedDates.includes(md);
}
function addWorkDays(from, n) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (isWorkDay(d)) left--;
  }
  return d;
}

/** Total rutt-tid i minuter för n stopp: depå → stopp … → depå. */
function routeDuration(stops) {
  if (stops <= 0) return 0;
  return 2 * CONFIG.travelDepotMin + stops * CONFIG.stopMin + (stops - 1) * CONFIG.travelBetweenStopsMin;
}
function maxStopsForRoute(route) {
  const window = minutes(route.end) - minutes(route.start);
  let n = 0;
  while (routeDuration(n + 1) <= window) n++;
  return n;
}
function unitsFor(assembly) {
  return assembly ? CONFIG.unitsAssembled : CONFIG.unitsParts;
}

/**
 * Kan en ny bokning med `units` läggas till en rutt som redan har `booked` = { stops, units }?
 * Tid (KR-032) och last (KR-031) kontrolleras.
 */
function fits(route, booked, units) {
  if (booked.stops + 1 > maxStopsForRoute(route)) return { ok: false, reason: 'Rutten hinns inte med fler stopp.' };
  if (booked.units + units > CONFIG.loadLimitUnits) return { ok: false, reason: 'Släden har inte plats för lasten.' };
  return { ok: true };
}

function earliestDate(now, assembly) {
  return addWorkDays(now, assembly ? CONFIG.assemblyLeadWorkDays : CONFIG.partsLeadWorkDays);
}

function isDeliveryDay(d) {
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}` === CONFIG.deliveryDay;
}

/** Nästa julafton som hinns med efter ledtiden (montering/plock). */
function deliveryDate(now, assembly) {
  const first = earliestDate(now, assembly);
  const [m, day] = CONFIG.deliveryDay.split('-').map(Number);
  let d = new Date(first.getFullYear(), m - 1, day);
  if (d < first) d = new Date(first.getFullYear() + 1, m - 1, day);
  return d;
}

/**
 * Listar leveranstider. `bookedFor(date, routeId)` → { stops, units }.
 */
function listSlots({ now = new Date(), assembly, bookedFor }) {
  const units = unitsFor(assembly);
  const date = ymd(deliveryDate(now, assembly));
  return CONFIG.routes.map((route) => {
    const base = { date, route_id: route.id, start: route.start, end: route.end, closed: !!route.closed };
    if (route.closed) return { ...base, available: false, reason: route.closed };
    const f = fits(route, bookedFor(date, route.id), units);
    return { ...base, available: f.ok, reason: f.ok ? null : f.reason };
  });
}

/** Kontrollerar en vald tid vid bokning (KR-029, KR-044). Returnerar felmeddelande eller null. */
function validateSlot({ now = new Date(), assembly, date, routeId, booked }) {
  const route = CONFIG.routes.find((r) => r.id === routeId);
  const d = parseYmd(date);
  if (!route || !d) return 'Leveranstiden finns inte.';
  if (!isDeliveryDay(d)) return 'Tomten levererar bara på julafton (24 december).';
  if (route.closed) return `Leveranstiden är stängd. ${route.closed} Välj en annan tid.`;
  const expected = deliveryDate(now, assembly);
  if (d < expected) return 'Leveranstiden är för tidig. Ledtiden hinns inte med – välj nästa julafton.';
  if (d > expected) return 'Leveranstiden ligger för långt fram. Välj närmaste julafton.';
  const f = fits(route, booked, unitsFor(assembly));
  if (!f.ok) return `Leveranstiden är fullbokad. ${f.reason} Välj en annan tid.`;
  return null;
}

/**
 * Orderstatus (B08) beräknas från klockan: montering börjar arbetsdagarna före leverans,
 * tomten är "På väg" under rutten och leveransen är klar när rutten slutar.
 */
function orderStatus(order, now = new Date()) {
  const route = findRoute(order.route_id);
  if (!route) return 'Beställd';
  const start = atTime(order.delivery_date, route.start);
  const end = atTime(order.delivery_date, route.end);
  const deliveryDay = atTime(order.delivery_date, '00:00');
  if (now >= end) return 'Levererad';
  if (now >= start) return 'På väg';
  if (now >= deliveryDay) return 'Klar för leverans';
  if (order.assembly) {
    // montering startar dagen efter beställning
    const created = new Date(order.created_at);
    const assemblyStart = addWorkDays(created, 1);
    if (now >= assemblyStart) return 'Under montering';
  }
  return 'Beställd';
}

module.exports = { CONFIG, STATUSES, listSlots, findRoute, deliveryDate, validateSlot, orderStatus, unitsFor, maxStopsForRoute, routeDuration, ymd };
