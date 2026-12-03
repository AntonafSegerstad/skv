import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

const catalog = {
  cpu: [], gpu: [], motherboard: [], ram: [], storage: [], psu: [], case: []
};

async function startTestServer(data) {
  const directory = await mkdtemp(join(tmpdir(), 'kretsverket-'));
  const catalogPath = join(directory, 'catalog.json');
  await writeFile(catalogPath, JSON.stringify(data));
  const server = createApp({ catalogPath, publicPath: join(process.cwd(), 'public') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}`, catalogPath };
}

test('GET /api/catalog returnerar API-katalogen', async (t) => {
  const { server, url } = await startTestServer({ ...catalog, cpu: [{ id: 'new-cpu' }] });
  t.after(() => server.close());
  const response = await fetch(`${url}/api/catalog`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).cpu[0].id, 'new-cpu');
});

test('GET /api/catalog läser en uppdaterad katalog utan omstart', async (t) => {
  const { server, url, catalogPath } = await startTestServer(catalog);
  t.after(() => server.close());
  await writeFile(catalogPath, JSON.stringify({ ...catalog, gpu: [{ id: 'new-gpu' }] }));
  const response = await fetch(`${url}/api/catalog`);
  assert.equal((await response.json()).gpu[0].id, 'new-gpu');
});

test('GET /api/catalog returnerar fel för ogiltig katalog', async (t) => {
  const { server, url } = await startTestServer({ cpu: [] });
  t.after(() => server.close());
  const response = await fetch(`${url}/api/catalog`);
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, 'Katalogdata är ogiltig.');
});
