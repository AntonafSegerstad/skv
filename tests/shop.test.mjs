import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server.mjs';

const delivery = { date: '2026-12-24', slots: [{ start: '09:00', end: '11:00', capacity: 1 }] };
const address = { name: 'Test Kund', street: 'Testgatan 1', postcode: '123 45', city: 'Teststad' };
const password = 'Testfras med flera ord';
const build = { cpu: 'cpu-intel-core-ultra-5-225f', gpu: 'gpu-nvidia-asus-dual-rtx5050-8g',
  motherboard: 'mb-asrock-b860-pro-rs', ram: 'ram-ddr5-32gb-6000', ramQuantity: 2,
  storage: ['ssd-sn850x-2tb', 'samsung-870-evo-2tb'], psu: 'psu-asrock-pg-1600g', case: 'case-h7-flow' };

async function startup(context, options = {}) {
  const server = createApp({ delivery, now: () => Date.parse('2026-12-10T12:00:00Z'), ...options }).listen(0, '127.0.0.1');
  const stop = () => server.listening ? new Promise(resolve => server.close(resolve)) : Promise.resolve();
  context.after(stop);
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const client = () => {
    let cookie;
    return async (path, method = 'GET', body, requestedOrigin = origin) => {
      const response = await fetch(origin + '/api/shop/' + path, {
        method,
        headers: { Origin: requestedOrigin, ...(cookie ? { Cookie: cookie } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie') };
    };
  };
  return { client, stop };
}

test('guest cart survives registration and login, edits by row and isolates customer data', async context => {
  const { client } = await startup(context);
  const own = client();
  const other = client();
  const id = randomUUID();
  assert.equal((await own('cart', 'PUT', { id, build }, 'https://invalid.example')).status, 403);
  assert.equal((await own('cart', 'PUT', { id, build })).status, 200);
  assert.equal((await own('register', 'POST', { email: 'kund@example.test', password })).status, 201);
  const edited = { ...build, ramQuantity: 1 };
  assert.equal((await own('cart', 'PUT', { id, build: edited })).status, 200);
  assert.equal((await own('address', 'PUT', address)).status, 200);
  assert.equal((await other('register', 'POST', { email: 'kund@example.test', password })).status, 409);
  assert.equal((await other('login', 'POST', { email: 'kund@example.test', password: 'Fel lösenord med plats' })).status, 401);
  assert.equal((await other('register', 'POST', { email: 'annan@example.test', password })).status, 201);
  assert.equal((await other('cart/' + id, 'DELETE')).status, 404);
  const otherId = randomUUID();
  assert.equal((await other('cart', 'PUT', { id: otherId, build })).status, 200);
  assert.deepEqual((await other('cart/' + otherId, 'DELETE')).data.cart, []);
  assert.equal((await other('state')).data.address, null);
  assert.equal((await own('logout', 'POST')).status, 200);
  assert.deepEqual((await own('state')).data.cart, []);
  assert.equal((await own('login', 'POST', { email: 'kund@example.test', password })).status, 200);
  const result = await own('state');
  assert.equal(result.data.cart.length, 1);
  assert.deepEqual(result.data.cart[0].build, edited);
  assert.deepEqual(result.data.address, address);
});

test('checkout rechecks capacity, rejects stale input and handles retries without duplicate bookings', async context => {
  const { client } = await startup(context);
  const customers = [client(), client()];
  const requests = [];
  for (const [index, call] of customers.entries()) {
    await call('register', 'POST', { email: 'bokning' + index + '@example.test', password });
    const saved = await call('cart', 'PUT', { id: randomUUID(), build });
    assert.equal(saved.status, 200);
    requests.push({ attempt: randomUUID(), address, slot: '09:00', revision: saved.data.revision });
  }
  assert.equal((await customers[0]('bookings', 'POST', { ...requests[0], address: {} })).status, 400);
  assert.equal((await customers[0]('bookings', 'POST', { ...requests[0], revision: 'old' })).status, 409);
  const booked = await Promise.all(customers.map((call, index) => call('bookings', 'POST', requests[index])));
  assert.deepEqual(booked.map(result => result.status).sort(), [201, 409]);
  const winner = booked.findIndex(result => result.status === 201);
  const retry = await customers[winner]('bookings', 'POST', requests[winner]);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.booking.number, booked[winner].data.booking.number);
  assert.equal((await customers[1 - winner]('state')).data.cart.length, 1);
});

test('a configured database preserves cart and address across app restarts', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'kretsverket-shop-'));
  try {
    const databasePath = join(directory, 'shop.sqlite');
    const publicOrigin = 'https://kretsverket.example';
    const first = await startup(context, { databasePath, publicOrigin });
    const email = 'sparad@example.test';
    const id = randomUUID();
    try {
      const call = first.client();
      const registered = await call('register', 'POST', { email, password }, publicOrigin);
      assert.equal(registered.status, 201);
      assert.match(registered.cookie, /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
      assert.equal((await call('cart', 'PUT', { id, build }, publicOrigin)).status, 200);
      assert.equal((await call('address', 'PUT', address, publicOrigin)).status, 200);
    } finally {
      await first.stop();
    }
    const restarted = await startup(context, { databasePath, publicOrigin });
    try {
      const loggedIn = await restarted.client()('login', 'POST', { email, password }, publicOrigin);
      assert.equal(loggedIn.status, 200);
      assert.equal(loggedIn.data.cart[0].id, id);
      assert.deepEqual(loggedIn.data.address, address);
    } finally {
      await restarted.stop();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
