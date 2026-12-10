// Creates the database and fills it with TEST accounts, orders, bonus points and sleigh bookings.
//   npm run seed            add test users (skips users that already exist)
//   npm run seed:reset      delete the database first and start from scratch (stop the server first)
//
// The test passwords are documented in TEST-ACCOUNTS.md. Never use these accounts in production.
const fs = require('fs');
const path = require('path');
const { openDatabase, transaction } = require('../server/db');
const { hashPassword } = require('../server/security');
const Delivery = require('../server/delivery');
const { ASSEMBLY_FEE_ORE } = require('../server/app');
const Compat = require('../public/compat.js');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kretsverket.db');
const parts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'parts.txt'), 'utf8'));
const byId = (cat, id) => {
  const p = parts[cat].find((x) => x.id === id);
  if (!p) throw new Error(`Unknown ${cat} ${id}`);
  return p;
};

const BUILDS = {
  budget: { cpu: 'cpu-r5-9600x', motherboard: 'mb-b650-tomahawk', ram: 'ram-ddr5-32gb-6000', gpu: 'gpu-rtx-5060-ti-16gb', storage: 'ssd-sn850x-2tb', psu: 'psu-750w-gold', case: 'case-h7-flow' },
  workstation: { cpu: 'cpu-r5-9600x', motherboard: 'mb-b650-tomahawk', ram: ['ram-ddr5-32gb-6000', 'ram-ddr5-32gb-6000'], gpu: 'gpu-rtx-5060-ti-16gb', storage: ['ssd-sn850x-2tb', 'ssd-sn850x-2tb'], psu: 'psu-750w-gold', case: 'case-h7-flow' },
  office: { cpu: 'cpu-r5-9600x', motherboard: 'mb-b650-tomahawk', ram: 'ram-ddr5-32gb-6000', storage: 'ssd-sn850x-2tb', psu: 'psu-750w-gold', case: 'case-h7-flow' },
};

// Orders without "home" were collected in store earlier in the year. "home" = delivery slot on Christmas Eve.
const USERS = [
  {
    username: 'anna.andersson', email: 'anna.andersson@example.com', password: 'Pepparkaka-Snö-2026',
    first_name: 'Anna', last_name: 'Andersson', phone: '+46 70 123 45 67',
    street: 'Storgatan 12', postal_code: '111 22', city: 'Stockholm', country: 'Sweden', marketing_opt_in: 1,
    orders: [{ builds: ['budget'], daysAgo: 40 }, { builds: ['office'], daysAgo: 6, assembly: true, home: '16:00' }],
  },
  {
    username: 'erik_nilsson', email: 'erik.nilsson@example.com', password: 'Glögg och lussekatter!',
    first_name: 'Erik', last_name: 'Nilsson', phone: null,
    street: 'Kungsportsavenyn 5', postal_code: '411 36', city: 'Göteborg', country: 'Sweden', marketing_opt_in: 0,
    orders: [{ builds: ['budget', 'budget'], daysAgo: 15, home: '18:00' }],
  },
  {
    username: 'sofia-lind', email: 'sofia.lind@example.com', password: 'Renarna-Drar-Släden-9',
    first_name: 'Sofia', last_name: 'Lind', phone: '+46 73 987 65 43',
    street: 'Stortorget 3', postal_code: '211 22', city: 'Malmö', country: 'Sweden', marketing_opt_in: 1,
    orders: [],
  },
  {
    username: 'tomten', email: 'tomten@example.com', password: 'Nordpolen-Verkstad-24dec',
    first_name: 'Jul', last_name: 'Tomte', phone: '+46 8 24 12 24',
    street: 'Tomteland 1', postal_code: '981 99', city: 'Kiruna', country: 'Sweden', marketing_opt_in: 0,
    orders: [{ builds: ['office'], daysAgo: 300 }, { builds: ['workstation'], daysAgo: 120 },
      { builds: ['budget', 'office'], daysAgo: 2, assembly: true, home: '09:00' }],
  },
];

// Space already booked by other customers, so some slots are full or almost full.
const OTHER_BOOKINGS = [
  { slot: 'stockholm@15:00', units: 12, note: 'Fully booked by other customers' },
  { slot: 'stockholm@16:00', units: 7, note: 'Other customers' },
  { slot: 'norrbotten@10:00', units: 12, note: 'Fully booked by other customers' },
  { slot: 'west@19:00', units: 6, note: 'Other customers' },
  { slot: 'skane@21:00', units: 8, note: 'Other customers' },
];

