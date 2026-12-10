// Steg 3 (D-20–D-24): leveransfönster på julafton, slädens kapacitet, orderstatus och faktura.
// Rena funktioner – all konfiguration kommer från data/delivery.json, tiden skickas in (testbart).

const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];

/** Returnerar en lista med fel (tom = giltig). Säkerställer KR-029 (Kalle Anka) och KR-030 (en släde, inga överlapp). */
export function validateDeliveryConfig(c) {
  const errors = [];
  const wins = (c?.windows ?? []).map(([a, b]) => [toMin(a), toMin(b), `${a}–${b}`]);
  if (!wins.length) errors.push('Inga leveransfönster.');
  for (const w of wins) if (!(w[1] > w[0])) errors.push(`Fönstret ${w[2]} är ogiltigt.`);
  const sorted = [...wins].sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < sorted.length; i++) if (overlaps(sorted[i - 1], sorted[i])) errors.push(`Fönstren ${sorted[i - 1][2]} och ${sorted[i][2]} överlappar (bara en släde).`);
  for (const bo of c?.blackouts ?? []) {
    const b = [toMin(bo.from), toMin(bo.to)];
    for (const w of wins) if (overlaps(w, b)) errors.push(`Fönstret ${w[2]} krockar med ${bo.reason ?? 'spärrad tid'} (${bo.from}–${bo.to}).`);
  }
  if ((c?.sleighs ?? 1) !== 1) errors.push('Endast en släde stöds.');
  if (!(c?.maxComputersPerTrip > 0)) errors.push('maxComputersPerTrip saknas.');
  if (!(c?.travelMinutesPerStop + c?.minutesPerStop > 0)) errors.push('Restid och tid per stopp saknas.');
  return errors;
}

const iso = (date, time, offset) => new Date(`${date}T${time}:00${offset}`);

/** Lokalt datum (YYYY-MM-DD) i konfigurationens tidszon. */
export function localDate(d, offset = '+01:00') {
  const sign = offset.startsWith('-') ? -1 : 1;
  const [h, m] = offset.slice(1).split(':').map(Number);
  return new Date(new Date(d).getTime() + sign * (h * 60 + m) * 60000).toISOString().slice(0, 10);
}

/** Nästa julafton som går att boka: { date, deadline, bookable, windows:[{ id, start, end, label, minutes }] }. */
export function deliveryPlan(c, now = new Date()) {
  const off = c.utcOffset;
  let year = Number(localDate(now, off).slice(0, 4));
  let deadline;
  for (let i = 0; i < 3; i++, year++) {
    deadline = iso(`${year}-${c.orderDeadline.monthDay}`, c.orderDeadline.time, off);
    deadline = new Date(deadline.getTime() + 59 * 1000); // t.o.m. hh:mm:59
    if (now <= deadline) break;
  }
  const date = `${year}-${c.deliveryMonthDay}`;
  const windows = c.windows.map(([a, b]) => ({
    id: `${date}T${a}`, start: iso(date, a, off), end: iso(date, b, off), label: `${a}–${b}`, minutes: toMin(b) - toMin(a),
  }));
  return { date, deadline, bookable: now <= deadline, windows };
}

/** KR-031/KR-032: hur många stopp och datorer en tur i fönstret klarar. */
export function windowCapacity(c, w) {
  return { stops: Math.floor(w.minutes / (c.travelMinutesPerStop + c.minutesPerStop)), computers: c.maxComputersPerTrip };
}

/**
 * Tillgänglighet per fönster för en beställning med `computers` datorer.
 * booked: { windowId: { stops, computers } } – redan bokat.
 */
export function slotAvailability(c, plan, booked, computers) {
  return plan.windows.map((w) => {
    const cap = windowCapacity(c, w);
    const b = booked[w.id] ?? { stops: 0, computers: 0 };
    const remainingStops = Math.max(0, cap.stops - b.stops);
    const remainingComputers = Math.max(0, cap.computers - b.computers);
    let reason = null;
    if (!plan.bookable) reason = 'Sista beställningsdag har passerat.';
    else if (remainingStops < 1) reason = 'Fullbokad';
    else if (computers > remainingComputers) reason = computers > cap.computers
      ? `För stor last: släden rymmer högst ${cap.computers} datorer per tur.`
      : `För stor last: släden har plats för ${remainingComputers} datorer till i den här turen.`;
    return { id: w.id, label: w.label, start: w.start.toISOString(), end: w.end.toISOString(), remainingStops, remainingComputers, available: !reason, reason };
  });
}

export const STATUS_STEPS = [
  { code: 'ordered', label: 'Beställd' },
  { code: 'assembly', label: 'Under montering' },
  { code: 'ready', label: 'Inslagen och klar för leverans' },
  { code: 'on_the_way', label: 'På väg med tomtens släde' },
  { code: 'delivered', label: 'Levererad' },
];

/** KR-036/D-23: status utifrån tiden. order: { createdAt, delivery: { start, end } }. */
export function orderStatus(order, c, now = new Date()) {
  const start = new Date(order.delivery.start);
  const end = new Date(order.delivery.end);
  const year = localDate(start, c.utcOffset).slice(0, 4);
  const assembly = iso(`${year}-${c.assemblyStartsMonthDay}`, '00:00', c.utcOffset);
  const dayStart = iso(localDate(start, c.utcOffset), '00:00', c.utcOffset);
  const code = now >= end ? 'delivered' : now >= start ? 'on_the_way' : now >= dayStart ? 'ready' : now >= assembly ? 'assembly' : 'ordered';
  const idx = STATUS_STEPS.findIndex((s) => s.code === code);
  return {
    code, label: STATUS_STEPS[idx].label,
    steps: STATUS_STEPS.map((s, i) => ({ ...s, state: i < idx || code === 'delivered' ? 'done' : i === idx ? 'current' : 'todo' })),
  };
}

/** D-24: faktura med betalningstid och momsspecifikation. Belopp i kronor (moms på öre). */
export function invoiceFor(order, c) {
  const days = c.invoice?.paymentTermsDays ?? 14;
  const rate = c.invoice?.vatRate ?? 0.25;
  const invoiceDate = localDate(order.createdAt, c.utcOffset);
  const due = new Date(`${invoiceDate}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + days);
  const totalOre = Math.round(order.totalKr * 100);
  const netOre = Math.round(totalOre / (1 + rate));
  return {
    invoiceNumber: `F-${String(order.orderNumber).replace(/^KV-/, '')}`,
    invoiceDate, dueDate: due.toISOString().slice(0, 10), paymentTermsDays: days,
    totalKr: order.totalKr, netKr: netOre / 100, vatKr: (totalOre - netOre) / 100, vatRate: rate,
  };
}
