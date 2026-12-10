// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('../server/db');
const { createApp, SESSION_IDLE_MS } = require('../server/app');

const parts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'parts.txt'), 'utf8'));
const GOOD_BUILD = {
  cpu: 'cpu-r5-9600x', motherboard: 'mb-b650-tomahawk', ram: 'ram-ddr5-32gb-6000', gpu: 'gpu-rtx-5060-ti-16gb',
  storage: 'ssd-sn850x-2tb', psu: 'psu-750w-gold', case: 'case-h7-flow',
};
const NEW_USER = {
  username: 'testuser', email: 'test@example.com', password: 'tinsel candy cane 42',
  first_name: 'Test', last_name: 'Person', street: 'Testgatan 1', postal_code: '123 45', city: 'Uppsala', country: 'Sweden',
};

let clock = Date.now();
let server;
let db;
let port;

test.before(async () => {
  db = openDatabase(':memory:');
  const app = createApp({ db, parts, now: () => clock });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.after(() => server.close());

// Minimal client that behaves like a same-origin browser fetch unless told otherwise.
function request(method, urlPath, { body, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? (method === 'GET' ? undefined : '{}') : (typeof body === 'string' ? body : JSON.stringify(body));
    const h = { host: `localhost:${port}`, ...(method !== 'GET' ? { 'content-type': 'application/json', origin: `http://localhost:${port}` } : {}), ...headers };
    if (cookie) h.cookie = cookie;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: h }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* not json */ }
        const setCookie = res.headers['set-cookie'] ? res.headers['set-cookie'][0] : null;
        resolve({ status: res.statusCode, headers: res.headers, json, setCookie, cookie: setCookie ? setCookie.split(';')[0] : null });
      });
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

let session; // cookie of the registered user

test('registration rejects weak passwords and invalid fields', async () => {
  const r = await request('POST', '/api/register', { body: { ...NEW_USER, password: 'short', email: 'not-an-email' } });
  assert.equal(r.status, 400);
  assert.ok(r.json.fields.password);
  assert.ok(r.json.fields.email);
  const common = await request('POST', '/api/register', { body: { ...NEW_USER, password: 'password1234' } });
  assert.match(common.json.fields.password, /too common/);
  const containsName = await request('POST', '/api/register', { body: { ...NEW_USER, password: 'my testuser password' } });
  assert.match(containsName.json.fields.password, /username/);
});

test('registration creates the account, logs in and grants welcome points', async () => {
  const r = await request('POST', '/api/register', { body: NEW_USER });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.username, 'testuser');
  assert.equal(r.json.user.bonus_points, 100);
  assert.equal(r.json.user.password_hash, undefined, 'hash must never be sent to the client');
  assert.match(r.setCookie, /HttpOnly/);
  assert.match(r.setCookie, /SameSite=Strict/);
  session = r.cookie;

  const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('testuser');
  assert.match(row.password_hash, /^scrypt\$131072\$8\$1\$/);
  assert.ok(!row.password_hash.includes(NEW_USER.password));
  const s = db.prepare('SELECT token_hash FROM sessions').all();
  assert.ok(s.every((x) => !session.includes(x.token_hash)), 'only a hash of the session token is stored');
});

test('duplicate usernames and emails are rejected (case-insensitive)', async () => {
  const r = await request('POST', '/api/register', { body: { ...NEW_USER, username: 'TestUser', email: 'TEST@example.com' } });
  assert.equal(r.status, 400);
  assert.ok(r.json.fields.username);
  assert.ok(r.json.fields.email);
});

test('session cookie authenticates /api/me', async () => {
  const r = await request('GET', '/api/me', { cookie: session });
  assert.equal(r.json.user.email, 'test@example.com');
  const anon = await request('GET', '/api/me');
  assert.equal(anon.json.user, null);
});

