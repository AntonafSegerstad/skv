'use strict';
// Password hashing, session tokens, input validation and brute-force throttling.
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// ---------- Password hashing (scrypt, OWASP Password Storage Cheat Sheet parameters) ----------
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keylen: 64 };
const MAXMEM = 256 * 1024 * 1024;

// NFKC-normalise so the same password typed on different keyboards/OSes hashes identically (NIST SP 800-63B).
const normalizePassword = (pw) => String(pw).normalize('NFKC');

async function hashPassword(password, params = SCRYPT) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(normalizePassword(password), salt, params.keylen,
    { N: params.N, r: params.r, p: params.p, maxmem: MAXMEM });
  // Self-describing format so parameters can be raised later without breaking old hashes.
  return `scrypt$${params.N}$${params.r}$${params.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(normalizePassword(password), Buffer.from(saltB64, 'base64'), expected.length,
    { N: Number(N), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return crypto.timingSafeEqual(key, expected);
}

const needsRehash = (stored) => !String(stored).startsWith(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$`);

// Used when the account does not exist, so the response time does not reveal whether a username is registered.
let dummyHashPromise;
async function burnPasswordCheck(password) {
  dummyHashPromise = dummyHashPromise || hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(password, await dummyHashPromise);
  return false;
}

// ---------- Password policy (OWASP ASVS / NIST SP 800-63B) ----------
// Length-based, no composition rules, block common/contextual passwords, allow all Unicode and paste.
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const COMMON_PASSWORDS = new Set([
  '123456789012', '1234567890123', 'qwertyuiopas', 'password1234', 'passwordpassword', 'iloveyou1234',
  'qwerty123456', '111111111111', '000000000000', 'abcdefghijkl', 'abc123abc123', 'letmeinletmein',
  'welcome12345', 'adminadmin123', 'administrator', 'changeme1234', 'football1234', 'baseball1234',
  'sunshine1234', 'princess1234', 'dragon123456', 'monkey123456', 'superman1234', 'trustno1trustno1',
  'passw0rd1234', 'p@ssw0rd1234', 'p@ssword1234', 'qwertyqwerty', 'asdfghjklasdf', 'zxcvbnmzxcvbnm',
  'lösenord1234', 'losenord1234', 'sommar123456', 'vinter123456', 'hösten123456', 'julafton1234',
  'santaclaus123', 'merrychristmas', 'christmas2026', 'christmas2025', 'tomteshoppen', 'tomteshoppen1', 'kretsverket', 'kretsverket1', 'kretsverket123',
  'tomteshoppen123', 'hejhejhejhej', 'sverige12345', 'stockholm123', 'göteborg1234',
]);

function validatePassword(password, { username = '', email = '' } = {}) {
  if (typeof password !== 'string') return 'Enter a password.';
  const pw = normalizePassword(password);
  const length = [...pw].length;
  if (length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  const lower = pw.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(pw) || /^(0123456789|1234567890|abcdefghijklmnopqrstuvwxyz)/.test(lower)) {
    return 'This password is too common. Choose something harder to guess, such as a few random words.';
  }
  const local = String(email).split('@')[0].toLowerCase();
  if ((username && lower.includes(String(username).toLowerCase())) || (local.length >= 4 && lower.includes(local))) {
    return 'The password must not contain your username or email address.';
  }
  return null;
}

// ---------- Session tokens ----------
const newSessionToken = () => crypto.randomBytes(32).toString('base64url'); // 256 bits of entropy
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// ---------- Input validation ----------
const clean = (v) => (typeof v === 'string' ? v.normalize('NFC').trim() : '');
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const FIELD_RULES = {
  username: { label: 'Username', max: 32, re: /^[A-Za-z0-9._-]{3,32}$/, msg: 'Use 3–32 characters: letters, numbers, dot, dash or underscore.' },
  email: { label: 'Email', max: 254, re: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, msg: 'Enter an email address like name@example.com.' },
  first_name: { label: 'First name', max: 100 },
  last_name: { label: 'Last name', max: 100 },
  phone: { label: 'Phone', max: 30, optional: true, re: /^\+?[0-9 ()-]{6,30}$/, msg: 'Enter a phone number using digits, spaces, + or -.' },
  street: { label: 'Street address', max: 200 },
  postal_code: { label: 'Postal code', max: 12, re: /^[A-Za-z0-9 -]{3,12}$/, msg: 'Enter a valid postal code, for example 123 45.' },
  city: { label: 'City', max: 100 },
  country: { label: 'Country', max: 100 },
};

// Returns { values, errors } where errors maps field -> message.
function validateFields(input, fields) {
  const values = {};
  const errors = {};
  for (const f of fields) {
    const rule = FIELD_RULES[f];
    const v = clean(input && input[f]);
    if (!v) {
      if (!rule.optional) errors[f] = `Enter your ${rule.label.toLowerCase()}.`;
      values[f] = rule.optional ? null : v;
      continue;
    }
    if (v.length > rule.max) errors[f] = `${rule.label} can be at most ${rule.max} characters.`;
    else if (CONTROL_CHARS.test(v)) errors[f] = `${rule.label} contains characters that are not allowed.`;
    else if (rule.re && !rule.re.test(v)) errors[f] = rule.msg;
    values[f] = f === 'email' ? v.toLowerCase() : v;
  }
  return { values, errors };
}

// ---------- Brute-force throttling (persisted in the database) ----------
const THROTTLE_RULES = {
  account: { max: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 },   // per username/email
  ip: { max: 25, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 },       // per client IP
  register: { max: 10, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000 }, // account creations per IP
  password: { max: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000 },  // re-authentication per user
};

function createThrottle(db, now = () => Date.now()) {
  const get = db.prepare('SELECT failures, window_start, locked_until FROM auth_throttle WHERE key = ?');
  const upsert = db.prepare(`INSERT INTO auth_throttle (key, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, window_start = excluded.window_start, locked_until = excluded.locked_until`);
  const del = db.prepare('DELETE FROM auth_throttle WHERE key = ?');

  return {
    // Seconds until the key is unlocked, or 0 when allowed.
    retryAfter(kind, key) {
      const row = get.get(`${kind}:${key}`);
      if (!row || !row.locked_until) return 0;
      const ms = row.locked_until - now();
      return ms > 0 ? Math.ceil(ms / 1000) : 0;
    },
    fail(kind, key) {
      const rule = THROTTLE_RULES[kind];
      const k = `${kind}:${key}`;
      const t = now();
      const row = get.get(k);
      let failures = 1;
      let windowStart = t;
      if (row && t - row.window_start < rule.windowMs) {
        failures = row.failures + 1;
        windowStart = row.window_start;
      }
      const lockedUntil = failures >= rule.max ? t + rule.lockMs : null;
      upsert.run(k, lockedUntil ? 0 : failures, lockedUntil ? t : windowStart, lockedUntil);
    },
    reset(kind, key) { del.run(`${kind}:${key}`); },
  };
}

module.exports = {
  SCRYPT, PASSWORD_MIN, PASSWORD_MAX, THROTTLE_RULES,
  hashPassword, verifyPassword, needsRehash, burnPasswordCheck, validatePassword,
  newSessionToken, hashToken, validateFields, createThrottle,
};
