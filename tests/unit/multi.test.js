// D-12: flera RAM-kit och lagringsenheter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, runRule, kitSticks } from '../../shared/rules.js';
import { evaluateBuild, selectPart, removePart, emptySelection, sanitizeSelection, trySelectPart, countSelected } from '../../shared/build.js';
import { addBuildToCart } from '../../shared/cart.js';
import * as f from './fixtures.js';

const run = (id, parts) => runRule(RULES.find((r) => r.id === id), parts);
const catalog = f.makeCatalog();
const mb4 = { ...f.mbAM5, ram_slots: 4, ram_max_gb: 128, m2_slots: 2 };
const kit2x32 = { ...f.ramDDR5, id: 't-ram-64', kit: '2x32GB', capacity_gb: 64 };

test('kitSticks tolkar kit-formatet, okänt format ger null', () => {
  assert.equal(kitSticks({ kit: '2x16GB' }), 2);
  assert.equal(kitSticks({ kit: '4 x 8 GB' }), 4);
  assert.equal(kitSticks({ kit: '1x32GB' }), 1);
  assert.equal(kitSticks({ kit: 'två' }), null);
  assert.equal(kitSticks({}), null);
});

test('D-12: urval för RAM och lagring är listor; samma produkt kan väljas flera gånger', () => {
  assert.deepEqual(emptySelection().ram, []);
  let sel = selectPart(emptySelection(), 'ram', f.ramDDR5.id);
  sel = selectPart(sel, 'ram', f.ramDDR5.id);
  assert.deepEqual(sel.ram, [f.ramDDR5.id, f.ramDDR5.id]);
  assert.equal(countSelected(sel, 'ram', f.ramDDR5.id), 2);
  sel = removePart(sel, 'ram', f.ramDDR5.id);
  assert.deepEqual(sel.ram, [f.ramDDR5.id], 'tar bort en i taget');
  assert.deepEqual(removePart(sel, 'ram').ram, [], 'utan id töms kategorin');
  // äldre sessionsformat (sträng) konverteras
  assert.deepEqual(sanitizeSelection({ storage: 'x' }).storage, ['x']);
  assert.deepEqual(sanitizeSelection({ storage: [1, 'y', ''] }).storage, ['y']);
});

test('D-12: minnesplatser – antal stickor får inte överstiga ram_slots', () => {
  assert.equal(run('ramSlots', { motherboard: mb4, ram: [f.ramDDR5, f.ramDDR5] }).status, 'ok'); // 4 av 4
  const over = run('ramSlots', { motherboard: mb4, ram: [f.ramDDR5, f.ramDDR5, f.ramDDR5] });
  assert.equal(over.status, 'conflict');
  assert.match(over.message, /6.*4/);
  assert.equal(run('ramSlots', { motherboard: mb4, ram: [{ ...f.ramDDR5, kit: undefined }] }).status, 'unknown');
  assert.equal(run('ramSlots', { motherboard: { ...mb4, ram_slots: undefined }, ram: [f.ramDDR5] }).status, 'unknown');
});

test('D-12: minnesmängd – total kapacitet får inte överstiga ram_max_gb', () => {
  assert.equal(run('ramCapacity', { motherboard: mb4, ram: [kit2x32, kit2x32] }).status, 'ok'); // 128 av 128
  assert.equal(run('ramCapacity', { motherboard: { ...mb4, ram_max_gb: 96 }, ram: [kit2x32, kit2x32] }).status, 'conflict');
});

test('KR-009 med flera kit: varje kit kontrolleras och bara felaktiga kit pekas ut', () => {
  const r = run('ramType', { motherboard: mb4, ram: [f.ramDDR5, f.ramDDR4] });
  assert.equal(r.status, 'conflict');
  assert.deepEqual(r.parts.sort(), [mb4.id, f.ramDDR4.id].sort());
});