test('wrong password and unknown user give the same generic error', async () => {
  const wrong = await request('POST', '/api/login', { body: { identifier: 'testuser', password: 'wrong password here' } });
  const unknown = await request('POST', '/api/login', { body: { identifier: 'nobody', password: 'wrong password here' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.json.error, unknown.json.error);
});

test('login by email works and issues a new session token', async () => {
  const r = await request('POST', '/api/login', { body: { identifier: 'TEST@example.com', password: NEW_USER.password }, cookie: session });
  assert.equal(r.status, 200);
  assert.notEqual(r.cookie, session);
  const old = await request('GET', '/api/me', { cookie: session });
  assert.equal(old.json.user, null, 'old session is invalidated on login (no session fixation)');
  session = r.cookie;
});

test('account is locked after 5 failed attempts, even for the right password', async () => {
  db.prepare('DELETE FROM auth_throttle').run();
  for (let i = 0; i < 5; i++) {
    await request('POST', '/api/login', { body: { identifier: 'testuser', password: `bad guess number ${i}` } });
  }
  const locked = await request('POST', '/api/login', { body: { identifier: 'testuser', password: NEW_USER.password } });
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers['retry-after']) > 0);
  clock += 16 * 60 * 1000; // lock expires after 15 minutes
  const ok = await request('POST', '/api/login', { body: { identifier: 'testuser', password: NEW_USER.password } });
  assert.equal(ok.status, 200);
  session = ok.cookie;
});

test('CSRF: cross-site origins and non-JSON bodies are blocked', async () => {
  const evil = await request('POST', '/api/logout', { cookie: session, headers: { origin: 'http://evil.example' } });
  assert.equal(evil.status, 403);
  const site = await request('POST', '/api/logout', { cookie: session, headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(site.status, 403);
  const form = await request('POST', '/api/login', { body: 'identifier=a&password=b', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 415);
  const still = await request('GET', '/api/me', { cookie: session });
  assert.ok(still.json.user, 'session survived the blocked requests');
});

test('unknown Host headers are refused (DNS rebinding)', async () => {
  const r = await request('GET', '/api/me', { headers: { host: 'attacker.example' } });
  assert.equal(r.status, 421);
});

test('security headers are sent', async () => {
  const r = await request('GET', '/');
  assert.match(r.headers['content-security-policy'], /default-src 'self'/);
  assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['x-frame-options'], 'DENY');
  const api = await request('GET', '/api/me');
  assert.equal(api.headers['cache-control'], 'no-store');
});

test('static files cannot escape the public folder', async () => {
  const r = await request('GET', '/..%2fserver.js');
  assert.ok([403, 404].includes(r.status));
  const db2 = await request('GET', '/../data/tomteshoppen.db');
  assert.ok([403, 404].includes(db2.status));
});

test('orders require login and are priced and validated on the server', async () => {
  const anon = await request('POST', '/api/orders', { body: { delivery: { method: 'pickup' }, computers: [{ parts: GOOD_BUILD }] } });
  assert.equal(anon.status, 401);

  const bad = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: { ...GOOD_BUILD, motherboard: 'mb-z890-tomahawk' } }] } });
  assert.equal(bad.status, 400, 'incompatible builds are rejected');
  const fake = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: { ...GOOD_BUILD, cpu: 'cpu-free-lunch' } }] } });
  assert.equal(fake.status, 400);

  const r = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: GOOD_BUILD, total_ore: 1 }] } });
  assert.equal(r.status, 201);
  const ex = Object.entries(GOOD_BUILD).reduce((s, [cat, id]) => s + parts[cat].find((p) => p.id === id).purchase_price_ore, 0);
  assert.equal(r.json.total_ex_vat_ore, ex, 'client-supplied prices are ignored');
  assert.equal(r.json.total_inc_vat_ore, Math.round(ex * 1.25));
  assert.equal(r.json.points_earned, Math.floor(Math.round(ex * 1.25) / 1000));
  assert.equal(r.json.bonus_points, 100 + r.json.points_earned);

  const acct = await request('GET', '/api/account', { cookie: session });
  assert.equal(acct.json.orders.length, 1);
  assert.equal(acct.json.orders[0].items.length, 7);
  assert.equal(acct.json.orders[0].shipping.city, 'Uppsala');
});