async function main() {
  if (process.argv.includes('--reset')) {
    for (const f of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) fs.rmSync(f, { force: true });
    console.log(`Deleted ${DB_FILE}`);
  }
  const db = openDatabase(DB_FILE);
  const year = Delivery.deliveryYear(Date.now());

  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  const insertUser = db.prepare(`INSERT INTO users (username, email, password_hash, first_name, last_name, phone, street, postal_code, city, country, marketing_opt_in, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertBonus = db.prepare('INSERT INTO bonus_transactions (user_id, order_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?)');
  const insertOrder = db.prepare(`INSERT INTO orders (order_number, user_id, total_ex_vat_ore, vat_ore, total_inc_vat_ore, points_earned,
    ship_name, ship_street, ship_postal_code, ship_city, ship_country, created_at, assembly, assembly_fee_ore, delivery_method,
    delivery_fee_ore, delivery_year, delivery_zone, delivery_slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertItem = db.prepare('INSERT INTO order_items (order_id, computer_no, category, part_id, part_name, price_ore) VALUES (?, ?, ?, ?, ?, ?)');
  const insertReservation = db.prepare('INSERT INTO sleigh_reservations (year, slot, units, order_id, note) VALUES (?, ?, ?, ?, ?)');

  const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString();
  let orderSeq = 1000 + db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;

  if (!db.prepare('SELECT 1 FROM sleigh_reservations WHERE order_id IS NULL LIMIT 1').get()) {
    for (const b of OTHER_BOOKINGS) insertReservation.run(year, b.slot, b.units, null, b.note);
    console.log('  added sleigh bookings from other customers');
  }

  for (const u of USERS) {
    if (exists.get(u.username)) {
      console.log(`  skip ${u.username} (already exists)`);
      continue;
    }
    const hash = await hashPassword(u.password);
    const zone = Delivery.zoneForAddress(u.postal_code, u.country);
    transaction(db, () => {
      const created = iso(400);
      const { lastInsertRowid: userId } = insertUser.run(u.username, u.email, hash, u.first_name, u.last_name, u.phone,
        u.street, u.postal_code, u.city, u.country, u.marketing_opt_in, created);
      insertBonus.run(userId, null, 100, 'Welcome bonus', created);

      for (const o of u.orders) {
        const builds = o.builds.map((name) => {
          const b = Object.fromEntries(Object.entries(BUILDS[name]).map(([cat, id]) => [cat, Array.isArray(id) ? id.map((x) => byId(cat, x)) : byId(cat, id)]));
          if (!Compat.checkBuild(b).complete) throw new Error(`Seed build ${name} is not complete`);
          return b;
        });
        const assemblyFee = o.assembly ? ASSEMBLY_FEE_ORE * builds.length : 0;
        const ex = builds.reduce((s, b) => s + Compat.allParts(b).reduce((t, p) => t + p.purchase_price_ore, 0), 0) + assemblyFee;
        const inc = Math.round(ex * 1.25);
        const points = Math.floor(inc / 1000);
        const when = iso(o.daysAgo);
        const number = `KV-${new Date(when).getFullYear()}-${++orderSeq}`;
        if (o.home && !zone.slots.includes(o.home)) throw new Error(`${o.home} is not a slot for ${zone.id}`);
        const { lastInsertRowid: orderId } = insertOrder.run(number, userId, ex, inc - ex, inc, points,
          `${u.first_name} ${u.last_name}`, u.street, u.postal_code, u.city, u.country, when,
          o.assembly ? 1 : 0, assemblyFee, o.home ? 'home' : 'pickup', 0,
          o.home ? year : null, o.home ? zone.id : null, o.home || null);
        if (o.home) insertReservation.run(year, `${zone.id}@${o.home}`, Delivery.unitsFor(builds.length, o.assembly), orderId, null);
        builds.forEach((b, i) => {
          for (const c of Compat.CATEGORIES) {
            const value = b[c.key];
            for (const p of Array.isArray(value) ? value : value ? [value] : []) {
              insertItem.run(orderId, i + 1, c.label, p.id, `${p.vendor} ${p.model}`, p.purchase_price_ore);
            }
          }
        });
        insertBonus.run(userId, orderId, points, `Order ${number}`, when);
      }
    });
    console.log(`  added ${u.username}`);
  }
  console.log(`Database ready: ${DB_FILE}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
