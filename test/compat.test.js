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
  const itxOnly = fakeCatalog([{ ...catalog.byId.get('case-h7-flow'), id: 'case-itx', form_factor: 'ITX', supports_form_factors: ['ITX'] }]);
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

test('Katalogregel lagring: Gen5 NVMe på Gen4-kort ger konflikt, på Gen5-kort är det ok', () => {
  const r = checkBuild(catalog, { ...GOOD, storage: ['ssd-t705-2tb'] });
  assert.equal(r.status, 'conflict');
  assert.ok(r.conflicts.some((c) => c.rule === 'storage'));
  const gen5 = checkBuild(catalog, { ...GOOD, motherboard: 'mb-b850-edge', storage: ['ssd-t705-2tb'] });
  assert.ok(!gen5.conflicts.some((c) => c.rule === 'storage'), JSON.stringify(gen5.conflicts));
});

test('Katalogregel chassi: ATX > mATX > ITX – ett ATX-chassi rymmer mindre kort', () => {
  const xr = catalog.byId.get('case-montech-xr-black');
  assert.deepEqual(xr.supports_form_factors, ['ATX']); // listar bara ATX i katalogen
  const r = checkBuild(catalog, { ...GOOD, case: 'case-montech-xr-black', motherboard: 'mb-asus-rog-strix-b850-i-gaming-wifi' });
  assert.ok(!r.conflicts.some((c) => c.rule === 'form_factor'), JSON.stringify(r.conflicts));
  const small = checkBuild(catalog, { ...GOOD, case: 'case-pop-air-mini' }); // mATX-chassi, ATX-kort
  assert.ok(small.conflicts.some((c) => c.rule === 'form_factor'));
});

test('Alla katalogregler följs vid val: SATA och Gen5-på-Gen4 gråas ut', () => {
  const { blockedOptions: bo } = require('../lib/compat');
  const b = bo(catalog, { motherboard: 'mb-b650-tomahawk' });
  assert.match(b['samsung-870-evo-2tb'], /SATA/);
  assert.match(b['ssd-t705-2tb'], /Gen5/);
  assert.equal(b['ssd-sn850x-2tb'], undefined);
  assert.match(bo(catalog, {})['wd-blue-sa510-2tb'], /SATA/); // även utan moderkort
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

// ---------------------------------------------------------------------------
// Antal minneskit, utgråning, förslag och slumpat bygge
const { blockedOptions, suggestAlternatives, randomBuild } = require('../lib/compat');

test('Minne: antal kit begränsas av moderkortets RAM-platser och priset räknas per kit', () => {
  const one = checkBuild(catalog, GOOD);
  const two = checkBuild(catalog, { ...GOOD, ram_count: 2 }); // 2 × 2 moduler = 4 platser
  assert.equal(two.status, 'ok');
  const ram = catalog.byId.get(GOOD.ram);
  assert.equal(two.total_ore - one.total_ore, ram.purchase_price_ore);
  const three = checkBuild(catalog, { ...GOOD, ram_count: 3 });
  assert.equal(three.status, 'conflict');
  assert.ok(three.conflicts.some((k) => k.rule === 'ram_slots'));
  // ITX-kort med två platser rymmer bara ett kit
  const itx = checkBuild(catalog, { ...GOOD, motherboard: 'mb-asus-rog-strix-b850-i-gaming-wifi', ram_count: 2 });
  assert.ok(itx.conflicts.some((k) => k.rule === 'ram_slots'));
  assert.equal(checkBuild(catalog, { ...GOOD, ram_count: 0 }).status, 'invalid');
  assert.equal(checkBuild(catalog, { ...GOOD, ram_count: 1.5 }).status, 'invalid');
});

test('Utgråning: delar som inte passar med valda delar markeras med anledning', () => {
  const blocked = blockedOptions(catalog, { cpu: 'cpu-r5-9600x' });
  assert.match(blocked['mb-z890-tomahawk'], /sockel/i); // Intel-kort passar inte AM5
  assert.equal(blocked['mb-b650-tomahawk'], undefined); // AM5-kort passar
  const withCase = blockedOptions(catalog, { case: 'case-cooler-master-nr200' }); // ITX, max 330 mm
  assert.ok(withCase['mb-b650-tomahawk']); // ATX
  assert.ok(withCase['gpu-nvidia-asus-rog-astral-rtx5090-o32g']); // 357,6 mm
  // Med tomt bygge är bara SATA-enheterna utgråade (de kan aldrig godkännas).
  assert.ok(Object.keys(blockedOptions(catalog, {})).every((id) => /SATA/.test(catalog.byId.get(id).interface || '')));
});

test('Förslag: en konflikt ger ett byte som löser den', () => {
  const build = { ...GOOD, motherboard: 'mb-z890-tomahawk' };
  const list = suggestAlternatives(catalog, build);
  assert.ok(list.length >= 1);
  for (const sg of list) {
    const fixed = { ...build, [sg.category]: sg.with };
    assert.ok(checkBuild(catalog, fixed).conflicts.length < checkBuild(catalog, build).conflicts.length);
  }
  assert.ok(list.some((sg) => sg.resolves_all && sg.category === 'motherboard'));
  assert.deepEqual(suggestAlternatives(catalog, GOOD), []);
});

test('Slumpat bygge är alltid komplett och godkänt', () => {
  let seed = 42;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 25; i++) {
    const b = randomBuild(catalog, rng);
    assert.ok(b, 'inget bygge');
    assert.equal(checkBuild(catalog, b).status, 'ok', JSON.stringify(b));
  }
});
