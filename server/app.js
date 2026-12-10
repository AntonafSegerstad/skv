'use strict';
// HTTP application: static files + JSON API for accounts, sessions and orders.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { transaction } = require('./db');
const sec = require('./security');
const Compat = require('../public/compat.js');
const Delivery = require('./delivery');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY_BYTES = 16 * 1024;
const SESSION_IDLE_MS = 30 * 60 * 1000;          // log out after 30 minutes of inactivity
const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000; // and always after 12 hours
const VAT = 0.25;
const WELCOME_POINTS = 100;
const ORE_PER_POINT = 1000;                      // 1 bonus point per 10 kr spent (incl. VAT)
const MAX_COMPUTERS_PER_ORDER = 10;
const ASSEMBLY_FEE_ORE = 79900;                  // 799 kr excl. VAT per computer
const DELIVERY_FEE_ORE = 0;                      // Santa delivers for free
const ORDER_PREFIX = 'KV';
const ORDER_NUMBER_RE = /^KV-\d{4}-\d{4,6}$/;
const MAX_STREAMS_PER_USER = 3;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function createApp({
  db, parts, allowedHosts = ['localhost', '127.0.0.1', '[::1]'], secureCookies = false,
  now = () => Date.now(), trackingNow = now, demo = null,
}) {
  const throttle = sec.createThrottle(db, now);
  const cookieName = secureCookies ? '__Host-kvsid' : 'kvsid';
  const delivery = Delivery.createDelivery(db, { now, trackingNow, demo });
  const openStreams = new Map(); // userId -> number of live tracking streams

  const partIndex = {};
  for (const c of Compat.CATEGORIES) {
    partIndex[c.key] = new Map((parts[c.key] || []).map((p) => [p.id, p]));
  }

  // ---------- prepared statements ----------
  const q = {
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    userByLogin: db.prepare('SELECT * FROM users WHERE username = ? OR email = ?'),
    usernameTaken: db.prepare('SELECT 1 FROM users WHERE username = ?'),
    emailTaken: db.prepare('SELECT 1 FROM users WHERE email = ? AND id IS NOT ?'),
    insertUser: db.prepare(`INSERT INTO users (username, email, password_hash, first_name, last_name, phone, street, postal_code, city, country, marketing_opt_in)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    updateProfile: db.prepare(`UPDATE users SET email = ?, first_name = ?, last_name = ?, phone = ?, street = ?, postal_code = ?, city = ?, country = ?,
      marketing_opt_in = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`),
    updatePassword: db.prepare(`UPDATE users SET password_hash = ?, password_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`),
    touchLogin: db.prepare("UPDATE users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),

    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    session: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    touchSession: db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ? OR last_seen_at < ?'),

    bonusBalance: db.prepare('SELECT COALESCE(SUM(points), 0) AS balance FROM bonus_transactions WHERE user_id = ?'),
    bonusHistory: db.prepare('SELECT points, reason, created_at FROM bonus_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50'),
    insertBonus: db.prepare('INSERT INTO bonus_transactions (user_id, order_id, points, reason) VALUES (?, ?, ?, ?)'),

    insertOrder: db.prepare(`INSERT INTO orders (order_number, user_id, total_ex_vat_ore, vat_ore, total_inc_vat_ore, points_earned,
      ship_name, ship_street, ship_postal_code, ship_city, ship_country, assembly, assembly_fee_ore, delivery_method, delivery_fee_ore,
      delivery_year, delivery_zone, delivery_slot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    orderByNumber: db.prepare('SELECT * FROM orders WHERE order_number = ? AND user_id = ?'),
    insertReservation: db.prepare('INSERT INTO sleigh_reservations (year, slot, units, order_id) VALUES (?, ?, ?, ?)'),
    insertItem: db.prepare('INSERT INTO order_items (order_id, computer_no, category, part_id, part_name, price_ore) VALUES (?, ?, ?, ?, ?, ?)'),
    orders: db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC'),
    orderItems: db.prepare('SELECT computer_no, category, part_id, part_name, price_ore FROM order_items WHERE order_id = ? ORDER BY computer_no, id'),

    audit: db.prepare('INSERT INTO auth_events (user_id, event, identifier, ip) VALUES (?, ?, ?, ?)'),
  };

  const purge = () => q.purgeSessions.run(now(), now() - SESSION_IDLE_MS);
  purge();
  const purgeTimer = setInterval(purge, 60 * 60 * 1000);
  purgeTimer.unref();

  // ---------- helpers ----------
  const clientIp = (req) => req.socket.remoteAddress || 'unknown';

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
    res.end(body);
  }

  function json(res, status, obj, headers = {}) {
    send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  }

  function parseCookies(req) {
    const out = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return out;
  }

  function sessionCookie(token) {
    const attrs = [`${cookieName}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];
    if (secureCookies) attrs.push('Secure');
    return attrs.join('; ');
  }

  const clearCookie = () => `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookies ? '; Secure' : ''}`;

  function readJson(req) {
    return new Promise((resolve, reject) => {
      const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (type !== 'application/json') {
        reject(new HttpError(415, 'Requests must be sent as JSON.'));
        return;
      }
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) {
          reject(new HttpError(413, 'The request is too large.'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) { resolve({}); return; }
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
          resolve(body);
        } catch {
          reject(new HttpError(400, 'The request body is not valid JSON.'));
        }
      });
      req.on('error', reject);
    });
  }

  // Host allow-list protects against DNS-rebinding attacks on a locally hosted server.
  function hostAllowed(req) {
    const host = String(req.headers.host || '').toLowerCase();
    const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
    return allowedHosts.includes(name);
  }

  // CSRF defence for state-changing requests: SameSite=Strict cookie + JSON-only bodies + Origin / Fetch-Metadata checks.
  function assertSameOrigin(req) {
    const origin = req.headers.origin;
    if (origin) {
      const expected = `${secureCookies ? 'https' : 'http'}://${req.headers.host}`;
      if (origin !== expected) throw new HttpError(403, 'Cross-site request blocked.');
    }
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request blocked.');
  }

  function createSession(res, req, userId) {
    const token = sec.newSessionToken();
    const t = now();
    q.insertSession.run(sec.hashToken(token), userId, t, t, t + SESSION_ABSOLUTE_MS, clientIp(req),
      String(req.headers['user-agent'] || '').slice(0, 300));
    res.setHeader('Set-Cookie', sessionCookie(token));
  }

  // Returns { user, tokenHash } for a valid session, or null.
  function currentSession(req) {
    const token = parseCookies(req)[cookieName];
    if (!token || token.length > 100) return null;
    const tokenHash = sec.hashToken(token);
    const s = q.session.get(tokenHash);
    if (!s) return null;
    const t = now();
    if (s.expires_at <= t || s.last_seen_at + SESSION_IDLE_MS <= t) {
      q.deleteSession.run(tokenHash);
      return null;
    }
    if (t - s.last_seen_at > 60 * 1000) q.touchSession.run(t, tokenHash);
    const user = q.userById.get(s.user_id);
    return user ? { user, tokenHash } : null;
  }

  function requireUser(req) {
    const s = currentSession(req);
    if (!s) throw new HttpError(401, 'Please log in to continue.');
    return s;
  }

  function publicUser(u) {
    return {
      username: u.username,
      email: u.email,
      first_name: u.first_name,
      last_name: u.last_name,
      phone: u.phone,
      street: u.street,
      postal_code: u.postal_code,
      city: u.city,
      country: u.country,
      marketing_opt_in: Boolean(u.marketing_opt_in),
      created_at: u.created_at,
      last_login_at: u.last_login_at,
      bonus_points: q.bonusBalance.get(u.id).balance,
    };
  }

  function tooMany(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return new HttpError(429, `Too many attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`,
      { headers: { 'Retry-After': String(seconds) } });
  }

  const PROFILE_FIELDS = ['first_name', 'last_name', 'email', 'phone', 'street', 'postal_code', 'city', 'country'];

  // ---------- API handlers ----------
  const routes = {
    'GET /api/me': (req, res) => {
      const s = currentSession(req);
      json(res, 200, { user: s ? publicUser(s.user) : null });
    },

    'POST /api/register': async (req, res) => {
      const body = await readJson(req);
      const ip = clientIp(req);
      const wait = throttle.retryAfter('register', ip);
      if (wait) throw tooMany(wait);

      const { values, errors } = sec.validateFields(body, ['username', ...PROFILE_FIELDS]);
      const pwError = sec.validatePassword(body.password, { username: values.username, email: values.email });
      if (pwError) errors.password = pwError;
      if (!errors.username && q.usernameTaken.get(values.username)) errors.username = 'This username is already taken.';
      if (!errors.email && q.emailTaken.get(values.email, null)) {
        errors.email = 'An account with this email address already exists. Log in instead, or use another address.';
      }
      if (Object.keys(errors).length) throw new HttpError(400, 'Please correct the highlighted fields.', { fields: errors });

      throttle.fail('register', ip); // counts account creations per IP
      const hash = await sec.hashPassword(body.password);
      const userId = transaction(db, () => {
        const { lastInsertRowid } = q.insertUser.run(values.username, values.email, hash, values.first_name, values.last_name,
          values.phone, values.street, values.postal_code, values.city, values.country, body.marketing_opt_in === true ? 1 : 0);
        q.insertBonus.run(lastInsertRowid, null, WELCOME_POINTS, 'Welcome bonus');
        return Number(lastInsertRowid);
      });
      q.audit.run(userId, 'register', values.username, ip);
      q.touchLogin.run(userId);
      createSession(res, req, userId);
      json(res, 201, { user: publicUser(q.userById.get(userId)) });
    },

    'POST /api/login': async (req, res) => {
      const body = await readJson(req);
      const ip = clientIp(req);
      const identifier = typeof body.identifier === 'string' ? body.identifier.normalize('NFC').trim().toLowerCase().slice(0, 254) : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!identifier || !password) {
        throw new HttpError(400, 'Enter your username or email and your password.', {
          fields: { ...(identifier ? {} : { identifier: 'Enter your username or email.' }), ...(password ? {} : { password: 'Enter your password.' }) },
        });
      }
      if (password.length > 1024) throw new HttpError(401, 'Incorrect username, email or password.');

      const wait = Math.max(throttle.retryAfter('ip', ip), throttle.retryAfter('account', identifier));
      if (wait) {
        q.audit.run(null, 'login_throttled', identifier, ip);
        throw tooMany(wait);
      }

      const user = q.userByLogin.get(identifier, identifier);
      const ok = user ? await sec.verifyPassword(password, user.password_hash) : await sec.burnPasswordCheck(password);
      if (!ok) {
        throttle.fail('ip', ip);
        throttle.fail('account', identifier);
        q.audit.run(user ? user.id : null, 'login_failed', identifier, ip);
        // Same message whether the account exists or not (no user enumeration).
        throw new HttpError(401, 'Incorrect username, email or password.');
      }

      throttle.reset('account', identifier);
      if (sec.needsRehash(user.password_hash)) q.updatePassword.run(await sec.hashPassword(password), user.id);
      q.touchLogin.run(user.id);
      q.audit.run(user.id, 'login', identifier, ip);
      // A brand-new session token on every login prevents session fixation.
      const old = parseCookies(req)[cookieName];
      if (old) q.deleteSession.run(sec.hashToken(old));
      createSession(res, req, user.id);
      json(res, 200, { user: publicUser(q.userById.get(user.id)) });
    },

    'POST /api/logout': async (req, res) => {
      await readJson(req);
      const s = currentSession(req);
      if (s) {
        q.deleteSession.run(s.tokenHash);
        q.audit.run(s.user.id, 'logout', null, clientIp(req));
      }
      json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },

    'GET /api/account': (req, res) => {
      const { user } = requireUser(req);
      const orders = q.orders.all(user.id).map((o) => ({
        order_number: o.order_number,
        status: o.status,
        created_at: o.created_at,
        total_ex_vat_ore: o.total_ex_vat_ore,
        vat_ore: o.vat_ore,
        total_inc_vat_ore: o.total_inc_vat_ore,
        points_earned: o.points_earned,
        shipping: { name: o.ship_name, street: o.ship_street, postal_code: o.ship_postal_code, city: o.ship_city, country: o.ship_country },
        assembly: Boolean(o.assembly),
        assembly_fee_ore: o.assembly_fee_ore,
        delivery: deliverySummary(o),
        items: q.orderItems.all(o.id),
      }));
      json(res, 200, { user: publicUser(user), orders, bonus_history: q.bonusHistory.all(user.id) });
    },

    'PUT /api/account/profile': async (req, res) => {
      const body = await readJson(req);
      const { user } = requireUser(req);
      const { values, errors } = sec.validateFields(body, PROFILE_FIELDS);
      const emailChanged = !errors.email && values.email !== user.email;
      if (emailChanged && q.emailTaken.get(values.email, user.id)) errors.email = 'Another account already uses this email address.';
      if (Object.keys(errors).length) throw new HttpError(400, 'Please correct the highlighted fields.', { fields: errors });

      // Changing the email (the login identifier and recovery channel) requires the current password.
      if (emailChanged) {
        await verifyCurrentPassword(req, user, body.current_password);
        q.audit.run(user.id, 'email_changed', null, clientIp(req));
      }
      q.updateProfile.run(values.email, values.first_name, values.last_name, values.phone, values.street,
        values.postal_code, values.city, values.country, body.marketing_opt_in === true ? 1 : 0, user.id);
      json(res, 200, { user: publicUser(q.userById.get(user.id)) });
    },

    'POST /api/account/password': async (req, res) => {
      const body = await readJson(req);
      const { user } = requireUser(req);
      await verifyCurrentPassword(req, user, body.current_password);
      const pwError = sec.validatePassword(body.new_password, { username: user.username, email: user.email });
      if (pwError) throw new HttpError(400, 'Please correct the highlighted fields.', { fields: { new_password: pwError } });
      if (await sec.verifyPassword(body.new_password, user.password_hash)) {
        throw new HttpError(400, 'Please correct the highlighted fields.', { fields: { new_password: 'Choose a password you are not already using.' } });
      }
      q.updatePassword.run(await sec.hashPassword(body.new_password), user.id);
      // Sign out every other device and issue a fresh session for this one.
      q.deleteUserSessions.run(user.id);
      q.audit.run(user.id, 'password_changed', null, clientIp(req));
      createSession(res, req, user.id);
      json(res, 200, { ok: true });
    },

    'POST /api/account/logout-all': async (req, res) => {
      await readJson(req);
      const { user } = requireUser(req);
      q.deleteUserSessions.run(user.id);
      q.audit.run(user.id, 'logout_all', null, clientIp(req));
      json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },

    'POST /api/account/delete': async (req, res) => {
      const body = await readJson(req);
      const { user } = requireUser(req);
      await verifyCurrentPassword(req, user, body.current_password);
      q.audit.run(null, 'account_deleted', user.username, clientIp(req));
      q.deleteUser.run(user.id); // cascades to sessions, orders, order items and bonus points
      json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },

    'POST /api/orders': async (req, res) => {
      const body = await readJson(req);
      const { user } = requireUser(req);
      const computers = Array.isArray(body.computers) ? body.computers : null;
      if (!computers || computers.length === 0) throw new HttpError(400, 'The basket is empty.');
      if (computers.length > MAX_COMPUTERS_PER_ORDER) throw new HttpError(400, `At most ${MAX_COMPUTERS_PER_ORDER} computers per order.`);

      // Never trust prices or compatibility from the browser: rebuild every computer from the server's part list.
      const builds = computers.map((c, i) => {
        const ids = c && typeof c.parts === 'object' && c.parts ? c.parts : {};
        const build = {};
        const lookup = (cat, id) => {
          const part = typeof id === 'string' && partIndex[cat] && partIndex[cat].get(id);
          if (!part) throw new HttpError(400, `Computer ${i + 1} contains an unknown part.`);
          return part;
        };
        for (const [cat, value] of Object.entries(ids)) {
          if (!partIndex[cat]) throw new HttpError(400, `Computer ${i + 1} contains an unknown part.`);
          if (Compat.MULTI.has(cat)) {
            const list = Array.isArray(value) ? value : [value];
            if (list.length > Compat.MAX_PER_CATEGORY) throw new HttpError(400, `Computer ${i + 1} has too many parts.`);
            build[cat] = list.map((id) => lookup(cat, id));
          } else {
            build[cat] = lookup(cat, value);
          }
        }
        const result = Compat.checkBuild(build);
        if (!result.complete) {
          throw new HttpError(400, `Computer ${i + 1} is not complete or has incompatible parts. Please rebuild it and try again.`);
        }
        return build;
      });

      const assembly = body.assembly === true;
      const method = body.delivery && body.delivery.method;
      if (method !== 'home' && method !== 'pickup') throw new HttpError(400, 'Choose home delivery or collection in store.');
      const slotId = method === 'home' ? String(body.delivery.slot || '') : null;

      const partsEx = builds.reduce((sum, b) => sum + Compat.allParts(b).reduce((s, p) => s + (p.purchase_price_ore || 0), 0), 0);
      const assemblyFee = assembly ? ASSEMBLY_FEE_ORE * builds.length : 0;
      const deliveryFee = method === 'home' ? DELIVERY_FEE_ORE : 0;
      const exVat = partsEx + assemblyFee + deliveryFee;
      const incVat = Math.round(exVat * (1 + VAT));
      const points = Math.floor(incVat / ORE_PER_POINT);
      const orderNumber = `${ORDER_PREFIX}-${new Date(now()).getFullYear()}-${crypto.randomInt(100000, 999999)}`;

      let booking = null;
      transaction(db, () => {
        // Checked inside the write transaction so two customers cannot both take the last space in the sleigh.
        if (method === 'home') {
          try {
            booking = delivery.validateBooking(user, slotId, builds.length, assembly);
          } catch (err) {
            throw new HttpError(409, err.message);
          }
        }
        const { lastInsertRowid: orderId } = q.insertOrder.run(orderNumber, user.id, exVat, incVat - exVat, incVat, points,
          `${user.first_name} ${user.last_name}`, user.street, user.postal_code, user.city, user.country,
          assembly ? 1 : 0, assemblyFee, method, deliveryFee, booking ? booking.year : null, booking ? booking.zone.id : null, booking ? booking.slot : null);
        if (booking) q.insertReservation.run(booking.year, booking.key, booking.units, orderId);
        builds.forEach((b, i) => {
          for (const c of Compat.CATEGORIES) {
            const value = b[c.key];
            for (const p of Array.isArray(value) ? value : value ? [value] : []) {
              q.insertItem.run(orderId, i + 1, c.label, p.id, `${p.vendor} ${p.model}`, p.purchase_price_ore || 0);
            }
          }
        });
        if (points > 0) q.insertBonus.run(user.id, orderId, points, `Order ${orderNumber}`);
      });
      json(res, 201, {
        order_number: orderNumber, total_ex_vat_ore: exVat, vat_ore: incVat - exVat, total_inc_vat_ore: incVat,
        assembly_fee_ore: assemblyFee, delivery_fee_ore: deliveryFee,
        delivery: deliverySummary(q.orderByNumber.get(orderNumber, user.id)),
        points_earned: points, bonus_points: q.bonusBalance.get(user.id).balance,
      });
    },

    // Delivery slots on Christmas Eve for the logged-in customer's address.
    'GET /api/delivery/slots': (req, res, url) => {
      const { user } = requireUser(req);
      const computers = Math.min(MAX_COMPUTERS_PER_ORDER, Math.max(1, Number.parseInt(url.searchParams.get('computers'), 10) || 1));
      const assembly = url.searchParams.get('assembly') === '1';
      json(res, 200, { ...delivery.slotsFor(user, computers, assembly), assembly_fee_ore: ASSEMBLY_FEE_ORE, delivery_fee_ore: DELIVERY_FEE_ORE });
    },

    'GET /api/shop/fees': (req, res) => {
      json(res, 200, { assembly_fee_ore: ASSEMBLY_FEE_ORE, delivery_fee_ore: DELIVERY_FEE_ORE, demo });
    },
  };

  function deliverySummary(o) {
    if (!o) return null;
    if (o.delivery_method !== 'home') return { method: 'pickup' };
    const zone = Delivery.ZONES.find((z) => z.id === o.delivery_zone);
    const end = `${String(Number(o.delivery_slot.slice(0, 2)) + 1).padStart(2, '0')}:00`;
    return { method: 'home', date: `${o.delivery_year}-12-24`, slot: o.delivery_slot, slot_label: `${o.delivery_slot}–${end}`,
      zone: zone ? zone.name : o.delivery_zone, fee_ore: o.delivery_fee_ore };
  }

  // ---------- real-time delivery tracking ----------
  function ownOrder(req, number) {
    const { user } = requireUser(req);
    const order = ORDER_NUMBER_RE.test(number) ? q.orderByNumber.get(number, user.id) : null;
    // 404 (not 403) so order numbers belonging to other customers are not revealed.
    if (!order) throw new HttpError(404, 'We could not find that order on your account.');
    return { user, order };
  }

  function trackingJson(req, res, number) {
    const { order } = ownOrder(req, number);
    json(res, 200, delivery.tracking(order));
  }

  // Server-Sent Events: pushes a fresh status every few seconds until the order is delivered.
  function trackingStream(req, res, number) {
    const { user, order } = ownOrder(req, number);
    const open = openStreams.get(user.id) || 0;
    if (open >= MAX_STREAMS_PER_USER) throw new HttpError(429, 'Too many tracking windows are open. Close one and try again.');
    openStreams.set(user.id, open + 1);
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    const push = () => {
      const status = delivery.tracking(order);
      res.write(`event: status\ndata: ${JSON.stringify(status)}\n\n`);
      if (status.done && !demo) stop();
    };
    let stopped = false;
    const timer = setInterval(push, demo ? 2000 : 15000);
    const lifetime = setTimeout(() => stop(), SESSION_IDLE_MS); // the client reconnects (and is re-authenticated)
    function stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      clearTimeout(lifetime);
      openStreams.set(user.id, Math.max(0, (openStreams.get(user.id) || 1) - 1));
      res.end();
    }
    req.on('close', stop);
    res.write('retry: 5000\n\n');
    push();
  }

  async function verifyCurrentPassword(req, user, password) {
    const wait = throttle.retryAfter('password', user.id);
    if (wait) throw tooMany(wait);
    const ok = typeof password === 'string' && password.length <= 1024 && await sec.verifyPassword(password, user.password_hash);
    if (!ok) {
      throttle.fail('password', user.id);
      q.audit.run(user.id, 'reauth_failed', null, clientIp(req));
      throw new HttpError(400, 'Please correct the highlighted fields.', { fields: { current_password: 'Your current password is incorrect.' } });
    }
    throttle.reset('password', user.id);
  }

  // ---------- static files ----------
  function serveStatic(req, res, urlPath) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, 'Method not allowed', { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      return;
    }
    if (urlPath === '/') urlPath = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) {
      send(res, 403, 'Forbidden', { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
      }
      send(res, 200, req.method === 'HEAD' ? undefined : data, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
    });
  }

  // ---------- request handler ----------
  async function handle(req, res) {
    try {
      if (!hostAllowed(req)) {
        send(res, 421, 'Unknown host', { 'Content-Type': 'text/plain; charset=utf-8' });
        return;
      }
      let urlPath;
      try {
        urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      } catch {
        throw new HttpError(400, 'Bad request');
      }

      if (!urlPath.startsWith('/api/')) {
        serveStatic(req, res, urlPath);
        return;
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) assertSameOrigin(req);
      const track = req.method === 'GET' && /^\/api\/orders\/([^/]+)\/tracking(\/stream)?$/.exec(urlPath);
      if (track) {
        if (track[2]) trackingStream(req, res, track[1]);
        else trackingJson(req, res, track[1]);
        return;
      }
      const handler = routes[`${req.method} ${urlPath}`];
      if (!handler) throw new HttpError(404, 'Not found.');
      await handler(req, res, new URL(req.url, 'http://localhost'));
    } catch (err) {
      if (err instanceof HttpError) {
        json(res, err.status, { error: err.message, ...(err.extra.fields ? { fields: err.extra.fields } : {}) }, err.extra.headers || {});
      } else {
        console.error(err); // details stay in the server log, never in the response
        if (!res.headersSent) json(res, 500, { error: 'Something went wrong. Please try again.' });
      }
    }
  }

  handle.close = () => clearInterval(purgeTimer);
  return handle;
}

module.exports = { createApp, SESSION_IDLE_MS, SESSION_ABSOLUTE_MS, WELCOME_POINTS, ORE_PER_POINT, ASSEMBLY_FEE_ORE, DELIVERY_FEE_ORE };