test('KR-013 med flera diskar: NVMe-diskar får inte vara fler än m2_slots', () => {
  assert.equal(run('storage', { motherboard: mb4, storage: [f.nvme, f.nvme] }).status, 'ok');
  const over = run('storage', { motherboard: mb4, storage: [f.nvme, f.nvme, f.nvme] });
  assert.equal(over.status, 'conflict');
  assert.match(over.message, /3.*2/);
  // SATA bland NVMe: kan inte bedömas (sata_ports saknas)
  assert.equal(run('storage', { motherboard: mb4, storage: [f.nvme, f.sata] }).status, 'unknown');
  // konflikt väger tyngre än obedömbart
  assert.equal(run('storage', { motherboard: mb4, storage: [f.nvme, f.nvme, f.nvme, f.sata] }).status, 'conflict');
});

test('D-09 + D-12: fler minnen än lediga platser kan inte läggas till; felaktig typ blockeras', () => {
  const cat = f.makeCatalog({ motherboard: [mb4] });
  const sel = { motherboard: mb4.id, ram: [f.ramDDR5.id, f.ramDDR5.id] };
  const r = trySelectPart(sel, cat, 'ram', f.ramDDR5.id);
  assert.equal(r.ok, false);
  assert.ok(r.conflicts.some((c) => c.ruleId === 'ramSlots'));
  assert.equal(trySelectPart({ motherboard: mb4.id, ram: [f.ramDDR5.id] }, cat, 'ram', f.ramDDR4.id).ok, false);
  assert.equal(trySelectPart({ motherboard: mb4.id, ram: [f.ramDDR5.id] }, cat, 'ram', f.ramDDR5.id).ok, true);
  // moderkort med för få platser för valda minnen blockeras
  const small = { ...mb4, id: 't-mb-small', ram_slots: 2 };
  const cat2 = f.makeCatalog({ motherboard: [mb4, small] });
  assert.equal(trySelectPart({ ram: [f.ramDDR5.id, f.ramDDR5.id] }, cat2, 'motherboard', small.id).ok, false);
});

test('KR-006/D-12: bygget kräver minst ett minne och en lagringsenhet; flera ger komplett bygge', () => {
  const cat = f.makeCatalog({ motherboard: [mb4] });
  const sel = { ...f.okSelection, motherboard: mb4.id, ram: [f.ramDDR5.id, f.ramDDR5.id], storage: [f.nvme.id, f.nvme.id] };
  const ev = evaluateBuild(sel, cat);
  assert.equal(ev.status, 'complete', ev.reasons.join(' '));
  assert.equal(ev.parts.ram.length, 2);
  assert.deepEqual(evaluateBuild({ ...sel, storage: [] }, cat).missing, ['storage']);
});

test('KR-016/D-12: varukorgen får samma komponenter med antal per produkt och rätt totalpris', () => {
  const cat = f.makeCatalog({ motherboard: [mb4] });
  const sel = { ...f.okSelection, motherboard: mb4.id, ram: [f.ramDDR5.id, f.ramDDR5.id] };
  const res = addBuildToCart([], evaluateBuild(sel, cat), () => 'b1', 'Mitt bygge');
  assert.equal(res.ok, true);
  const ram = res.item.parts.find((p) => p.category === 'ram');
  assert.equal(ram.qty, 2);
  assert.equal(ram.priceKr, ram.unitPriceKr * 2);
  assert.equal(res.item.name, 'Mitt bygge');
  assert.equal(res.item.totalKr, res.item.parts.reduce((n, p) => n + p.priceKr, 0));
});

test('KR-051: okänt ID i en lista rapporteras och godkänns inte', () => {
  const ev = evaluateBuild({ ...f.okSelection, ram: [f.ramDDR5.id, 'borta'] }, catalog);
  assert.deepEqual(ev.unknownIds, [{ category: 'ram', id: 'borta' }]);
  assert.equal(ev.canAddToCart, false);
  assert.equal(ev.parts.ram.length, 1);
});
