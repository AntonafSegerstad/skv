import test from 'node:test';
import assert from 'node:assert/strict';
import { getCatalog, normalizeCatalog } from '../src/catalog.mjs';

test('läser komponentgrupper från det publika katalogformatet', () => {
  const catalog = normalizeCatalog({ cpu: [{ id: 'cpu-1', model: 'Test CPU' }], gpu: [{ id: 'gpu-1', model: 'Test GPU' }], case: [{ id: 'case-1', model: 'Test Case' }] });
  assert.deepEqual(catalog.map((component) => component.category), ['processor', 'graphicsCard', 'case']);
});
test('rapporterar katalogfel när katalogkällan inte svarar', async () => {
  await assert.rejects(() => getCatalog(async () => ({ ok: false })), /Katalogen kunde inte laddas/);
});
