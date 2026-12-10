import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server.mjs';

async function start(context, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  context.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('FR-01/07: all seed products and sourced storage data arrive through the API', async context => {
  const origin = await start(context);
  const response = await fetch(origin + '/api/catalog');
  const seed = JSON.parse(await readFile(new URL('../data/catalog.json', import.meta.url), 'utf8'));
  const catalog = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(Object.hasOwn(catalog, '_meta'), false);
  for (const [category, products] of Object.entries(seed).filter(([, value]) => Array.isArray(value))) {
    assert.deepEqual(catalog[category].map(part => part.id), products.map(part => part.id));
    assert.ok(catalog[category].every(part => !Object.hasOwn(part, 'purchase_price_ore')));
  }
  assert.ok(catalog.motherboard.find(part => part.model === 'B860 Pro RS').storage_connections.length);
  assert.equal((await fetch(origin + '/')).status, 200);
});

test('Christmas welcome audio supports browser byte-range requests', async context => {
  const origin = await start(context);
  const response = await fetch(origin + '/jingle-bells.wav', { headers: { Range: 'bytes=0-3' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  assert.match(response.headers.get('content-range'), /^bytes 0-3\/\d+$/);
  assert.equal(await response.text(), 'RIFF');
});

test('FR-08/NFR-04: changed, added, empty, missing and malformed data pass through the correct path', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'kretsverket-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const catalogPath = join(directory, 'catalog.json');
  const origin = await start(context, { catalogPath });
  const load = () => fetch(origin + '/api/catalog');
  const catalog = { cpu: [], gpu: [], motherboard: [], ram: [], storage: [], psu: [], case: [] };
  assert.equal((await load()).status, 503);
  await writeFile(catalogPath, JSON.stringify(catalog));
  assert.deepEqual(await (await load()).json(), catalog);
  catalog.cpu.push({ id: 'new-id', vendor: 'Test vendor', model: 'Test model', tdp_w: 100 });
  await writeFile(catalogPath, JSON.stringify(catalog));
  assert.equal((await (await load()).json()).cpu[0].tdp_w, 100);
  catalog.cpu[0].tdp_w = 120;
  await writeFile(catalogPath, JSON.stringify(catalog));
  assert.equal((await (await load()).json()).cpu[0].tdp_w, 120);
  catalog.ram.push(catalog.cpu[0]);
  await writeFile(catalogPath, JSON.stringify(catalog));
  assert.equal((await load()).status, 503);
  await writeFile(catalogPath, '{invalid');
  assert.equal((await load()).status, 503);
});
