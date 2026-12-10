import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createApp } from '../../server/app.js';

const seedFile = new URL('../../data/Katalog.txt', import.meta.url);
const seedHash = () => createHash('sha256').update(readFileSync(seedFile)).digest('hex');
const hashBefore = seedHash();

let server, base, store;
before(async () => {
  store = join(mkdtempSync(join(tmpdir(), 'krets-')), 'catalog-store.json');
  server = createApp({ catalogFile: store, seedFile, supplementFile: new URL('../../data/catalog-supplement.json', import.meta.url), presetsFile: new URL('../../data/presets.json', import.meta.url), corsOrigin: 'https://exempel.se', apiBaseUrl: 'https://api.exempel.se' });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// Skriv om datakällan och säkerställ att mtime ändras även på grova filsystem.
function writeRaw(text) {
  const old = statSync(store).mtimeMs;
  writeFileSync(store, text);
  if (statSync(store).mtimeMs === old) { const t = new Date(old + 2000); utimesSync(store, t, t); }
}
const writeStore = (obj) => writeRaw(JSON.stringify(obj));
const readStore = () => JSON.parse(readFileSync(store, 'utf8'));
const getCatalog = () => fetch(`${base}/api/catalog`);

test('KR-001: GET /api/catalog ger 200, sju kategorier och alla 126 produkter från seed', async () => {
  const res = await getCatalog();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const body = await res.json();
  const seed = JSON.parse(readFileSync(seedFile, 'utf8'));
  for (const k of ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case']) {
    // seedens alla fält finns oförändrade; kompletteringen (D-14) får bara lägga till fält
    assert.equal(body.categories[k].length, seed[k].length);
    body.categories[k].forEach((p, i) => { for (const [f, v] of Object.entries(seed[k][i])) assert.deepEqual(p[f], v, `${k}/${p.id}.${f}`); });
  }
  assert.ok(existsSync(store), 'datakällan skapas från seed');
  assert.ok(body.meta.attribution_required, 'licensattribution finns i metadata');
});

test('FR-08: ny produkt i datakällan syns vid nästa hämtning utan omstart', async () => {
  const data = readStore();
  data.case.push({ id: 'case-ny-test-2027', vendor: 'Testbolaget', model: 'Nytt chassi', form_factor: 'ITX', supports_form_factors: ['ITX'], max_gpu_length_mm: 250, max_cpu_cooler_mm: 60, purchase_price_ore: 50000 });
  writeStore(data);
  await new Promise((r) => setTimeout(r, 50));
  const body = await (await getCatalog()).json();
  assert.ok(body.categories.case.some((p) => p.id === 'case-ny-test-2027'));
});

test('FR-08: uppdaterad specifikation syns och används vid validering', async () => {
  const data = readStore();
  const gpu = data.gpu[0];
  const cs = data.case.find((c) => c.id === 'case-ny-test-2027');
  gpu.length_mm = 999;
  writeStore(data);
  await new Promise((r) => setTimeout(r, 50));
  const body = await (await getCatalog()).json();
  assert.equal(body.categories.gpu[0].length_mm, 999);
  const v = await fetch(`${base}/api/build/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: { gpu: gpu.id, case: cs.id } }) });
  const ev = await v.json();
  assert.ok(ev.checks.some((c) => c.ruleId === 'gpuLength' && c.status === 'conflict' && /999/.test(c.message)));
});

test('KR-052: POST /api/build/validate godkänner bara kompletta kompatibla byggen', async () => {
  const seed = JSON.parse(readFileSync(seedFile, 'utf8'));
  writeStore(seed);
  await new Promise((r) => setTimeout(r, 50));
  const post = (selection) => fetch(`${base}/api/build/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection }) });
  const partial = await (await post({ cpu: seed.cpu[0].id })).json();
  assert.equal(partial.canAddToCart, false);
  assert.equal(partial.status, 'incomplete');

  const bad = await post('inte ett objekt');
  assert.equal(bad.status, 400);
});

