// Kunddatabas (steg 2) med Nodes inbyggda SQLite. Alla frågor använder parametrar (inga strängbyggda SQL).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function openDb(file) {
  const path = file instanceof URL ? fileURLToPath(file) : file;
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT,
      street TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      city TEXT NOT NULL,
      bonus_member INTEGER NOT NULL DEFAULT 0,
      bonus_since TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      request_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      total_kr INTEGER NOT NULL,
      builds_json TEXT NOT NULL,
      UNIQUE (customer_id, request_id)
    );
  `);

  // Migrering (steg 3): leveransuppgifter på beställningar. Läggs till om de saknas i en äldre databas.
  const cols = new Set(db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  for (const [name, type] of [['guest_name', 'TEXT'], ['guest_email', 'TEXT'], ['guest_phone', 'TEXT'], ['delivery_window', 'TEXT'], ['delivery_start', 'TEXT'], ['delivery_end', 'TEXT'], ['delivery_label', 'TEXT'], ['delivery_street', 'TEXT'], ['delivery_postal_code', 'TEXT'], ['delivery_city', 'TEXT'], ['computers', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!cols.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS orders_delivery_window ON orders (delivery_window)');

  // D-26: reserverad kundpost för gästbeställningar. Lösenordshashen '!' kan aldrig verifieras → ingen inloggning.
  const GUEST_EMAIL = 'gast@kretsverket.invalid';
  db.prepare("INSERT OR IGNORE INTO customers (email, password_hash, name, street, postal_code, city, created_at) VALUES (?, '!', 'Gäst', '-', '-', '-', ?)").run(GUEST_EMAIL, new Date().toISOString());
  const guestCustomerId = Number(db.prepare('SELECT id FROM customers WHERE email = ?').get(GUEST_EMAIL).id);

  const q = {
    insertCustomer: db.prepare(`INSERT INTO customers (email, password_hash, name, phone, street, postal_code, city, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    customerByEmail: db.prepare('SELECT * FROM customers WHERE email = ?'),
    customerById: db.prepare('SELECT * FROM customers WHERE id = ?'),
    updateCustomer: db.prepare('UPDATE customers SET name = ?, email = ?, phone = ?, street = ?, postal_code = ?, city = ? WHERE id = ?'),
    setBonus: db.prepare('UPDATE customers SET bonus_member = ?, bonus_since = ? WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)'),
    sessionCustomer: db.prepare('SELECT c.* FROM sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = ? AND s.expires_at > ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteExpired: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    orderByRequest: db.prepare('SELECT * FROM orders WHERE customer_id = ? AND request_id = ?'),
    orderByNumber: db.prepare('SELECT * FROM orders WHERE customer_id = ? AND order_number = ?'),
    ordersForCustomer: db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC, id DESC'),
    insertOrder: db.prepare(`INSERT INTO orders (order_number, customer_id, request_id, created_at, status, total_kr, builds_json,
        delivery_window, delivery_start, delivery_end, delivery_label, delivery_street, delivery_postal_code, delivery_city, computers, guest_name, guest_email, guest_phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    orderForTracking: db.prepare('SELECT o.*, c.email AS customer_email FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.order_number = ?'),
    bookedOnDate: db.prepare('SELECT delivery_window AS id, COUNT(*) AS stops, COALESCE(SUM(computers), 0) AS computers FROM orders WHERE delivery_window LIKE ? GROUP BY delivery_window'),
  };

  const isUnique = (err) => /UNIQUE constraint failed/i.test(String(err?.message));

  return {
    close: () => db.close(),
    guestCustomerId,
    /** D-26: order för uppföljning – bara om e-posten tillhör beställaren (gäst eller kontokund). */
    orderForTracking(orderNumber, email) {
      const row = q.orderForTracking.get(orderNumber);
      if (!row) return null;
      const owner = row.customer_id === guestCustomerId ? row.guest_email : row.customer_email;
      return owner && owner === email ? row : null;
    },

    /** Skapar kund. Returnerar { ok, id } eller { ok:false, duplicate:true } (KR-043). */
    createCustomer(v, passwordHash) {
      try {
        const r = q.insertCustomer.run(v.email, passwordHash, v.name, v.phone, v.street, v.postalCode, v.city, new Date().toISOString());
        return { ok: true, id: Number(r.lastInsertRowid) };
      } catch (err) {
        if (isUnique(err)) return { ok: false, duplicate: true };
        throw err;
      }
    },
    customerByEmail: (email) => q.customerByEmail.get(email) ?? null,
    customerById: (id) => q.customerById.get(id) ?? null,
    updateCustomer(id, v) {
      try {
        q.updateCustomer.run(v.name, v.email, v.phone, v.street, v.postalCode, v.city, id);
        return { ok: true };
      } catch (err) {
        if (isUnique(err)) return { ok: false, duplicate: true };
        throw err;
      }
    },
    setBonus(id, member) {
      q.setBonus.run(member ? 1 : 0, member ? new Date().toISOString() : null, id);
    },

    createSession(tokenHash, customerId) {
      const now = Date.now();
      q.deleteExpired.run(now);
      q.insertSession.run(tokenHash, customerId, now + SESSION_TTL_MS);
      return SESSION_TTL_MS;
    },
    sessionCustomer: (tokenHash) => q.sessionCustomer.get(tokenHash, Date.now()) ?? null,
    deleteSession: (tokenHash) => q.deleteSession.run(tokenHash),

    /** Bokade stopp och datorer per fönster ett visst datum: { windowId: { stops, computers } }. */
    bookedOn(date) {
      return Object.fromEntries(q.bookedOnDate.all(`${date}T%`).map((r) => [r.id, { stops: Number(r.stops), computers: Number(r.computers) }]));
    },

    /**
     * Sparar en beställning atomiskt (BEGIN IMMEDIATE):
     *  1. samma (kund, requestId) ger samma beställning (KR-045),
     *  2. leveransfönstrets kapacitet kontrolleras på nytt i samma transaktion (KR-044),
     *  3. makeNumber() anropas på nytt vid krock i ordernummer.
     * checkCapacity() → null om det får plats, annars { code, error }.
     */
    createOrder(customerId, requestId, makeNumber, o, checkCapacity = () => null) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing = q.orderByRequest.get(customerId, requestId);
        if (existing) { db.exec('COMMIT'); return { created: false, row: existing }; }
        const full = checkCapacity();
        if (full) { db.exec('ROLLBACK'); return { created: false, rejected: full }; }
        const d = o.delivery ?? {};
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            q.insertOrder.run(makeNumber(), customerId, requestId, o.createdAt ?? new Date().toISOString(), o.status, o.totalKr, JSON.stringify(o.builds),
              d.windowId ?? null, d.start ?? null, d.end ?? null, d.label ?? null, d.address?.street ?? null, d.address?.postalCode ?? null, d.address?.city ?? null, o.computers ?? 0, o.guest?.name ?? null, o.guest?.email ?? null, o.guest?.phone ?? null);
            const row = q.orderByRequest.get(customerId, requestId);
            db.exec('COMMIT');
            return { created: true, row };
          } catch (err) {
            if (!isUnique(err)) throw err; // annars krock i ordernummer – försök med nytt nummer
          }
        }
        throw new Error('order-number');
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { /* redan avslutad */ }
        throw err;
      }
    },
    ordersForCustomer: (customerId) => q.ordersForCustomer.all(customerId),
    orderByNumber: (customerId, orderNumber) => q.orderByNumber.get(customerId, orderNumber) ?? null,
  };
}
