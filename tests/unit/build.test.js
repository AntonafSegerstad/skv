import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBuild, selectPart, removePart, emptySelection } from '../../shared/build.js';
import { CATEGORIES } from '../../shared/catalog.js';
import * as f from './fixtures.js';

const catalog = f.makeCatalog();

test('KR-006/D-14: tomt bygge – alla obligatoriska kategorier saknas (grafikkort är valfritt)', () => {
  const ev = evaluateBuild(emptySelection(), catalog);
  assert.equal(ev.status, 'incomplete');
  assert.deepEqual(ev.missing, CATEGORIES.filter((c) => !c.optional).map((c) => c.key));
  assert.equal(ev.canAddToCart, false);
});

test('KR-003/KR-006: vald processor visas i bygget och övriga kategorier markeras saknade', () => {
  const sel = selectPart(emptySelection(), 'cpu', f.cpuAM5.id);
  const ev = evaluateBuild(sel, catalog);
  assert.equal(ev.parts.cpu.id, f.cpuAM5.id);
  assert.equal(ev.missing.length, 5); // grafikkort valfritt (D-14)
  assert.ok(!ev.missing.includes('cpu'));
});

test('KR-004: byte ersätter delen och kontrollen körs igen', () => {
  let sel = { ...f.okSelection };
  assert.equal(evaluateBuild(sel, catalog).status, 'complete');
  sel = selectPart(sel, 'cpu', f.cpuIntel.id);
  const ev = evaluateBuild(sel, catalog);
  assert.equal(ev.parts.cpu.id, f.cpuIntel.id);
  assert.equal(ev.status, 'conflict');
  assert.ok(ev.checks.some((c) => c.ruleId === 'socket' && c.status === 'conflict'));
});

test('KR-005: borttagen del försvinner och kategorin blir saknad (processor utan inbyggd grafik)', () => {
  const cpuF = { ...f.cpuAM5, id: 't-cpu-f', integrated_graphics: false };
  const sel = removePart({ ...f.okSelection, cpu: cpuF.id }, 'gpu');
  const ev = evaluateBuild(sel, f.makeCatalog({ cpu: [cpuF] }));
  assert.equal(ev.parts.gpu, null);
  assert.deepEqual(ev.missing, ['gpu']);
  assert.equal(ev.canAddToCart, false);
});

test('KR-014: varje konflikt anger berörda delar och orsak', () => {
  const ev = evaluateBuild({ ...f.okSelection, motherboard: f.mbIntel.id }, catalog);
  const conflicts = ev.checks.filter((c) => c.status === 'conflict');
  assert.ok(conflicts.length > 0);
  for (const c of conflicts) {
    assert.ok(c.parts.length >= 2);
    assert.ok(c.message.length > 0);
  }
  assert.ok(ev.conflictPartIds.has(f.mbIntel.id));
});

test('KR-015: resultatet är oberoende av valordning och gamla konflikter försvinner när orsaken löses', () => {
  const order1 = ['cpu', 'motherboard', 'case', 'gpu'];
  const order2 = [...order1].reverse();
  const pick = { cpu: f.cpuAM5.id, motherboard: f.mbAM5.id, case: f.case341.id, gpu: f.gpuLong.id };
  const s1 = order1.reduce((s, k) => selectPart(s, k, pick[k]), emptySelection());
  const s2 = order2.reduce((s, k) => selectPart(s, k, pick[k]), emptySelection());
  assert.deepEqual(evaluateBuild(s1, catalog).checks, evaluateBuild(s2, catalog).checks);

  let sel = { ...f.okSelection, case: f.case341.id, gpu: f.gpuLong.id };
  assert.ok(evaluateBuild(sel, catalog).checks.some((c) => c.ruleId === 'gpuLength' && c.status === 'conflict'));
  sel = selectPart(sel, 'case', f.caseAtx.id);
  assert.ok(!evaluateBuild(sel, catalog).checks.some((c) => c.ruleId === 'gpuLength' && c.status === 'conflict'));
});

test('KR-016: komplett och kompatibelt bygge får läggas i varukorgen', () => {
  const ev = evaluateBuild({ ...f.okSelection }, catalog);
  assert.equal(ev.status, 'complete');
  assert.equal(ev.canAddToCart, true);
  assert.equal(ev.missing.length, 0);
});

test('KR-017: konflikt stoppar varukorgen även när bygget är komplett', () => {
  const ev = evaluateBuild({ ...f.okSelection, ram: f.ramDDR4.id }, catalog);
  assert.equal(ev.status, 'conflict');
  assert.equal(ev.canAddToCart, false);
  assert.ok(ev.reasons.some((r) => /RAM|minne/i.test(r)));
});

test('KR-018: kontroll som inte kan bedömas stoppar varukorgen och anger saknad uppgift', () => {
  const ev = evaluateBuild({ ...f.okSelection, storage: f.sata.id }, catalog);
  assert.equal(ev.status, 'unverifiable');
  assert.equal(ev.canAddToCart, false);
  assert.ok(ev.reasons.some((r) => /sata_ports/.test(r)));
});

