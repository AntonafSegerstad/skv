'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCatalog } = require('../lib/catalog');
const { checkBuild } = require('../lib/compat');

const catalog = loadCatalog();

// Ett godkänt AM5-bygge: 9600X (65 W) + 5060 Ti (180 W) → kräver > 1,2 × 395 = 474 W.
const GOOD = {
  cpu: 'cpu-r5-9600x',
  motherboard: 'mb-b650-tomahawk',
  ram: 'ram-ddr5-32gb-6000',
  gpu: 'gpu-rtx-5060-ti-16gb',
  storage: ['ssd-sn850x-2tb'],
  psu: 'psu-750w-gold',
  case: 'case-h7-flow',
};

// Bygger ett syntetiskt katalogobjekt för gränsfall.
function fakeCatalog(overrides) {
  const byId = new Map(catalog.byId);
  for (const c of overrides) byId.set(c.id, c);
  return { ...catalog, byId };
}

test('KR-001/002: katalogen har sju kategorier och 126 komponenter', () => {
  const counts = Object.fromEntries(Object.entries(catalog.components).map(([k, v]) => [k, v.length]));
  assert.deepEqual(Object.keys(counts).sort(), ['case', 'cpu', 'gpu', 'motherboard', 'psu', 'ram', 'storage']);
  assert.equal(Object.values(counts).reduce((a, b) => a + b), 126);
});

test('komplett och kompatibelt bygge godkänns', () => {
  const r = checkBuild(catalog, GOOD);
  assert.equal(r.status, 'ok', JSON.stringify(r));
  assert.equal(r.approved, true);
  assert.ok(r.total_ore > 0);
});

test('KR-006: saknade kategorier anges', () => {
  const r = checkBuild(catalog, { cpu: GOOD.cpu });
  assert.equal(r.status, 'incomplete');
  assert.deepEqual(r.missing.map((m) => m.category).sort(), ['case', 'gpu', 'motherboard', 'psu', 'ram', 'storage']);
  assert.equal(r.approved, false);
});

test('KR-007: olika sockel ger konflikt', () => {
  const r = checkBuild(catalog, { ...GOOD, motherboard: 'mb-z890-tomahawk' });
  assert.equal(r.status, 'conflict');
  const socket = r.conflicts.find((c) => c.rule === 'socket');
  assert.ok(socket);
  assert.deepEqual(socket.parts.sort(), ['cpu-r5-9600x', 'mb-z890-tomahawk'].sort());
});

test('KR-008: chipset med tillverkarprefix ("AMD A620A") godkänns för AM5-CPU', () => {
  const r = checkBuild(catalog, { ...GOOD, motherboard: 'mb-asrock-a620am-x', case: 'case-h7-flow' });
  assert.equal(r.conflicts.filter((c) => c.rule === 'chipset').length, 0, JSON.stringify(r.conflicts));
});

test('KR-008: chipset som saknas i supported_chipsets ger konflikt', () => {
  const cat = fakeCatalog([{ ...catalog.byId.get('cpu-r5-9600x'), id: 'cpu-x', supported_chipsets: ['X870E'] }]);
  const r = checkBuild(cat, { ...GOOD, cpu: 'cpu-x' });
  assert.ok(r.conflicts.some((c) => c.rule === 'chipset'));
});

test('KR-009: olika minnestyp ger konflikt', () => {
  const cat = fakeCatalog([{ ...catalog.byId.get('ram-ddr5-32gb-6000'), id: 'ram-ddr4', ram_type: 'DDR4' }]);
  const r = checkBuild(cat, { ...GOOD, ram: 'ram-ddr4' });
  assert.ok(r.conflicts.some((c) => c.rule === 'ram_type'));
});

test('KR-010: effekten måste överstiga 1,20 × (CPU + GPU + 150) – lika ger konflikt', () => {
  // 65 + 180 + 150 = 395 → 474 W
  const at = fakeCatalog([{ ...catalog.byId.get('psu-750w-gold'), id: 'psu-474', wattage_w: 474 }]);
  assert.ok(checkBuild(at, { ...GOOD, psu: 'psu-474' }).conflicts.some((c) => c.rule === 'psu'));
  const above = fakeCatalog([{ ...catalog.byId.get('psu-750w-gold'), id: 'psu-475', wattage_w: 475 }]);
  assert.ok(!checkBuild(above, { ...GOOD, psu: 'psu-475' }).conflicts.some((c) => c.rule === 'psu'));
});

