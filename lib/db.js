'use strict';
// Kunddatabas i SQLite (node:sqlite, inbyggd i Node 22.13+). KR-022 – KR-026, KR-035, KR-048.
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function openDb(file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kretsverket.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT,
      bonus_member INTEGER NOT NULL DEFAULT 0,
      bonus_since TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      label TEXT,
      recipient TEXT NOT NULL,
      street TEXT NOT NULL,
      postal_code TEXT NOT NULL,
      city TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      idempotency_key TEXT NOT NULL,
      build_json TEXT NOT NULL,
      assembly INTEGER NOT NULL,
      address_json TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      route_id TEXT NOT NULL,
      load_units INTEGER NOT NULL,
      parts_total_ore INTEGER NOT NULL,
      assembly_fee_ore INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (customer_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS orders_slot ON orders(delivery_date, route_id);
  `);
  return db;
}

// KR-048: envägshash med salt (scrypt).
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}
function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
}
function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

/** Kör fn i en skrivtransaktion. BEGIN IMMEDIATE låser databasen så att två bokningar inte kan ta samma plats. */
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { openDb, hashPassword, verifyPassword, sha256, transaction };