test('KR-051: okänt eller borttaget ID godkänns inte och kategorin kan väljas om', () => {
  const ev = evaluateBuild({ ...f.okSelection, cpu: 'finns-inte' }, catalog);
  assert.equal(ev.canAddToCart, false);
  assert.deepEqual(ev.unknownIds, [{ category: 'cpu', id: 'finns-inte' }]);
  assert.equal(ev.parts.cpu, null);
  assert.ok(ev.missing.includes('cpu'));
  assert.ok(ev.reasons.some((r) => /finns-inte/.test(r)));
});

test('ny produkt med nytt ID används i kontrollerna (dynamisk katalog)', () => {
  const newCase = { id: 'helt-nytt-chassi-2027', vendor: 'Ny', model: 'Liten', form_factor: 'ITX', supports_form_factors: ['ITX'], max_gpu_length_mm: 250 };
  const cat = f.makeCatalog({ case: [newCase] });
  const ev = evaluateBuild({ ...f.okSelection, case: newCase.id }, cat);
  assert.equal(ev.parts.case.id, newCase.id);
  const ids = ev.checks.filter((c) => c.status === 'conflict').map((c) => c.ruleId).sort();
  assert.deepEqual(ids, ['formFactor', 'gpuLength']);
});

test('ingen katalog ger aldrig godkänt bygge', () => {
  const ev = evaluateBuild({ ...f.okSelection }, null);
  assert.equal(ev.canAddToCart, false);
});

test('D-09: del som ger konflikt med nuvarande val kan inte väljas', async () => {
  const { trySelectPart } = await import('../../shared/build.js');
  const sel = { cpu: f.cpuAM5.id };
  const blocked = trySelectPart(sel, catalog, 'motherboard', f.mbIntel.id);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.selection.motherboard, null, 'urvalet är oförändrat');
  assert.equal(blocked.selection.cpu, f.cpuAM5.id);
  assert.deepEqual(blocked.conflicts.map((c) => c.ruleId).sort(), ['chipset', 'socket']);
  const ok = trySelectPart(sel, catalog, 'motherboard', f.mbAM5.id);
  assert.equal(ok.ok, true);
  assert.equal(ok.selection.motherboard, f.mbAM5.id);
  // Kan inte bedömas (SATA) blockeras inte – den är inte bevisat inkompatibel
  assert.equal(trySelectPart({ motherboard: f.mbAM5.id }, catalog, 'storage', f.sata.id).ok, true);
  // Byte i samma kategori bedöms mot övriga val, inte mot delen som ersätts
  assert.equal(trySelectPart({ cpu: f.cpuAM5.id, motherboard: f.mbAM5.id }, catalog, 'cpu', f.cpuIntel.id).ok, false);
  // Okänd produkt kan inte väljas
  assert.equal(trySelectPart({}, catalog, 'cpu', 'finns-inte').ok, false);
});

test('D-25: inkompatibla delar sorteras sist, övriga behåller katalogens ordning', async () => {
  const { sortByCompatibility } = await import('../../shared/build.js');
  const cat = f.makeCatalog();
  const sel = { cpu: f.cpuAM5.id }; // AM5
  const sorted = sortByCompatibility(cat.categories.motherboard, sel, cat, 'motherboard');
  const ids = sorted.map((x) => x.product.id);
  // mbAM5A620 har chipset som processorn inte stöder, mbIntel har annan sockel → sist, i katalogens ordning
  assert.deepEqual(ids, [f.mbAM5.id, f.mbAM5Itx.id, f.mbAM5Matx.id, f.mbAM5A620.id, f.mbIntel.id]);
  assert.deepEqual(sorted.map((x) => x.blocked), [false, false, false, true, true]);
  // utan val: ingen ändring
  assert.deepEqual(sortByCompatibility(cat.categories.motherboard, {}, cat, 'motherboard').map((x) => x.product.id), cat.categories.motherboard.map((p) => p.id));
});

test('D-25: del som redan finns i bygget (flerkategori) sorteras inte bland inkompatibla även när fler inte får plats', async () => {
  const { sortByCompatibility } = await import('../../shared/build.js');
  const mb2 = { ...f.mbAM5, id: 't-mb-2slots', ram_slots: 2 };
  const ram64 = { ...f.ramDDR5, id: 't-ram-64', capacity_gb: 64, kit: '2x32GB' };
  const cat = f.makeCatalog({ motherboard: [mb2], ram: [ram64] });
  const sel = { motherboard: mb2.id, ram: [f.ramDDR5.id] }; // 2 av 2 platser används
  const rows = sortByCompatibility(cat.categories.ram, sel, cat, 'ram');
  const own = rows.find((r) => r.product.id === f.ramDDR5.id);
  assert.equal(own.blocked, false, 'redan vald del räknas inte som inkompatibel');
  assert.equal(own.full, true, 'men fler får inte plats');
  assert.equal(rows[0].product.id, f.ramDDR5.id);
  assert.equal(rows.find((r) => r.product.id === ram64.id).blocked, true);
});