test('orders can contain several memory kits and drives, within the slot limits', async () => {
  const multi = { ...GOOD_BUILD, ram: [GOOD_BUILD.ram, GOOD_BUILD.ram], storage: [GOOD_BUILD.storage, GOOD_BUILD.storage] };
  const r = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: multi }] } });
  assert.equal(r.status, 201);
  const price = (cat, id) => parts[cat].find((p) => p.id === id).purchase_price_ore;
  const ex = Object.entries(GOOD_BUILD).reduce((s, [cat, id]) => s + price(cat, id), 0) + price('ram', GOOD_BUILD.ram) + price('storage', GOOD_BUILD.storage);
  assert.equal(r.json.total_ex_vat_ore, ex);
  const acct = await request('GET', '/api/account', { cookie: session });
  assert.equal(acct.json.orders[0].items.length, 9);

  const tooMany = { ...GOOD_BUILD, ram: [GOOD_BUILD.ram, GOOD_BUILD.ram, GOOD_BUILD.ram] };
  const bad = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: tooMany }] } });
  assert.equal(bad.status, 400, 'more memory than the board has slots is rejected by the server');
  const flood = await request('POST', '/api/orders', { cookie: session, body: { delivery: { method: 'pickup' }, computers: [{ parts: { ...GOOD_BUILD, storage: Array(50).fill(GOOD_BUILD.storage) } }] } });
  assert.equal(flood.status, 400);
});

test('changing the email requires the current password', async () => {
  const profile = { first_name: 'Test', last_name: 'Person', email: 'new@example.com', street: 'Testgatan 1', postal_code: '123 45', city: 'Uppsala', country: 'Sweden' };
  const noPw = await request('PUT', '/api/account/profile', { cookie: session, body: profile });
  assert.equal(noPw.status, 400);
  assert.ok(noPw.json.fields.current_password);
  const ok = await request('PUT', '/api/account/profile', { cookie: session, body: { ...profile, current_password: NEW_USER.password } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.email, 'new@example.com');
});

test('password change signs out other sessions', async () => {
  const other = (await request('POST', '/api/login', { body: { identifier: 'testuser', password: NEW_USER.password } })).cookie;
  const r = await request('POST', '/api/account/password', { cookie: session, body: { current_password: NEW_USER.password, new_password: 'frosty window panes 7' } });
  assert.equal(r.status, 200);
  session = r.cookie;
  assert.equal((await request('GET', '/api/me', { cookie: other })).json.user, null);
  assert.ok((await request('GET', '/api/me', { cookie: session })).json.user);
  const oldPw = await request('POST', '/api/login', { body: { identifier: 'testuser', password: NEW_USER.password } });
  assert.equal(oldPw.status, 401);
});

test('sessions expire after 30 minutes of inactivity', async () => {
  clock += SESSION_IDLE_MS + 1000;
  assert.equal((await request('GET', '/api/me', { cookie: session })).json.user, null);
  const r = await request('POST', '/api/login', { body: { identifier: 'testuser', password: 'frosty window panes 7' } });
  session = r.cookie;
});

test('logout invalidates the session on the server', async () => {
  const r = await request('POST', '/api/logout', { cookie: session });
  assert.match(r.setCookie, /Max-Age=0/);
  assert.equal((await request('GET', '/api/me', { cookie: session })).json.user, null, 'stolen cookie no longer works');
});

test('deleting the account requires the password and removes all data', async () => {
  session = (await request('POST', '/api/login', { body: { identifier: 'testuser', password: 'frosty window panes 7' } })).cookie;
  const wrong = await request('POST', '/api/account/delete', { cookie: session, body: { current_password: 'nope nope nope' } });
  assert.equal(wrong.status, 400);
  const ok = await request('POST', '/api/account/delete', { cookie: session, body: { current_password: 'frosty window panes 7' } });
  assert.equal(ok.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});
