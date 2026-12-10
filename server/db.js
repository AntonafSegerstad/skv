'use strict';
// SQLite database (built into Node >= 22.13 as node:sqlite, no dependencies).
// All queries use prepared statements with bound parameters – never string concatenation.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  username          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  email             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash     TEXT    NOT NULL,
  first_name        TEXT    NOT NULL,
  last_name         TEXT    NOT NULL,
  phone             TEXT,
  street            TEXT    NOT NULL,
  postal_code       TEXT    NOT NULL,
  city              TEXT    NOT NULL,
  country           TEXT    NOT NULL DEFAULT 'Sweden',
  marketing_opt_in  INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at     TEXT,
  password_changed_at TEXT  NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Only a SHA-256 hash of the session token is stored, so a leaked database cannot be used to hijack sessions.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT    PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS orders (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number       TEXT    NOT NULL UNIQUE,
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status             TEXT    NOT NULL DEFAULT 'confirmed',
  total_ex_vat_ore   INTEGER NOT NULL,
  vat_ore            INTEGER NOT NULL,
  total_inc_vat_ore  INTEGER NOT NULL,
  points_earned      INTEGER NOT NULL DEFAULT 0,
  ship_name          TEXT    NOT NULL,
  ship_street        TEXT    NOT NULL,
  ship_postal_code   TEXT    NOT NULL,
  ship_city          TEXT    NOT NULL,
  ship_country       TEXT    NOT NULL,
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  computer_no  INTEGER NOT NULL,
  category     TEXT    NOT NULL,
  part_id      TEXT    NOT NULL,
  part_name    TEXT    NOT NULL,
  price_ore    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

-- Bonus point ledger; the balance is the sum of all rows for a user.
CREATE TABLE IF NOT EXISTS bonus_transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id    INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  points      INTEGER NOT NULL,
  reason      TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_bonus_user ON bonus_transactions(user_id);

-- Brute-force protection: failed attempts per account identifier and per IP address.
CREATE TABLE IF NOT EXISTS auth_throttle (
  key           TEXT    PRIMARY KEY,
  failures      INTEGER NOT NULL,
  window_start  INTEGER NOT NULL,
  locked_until  INTEGER
);

-- Space booked in Santa's sleigh. slot = "<zone>@<HH:MM>" on 24 December of the given year.
CREATE TABLE IF NOT EXISTS sleigh_reservations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  year        INTEGER NOT NULL,
  slot        TEXT    NOT NULL,
  units       INTEGER NOT NULL,
  order_id    INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  note        TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_sleigh_slot ON sleigh_reservations(year, slot);

-- Security audit log (never contains passwords).
CREATE TABLE IF NOT EXISTS auth_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event       TEXT    NOT NULL,
  identifier  TEXT,
  ip          TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`;

function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Columns added after the first release; added in place so existing databases keep their data.
const ORDER_COLUMNS = {
  assembly: 'INTEGER NOT NULL DEFAULT 0',
  assembly_fee_ore: 'INTEGER NOT NULL DEFAULT 0',
  delivery_method: "TEXT NOT NULL DEFAULT 'pickup'",
  delivery_fee_ore: 'INTEGER NOT NULL DEFAULT 0',
  delivery_year: 'INTEGER',
  delivery_zone: 'TEXT',
  delivery_slot: 'TEXT',
};

function migrate(db) {
  const existing = new Set(db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name));
  for (const [name, type] of Object.entries(ORDER_COLUMNS)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
  }
}

// Runs fn inside a transaction; rolls back on any error.
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDatabase, transaction };