test('KR-011: chassi som inte stöder moderkortets format ger konflikt (Mini-ITX = ITX, Micro-ATX = mATX)', () => {
  const itxOnly = fakeCatalog([{ ...catalog.byId.get('case-h7-flow'), id: 'case-itx', supports_form_factors: ['ITX'] }]);
  assert.ok(checkBuild(itxOnly, { ...GOOD, case: 'case-itx' }).conflicts.some((c) => c.rule === 'form_factor'));
  const r = checkBuild(itxOnly, { ...GOOD, case: 'case-itx', motherboard: 'mb-asus-rog-strix-b850-i-gaming-wifi' });
  assert.ok(!r.conflicts.some((c) => c.rule === 'form_factor'), JSON.stringify(r.conflicts));
});

test('KR-012: grafikkort med samma längd som gränsen ger konflikt', () => {
  const gpu = catalog.byId.get(GOOD.gpu);
  const eq = fakeCatalog([{ ...catalog.byId.get('case-h7-flow'), id: 'case-eq', max_gpu_length_mm: gpu.length_mm }]);
  assert.ok(checkBuild(eq, { ...GOOD, case: 'case-eq' }).conflicts.some((c) => c.rule === 'gpu_length'));
  const big = fakeCatalog([{ ...catalog.byId.get('case-h7-flow'), id: 'case-big', max_gpu_length_mm: gpu.length_mm + 1 }]);
  assert.ok(!checkBuild(big, { ...GOOD, case: 'case-big' }).conflicts.some((c) => c.rule === 'gpu_length'));
});

test('KR-013/018: SATA-lagring kan inte bedömas och godkänns inte', () => {
  const r = checkBuild(catalog, { ...GOOD, storage: ['samsung-870-evo-2tb'] });
  assert.equal(r.status, 'unknown');
  assert.equal(r.approved, false);
  assert.ok(r.unknown.some((u) => u.rule === 'storage'));
});

test('KR-013: fler NVMe-enheter än M.2-platser ger konflikt', () => {
  const r = checkBuild(catalog, { ...GOOD, storage: ['ssd-sn850x-2tb', 'ssd-sn850x-4tb', 'samsung-990-pro-1tb', 'samsung-990-pro-4tb'] });
  assert.ok(r.conflicts.some((c) => c.rule === 'storage'));
});

test('KR-013: Gen5 NVMe på Gen4-kort kan inte bedömas', () => {
  const r = checkBuild(catalog, { ...GOOD, storage: ['ssd-t705-2tb'] });
  assert.equal(r.status, 'unknown');
});

test('KR-015: konflikt försvinner när orsaken tas bort', () => {
  const bad = checkBuild(catalog, { ...GOOD, motherboard: 'mb-z890-tomahawk' });
  assert.ok(bad.conflicts.length);
  const fixed = checkBuild(catalog, GOOD);
  assert.equal(fixed.conflicts.length, 0);
});

test('KR-051: okänt ID ger fel och godkänns inte', () => {
  const r = checkBuild(catalog, { ...GOOD, cpu: 'cpu-finns-inte' });
  assert.equal(r.status, 'invalid');
  assert.equal(r.approved, false);
  assert.equal(r.invalid[0].id, 'cpu-finns-inte');
});

test('KR-051: ID i fel kategori ger fel', () => {
  const r = checkBuild(catalog, { ...GOOD, cpu: GOOD.gpu });
  assert.equal(r.status, 'invalid');
});

test('alla katalogens moderkort och chassin normaliseras till kända format', () => {
  const { normFormFactor } = require('../lib/compat');
  for (const m of catalog.components.motherboard) assert.ok(['ATX', 'mATX', 'ITX'].includes(normFormFactor(m.form_factor)), m.form_factor);
});
