'use strict';
/*
 * Santa's sleigh delivery on Christmas Eve.
 *
 * The sleigh flies north to south over Sweden on 24 December and passes each delivery zone during
 * fixed one-hour slots. Customers can only book a slot when the sleigh passes their zone (decided by
 * the first two digits of the Swedish postal code) and when there is still room in the sleigh.
 *
 * All times are Swedish local time (CET = UTC+1 in December).
 */

const CET_OFFSET_H = 1;
const SLEIGH_UNITS_PER_SLOT = 12;   // how much the sleigh can carry per one-hour slot
const UNITS_ASSEMBLED = 3;          // a fully built computer in its box
const UNITS_PARTS = 2;              // the same parts in separate boxes
const DEPART_TIME = '08:30';        // leaves the North Pole
const ROUTE_END_TIME = '22:00';

// Zones in flying order (north to south). Postal codes are matched on their first two digits.
const ZONES = [
  { id: 'norrbotten', name: 'Norrbotten and Lapland', prefixes: [[93, 98]], slots: ['09:00', '10:00'] },
  { id: 'norrland', name: 'Västerbotten, Västernorrland and Jämtland', prefixes: [[83, 92]], slots: ['11:00', '12:00'] },
  { id: 'gavle-dalarna', name: 'Gävleborg and Dalarna', prefixes: [[77, 82]], slots: ['13:00'] },
  { id: 'malardalen', name: 'Uppsala, Västmanland and Örebro', prefixes: [[70, 76]], slots: ['14:00'] },
  { id: 'stockholm', name: 'Stockholm', prefixes: [[10, 19]], slots: ['15:00', '16:00'] },
  { id: 'east', name: 'Södermanland, Östergötland and Värmland', prefixes: [[58, 69]], slots: ['17:00'] },
  { id: 'west', name: 'Göteborg and Västra Götaland', prefixes: [[40, 54]], slots: ['18:00', '19:00'] },
  { id: 'smaland', name: 'Småland, Halland and Blekinge', prefixes: [[30, 39], [55, 57]], slots: ['20:00'] },
  { id: 'skane', name: 'Skåne', prefixes: [[20, 29]], slots: ['21:00'] },
];

const SLOT_MINUTES = 60;

function zoneForAddress(postalCode, country) {
  if (!/^(sweden|sverige)$/i.test(String(country || '').trim())) return null;
  const digits = String(postalCode || '').replace(/\D/g, '');
  if (digits.length !== 5) return null;
  const prefix = Number(digits.slice(0, 2));
  return ZONES.find((z) => z.prefixes.some(([a, b]) => prefix >= a && prefix <= b)) || null;
}

// The Christmas Eve the shop is currently selling for (next year once this year's route is over).
function deliveryYear(nowMs) {
  const y = new Date(nowMs).getUTCFullYear();
  return nowMs > localTime(y, ROUTE_END_TIME) ? y + 1 : y;
}

// Epoch ms for "HH:MM" on 24 December of the given year, Swedish time.
function localTime(year, hhmm, day = 24) {
  const [h, m] = hhmm.split(':').map(Number);
  return Date.UTC(year, 11, day, h - CET_OFFSET_H, m);
}

const unitsFor = (computers, assembled) => computers * (assembled ? UNITS_ASSEMBLED : UNITS_PARTS);