test('KR-051: okänt ID ger fel och inget godkännande', async () => {
  const res = await fetch(`${base}/api/build/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: { cpu: 'finns-inte' } }) });
  assert.equal(res.status, 422);
  const body = await res.json();
  assert.equal(body.canAddToCart, false);
  assert.deepEqual(body.unknownIds, [{ category: 'cpu', id: 'finns-inte' }]);
});

test('NFR-04/KR-049: trasig datakälla ger 503 med begripligt fel utan interna spår', async () => {
  writeRaw('{ trasig json');
  const res = await getCatalog();
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.ok(body.error);
  assert.doesNotMatch(JSON.stringify(body), /at .*\.js|SyntaxError|[A-Z]:\\/);
  writeStore(JSON.parse(readFileSync(seedFile, 'utf8')));
});

test('CORS och konfiguration', async () => {
  const res = await fetch(`${base}/api/catalog`, { method: 'OPTIONS', headers: { origin: 'https://exempel.se', 'access-control-request-method': 'POST' } });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://exempel.se');
  const cfg = await (await fetch(`${base}/config.js`)).text();
  assert.match(cfg, /https:\/\/api\.exempel\.se/);
});

test('statiska filer och delad logik serveras; sökvägar utanför tillåtna mappar nekas', async () => {
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/shared/rules.js`)).status, 200);
  assert.equal((await fetch(`${base}/..%2Fdata%2FKatalog.txt`)).status, 404);
  assert.equal((await fetch(`${base}/finns-inte.html`)).status, 404);
});

test('seedfilen Katalog.txt är oförändrad', () => {
  assert.equal(seedHash(), hashBefore);
});

test('D-13: GET /api/presets ger färdiga byggen som alla är kompletta och kompatibla enligt servern', async () => {
  writeStore(JSON.parse(readFileSync(seedFile, 'utf8')));
  const res = await fetch(`${base}/api/presets`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const { presets } = await res.json();
  assert.ok(presets.length >= 3);
  for (const p of presets) {
    assert.ok(p.id && p.name && p.selection, 'id, namn och urval');
    const v = await (await fetch(`${base}/api/build/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: p.selection }) })).json();
    assert.equal(v.canAddToCart, true, `${p.id}: ${v.reasons?.join(' ')}`);
  }
});

test('D-12: validate tar emot listor för RAM och lagring och kontrollerar minnesplatser', async () => {
  const sel = { motherboard: 'mb-b850-edge', ram: ['ram-ddr5-32gb-6000', 'ram-ddr5-32gb-6000', 'ram-ddr5-32gb-6000'] };
  const ev = await (await fetch(`${base}/api/build/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selection: sel }) })).json();
  assert.ok(ev.checks.some((c) => c.ruleId === 'ramSlots' && c.status === 'conflict' && /6.*4/.test(c.message)));
  assert.equal(ev.parts.ram.length, 3);
});

test('D-14: kompletteringen lägger till integrated_graphics men skriver aldrig över datakällans värden', async () => {
  const data = JSON.parse(readFileSync(seedFile, 'utf8'));
  data.cpu.find((c) => c.id === 'cpu-r5-9600x').integrated_graphics = false; // datakällan har företräde
  writeStore(data);
  const body = await (await getCatalog()).json();
  assert.equal(body.categories.cpu.find((c) => c.id === 'cpu-r5-9600x').integrated_graphics, false);
  assert.equal(body.categories.cpu.find((c) => c.id === 'cpu-intel-core-ultra-5-225f').integrated_graphics, false);
  assert.equal(body.categories.cpu.find((c) => c.id === 'amd-ryzen-5-8600g').integrated_graphics, true);
  assert.ok(body.categories.cpu.every((c) => typeof c.integrated_graphics === 'boolean'));
  writeStore(JSON.parse(readFileSync(seedFile, 'utf8')));
});