function createDelivery(db, { now = () => Date.now(), trackingNow = now, demo = null } = {}) {
  const usedUnits = db.prepare('SELECT COALESCE(SUM(units), 0) AS used FROM sleigh_reservations WHERE year = ? AND slot = ?');

  function slotInfo(year, zone, slot, unitsNeeded) {
    const start = localTime(year, slot);
    const used = usedUnits.get(year, `${zone.id}@${slot}`).used;
    const remaining = Math.max(0, SLEIGH_UNITS_PER_SLOT - used);
    let reason = null;
    if (now() >= localTime(year, DEPART_TIME)) reason = 'The sleigh has already left';
    else if (remaining < unitsNeeded) reason = 'Not enough room left in the sleigh';
    return {
      id: slot,
      start: new Date(start).toISOString(),
      end: new Date(start + SLOT_MINUTES * 60000).toISOString(),
      label: `${slot}–${String(Number(slot.slice(0, 2)) + 1).padStart(2, '0')}:00`,
      remaining_units: remaining,
      capacity_units: SLEIGH_UNITS_PER_SLOT,
      available: !reason,
      reason,
    };
  }

  // Slots offered to a customer for an order of `computers` computers.
  function slotsFor(user, computers, assembled) {
    const year = deliveryYear(now());
    const zone = zoneForAddress(user.postal_code, user.country);
    const units = unitsFor(computers, assembled);
    const base = {
      date: `${year}-12-24`,
      units_needed: units,
      route: ZONES.map((z) => ({ id: z.id, name: z.name, slots: z.slots })),
    };
    if (!zone) {
      return { ...base, zone: null, deliverable: false, slots: [],
        reason: 'Santa\'s sleigh only delivers to addresses in Sweden with a valid five-digit postal code.' };
    }
    const slots = zone.slots.map((s) => slotInfo(year, zone, s, units));
    const deliverable = slots.some((s) => s.available);
    return {
      ...base,
      zone: { id: zone.id, name: zone.name },
      deliverable,
      slots,
      reason: deliverable ? null : 'There is no room left in the sleigh when it passes your area.',
    };
  }

  // Validates a booking; returns the reservation details or throws { message }.
  function validateBooking(user, slotId, computers, assembled) {
    const offer = slotsFor(user, computers, assembled);
    if (!offer.zone) throw new Error(offer.reason);
    const slot = offer.slots.find((s) => s.id === slotId);
    if (!slot) throw new Error('Please choose one of the delivery times when Santa passes your area.');
    if (!slot.available) throw new Error(`The ${slot.label} slot is no longer available: ${slot.reason.toLowerCase()}. Please choose another time.`);
    return { year: deliveryYear(now()), zone: offer.zone, slot: slotId, units: offer.units_needed, key: `${offer.zone.id}@${slotId}` };
  }

  // ---------- real-time tracking ----------
  // Deterministic delivery minute inside the slot, so the ETA does not jump between refreshes.
  function deliveryMinute(orderNumber) {
    let h = 0;
    for (const ch of orderNumber) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 5 + (h % 50);
  }

  function tracking(order) {
    const t = trackingNow();
    const year = order.delivery_year || deliveryYear(now());
    const fmt = (ms) => new Date(ms).toISOString();
    const base = {
      order_number: order.order_number,
      method: order.delivery_method,
      assembly: Boolean(order.assembly),
      now: fmt(t),
      demo,
      shipping: { name: order.ship_name, street: order.ship_street, postal_code: order.ship_postal_code, city: order.ship_city, country: order.ship_country },
      slot_label: order.delivery_slot ? `${order.delivery_slot}–${String(Number(order.delivery_slot.slice(0, 2)) + 1).padStart(2, '0')}:00` : null,
      date: `${year}-12-24`,
    };

    if (order.delivery_method !== 'home') {
      const ready = localTime(year, '12:00', 23);
      return {
        ...base,
        status: t >= ready ? 'ready' : 'preparing',
        headline: t >= ready ? 'Ready for collection' : order.assembly ? 'The elves are assembling your computer' : 'The elves are packing your parts',
        detail: 'Collect your order in store before Christmas Eve.',
        steps: [
          { key: 'confirmed', label: 'Order confirmed', time: order.created_at, done: true },
          { key: 'ready', label: 'Ready for collection', time: fmt(ready), done: t >= ready },
        ],
      };
    }

    const zoneIndex = ZONES.findIndex((z) => z.id === order.delivery_zone);
    const zone = ZONES[zoneIndex];
    const slotStart = localTime(year, order.delivery_slot);
    const slotEnd = slotStart + SLOT_MINUTES * 60000;
    const deliveredAt = slotStart + deliveryMinute(order.order_number) * 60000;
    const depart = localTime(year, DEPART_TIME);
    const routeEnd = localTime(year, ROUTE_END_TIME);
    const zoneStart = localTime(year, zone.slots[0]);
    const packed = localTime(year, '08:00');
    const assembled = localTime(year, '18:00', 23);

    const steps = [{ key: 'confirmed', label: 'Order confirmed', time: order.created_at, done: true }];
    if (order.assembly) steps.push({ key: 'assembled', label: 'Assembled and tested by the elves', time: fmt(assembled), done: t >= assembled });
    steps.push(
      { key: 'packed', label: 'Packed in Santa\'s sleigh', time: fmt(packed), done: t >= packed },
      { key: 'departed', label: 'Santa left the North Pole', time: fmt(depart), done: t >= depart },
      { key: 'nearby', label: `Santa reached ${zone.name}`, time: fmt(zoneStart), done: t >= zoneStart },
      { key: 'delivered', label: 'Delivered to your home', time: fmt(deliveredAt), done: t >= deliveredAt },
    );
    const current = steps.find((s) => !s.done);

    // Where is the sleigh?
    const routeProgress = (ms) => Math.min(1, Math.max(0, (ms - depart) / (routeEnd - depart)));
    let location;
    let currentZone = -1;
    if (t < depart) location = 'At the North Pole, getting ready';
    else if (t >= routeEnd) location = 'Back at the North Pole – all presents delivered';
    else {
      currentZone = ZONES.findIndex((z) => {
        const s = localTime(year, z.slots[0]);
        const e = localTime(year, z.slots[z.slots.length - 1]) + SLOT_MINUTES * 60000;
        return t >= s && t < e;
      });
      location = currentZone >= 0 ? `Flying over ${ZONES[currentZone].name}` : 'Flying south from the North Pole';
    }

    let status;
    let headline;
    let eta;
    if (t >= deliveredAt) {
      status = 'delivered';
      headline = 'Delivered! Merry Christmas!';
      eta = `Delivered at ${hhmm(deliveredAt)}`;
    } else if (t >= slotStart) {
      status = 'arriving';
      const min = Math.max(1, Math.round((deliveredAt - t) / 60000));
      headline = 'Santa is almost at your door!';
      eta = `Arriving in about ${min} minute${min === 1 ? '' : 's'}`;
    } else if (t >= depart) {
      status = 'on_the_way';
      // Areas the sleigh still has to visit before reaching the customer's area.
      const stopsAway = zoneIndex - Math.max(currentZone, 0);
      headline = currentZone === zoneIndex ? 'Santa is in your area!'
        : stopsAway <= 0 ? 'Santa is heading to your area'
          : `Santa is on the way – ${stopsAway} area${stopsAway === 1 ? '' : 's'} before yours`;
      eta = `Expected between ${hhmm(slotStart)} and ${hhmm(slotEnd)}`;
    } else {
      status = order.assembly && t < assembled ? 'assembling' : 'waiting';
      headline = status === 'assembling' ? 'The elves are assembling your computer' : 'Waiting for Christmas Eve';
      eta = `Delivery on 24 December between ${hhmm(slotStart)} and ${hhmm(slotEnd)}`;
    }

    return {
      ...base,
      status,
      headline,
      eta,
      location,
      current_step: current ? current.key : null,
      steps,
      sleigh: { progress: routeProgress(t), zone_index: currentZone },
      route: ZONES.map((z, i) => {
        const s = localTime(year, z.slots[0]);
        const e = localTime(year, z.slots[z.slots.length - 1]) + SLOT_MINUTES * 60000;
        return { id: z.id, name: z.name, from: hhmm(s), to: hhmm(e), progress: routeProgress((s + e) / 2), passed: t >= e, here: i === currentZone };
      }),
      customer: { zone_index: zoneIndex, zone_name: zone.name, slot: order.delivery_slot, delivered_at: t >= deliveredAt ? fmt(deliveredAt) : null },
      done: t >= deliveredAt,
    };
  }

  return { slotsFor, validateBooking, tracking };
}

// "15:20" in Swedish time.
function hhmm(ms) {
  const d = new Date(ms + CET_OFFSET_H * 3600000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

// Simulated Christmas Eve for demos: replays 08:00–23:00 on 24 December at `speed`× and loops.
function demoClock(speed, realNow = () => Date.now()) {
  const startReal = realNow();
  const year = deliveryYear(startReal);
  const from = localTime(year, '08:00');
  const span = localTime(year, '23:00') - from;
  return () => from + (((realNow() - startReal) * speed) % span);
}

module.exports = {
  ZONES, SLEIGH_UNITS_PER_SLOT, UNITS_ASSEMBLED, UNITS_PARTS,
  zoneForAddress, deliveryYear, localTime, unitsFor, createDelivery, demoClock, hhmm,
};
