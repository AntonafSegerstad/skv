// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { checkBuild, CATEGORIES } = require('../public/compat.js');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'parts.txt'), 'utf8'));
const byId = (cat, id) => {
  const p = data[cat].find((x) => x.id === id);
  assert.ok(p, `missing ${cat} ${id} in parts.txt`);
  return p;
};
const find = (cat, pred) => {
  const p = data[cat].find(pred);
  assert.ok(p, `no ${cat} matching predicate`);
  return p;
};

const goodBuild = () => ({
  cpu: byId('cpu', 'cpu-r5-9600x'),
  motherboard: byId('motherboard', 'mb-b650-tomahawk'),
  ram: byId('ram', 'ram-ddr5-32gb-6000'),
  gpu: byId('gpu', 'gpu-rtx-5060-ti-16gb'),
  storage: byId('storage', 'ssd-sn850x-2tb'),
  psu: byId('psu', 'psu-750w-gold'),
  case: byId('case', 'case-h7-flow'),
});

test('parts.txt contains every category', () => {
  for (const c of CATEGORIES) assert.ok(data[c.key].length > 0, c.key);
});

test('empty build lists required parts as missing (GPU optional)', () => {
  const r = checkBuild({});
  assert.deepEqual(r.missing.map((m) => m.key), ['cpu', 'motherboard', 'ram', 'storage', 'psu', 'case']);
  assert.equal(r.complete, false);
});

test('a known-good build is complete', () => {
  const r = checkBuild(goodBuild());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.missing, []);
  assert.equal(r.complete, true);
});

test('socket mismatch is an error', () => {
  const b = { ...goodBuild(), motherboard: find('motherboard', (m) => m.socket === 'LGA1851') };
  const r = checkBuild(b);
  assert.ok(r.errors.some((e) => /socket/.test(e.message)));
  assert.equal(r.complete, false);
});

test('vendor-prefixed chipsets ("AMD A620A") are recognised', () => {
  const b = { ...goodBuild(), motherboard: find('motherboard', (m) => m.chipset === 'AMD A620A'), case: byId('case', 'case-h7-flow') };
  assert.ok(!checkBuild(b).errors.some((e) => /chipset/.test(e.message)));
});

test('Micro-ATX board fits an mATX case, ATX board does not', () => {
  const mATXCase = find('case', (c) => c.form_factor === 'mATX');
  const ok = { ...goodBuild(), motherboard: find('motherboard', (m) => m.form_factor === 'Micro-ATX' && m.socket === 'AM5'), case: mATXCase };
  assert.ok(!checkBuild(ok).errors.some((e) => /does not fit /.test(e.message)));
  const bad = { ...goodBuild(), case: mATXCase };
  assert.ok(checkBuild(bad).errors.some((e) => /does not fit ATX/.test(e.message)));
});

test('GPU too long for case is an error', () => {
  const longGpu = data.gpu.reduce((a, b) => (a.length_mm > b.length_mm ? a : b));
  const smallCase = data.case.reduce((a, b) => (a.max_gpu_length_mm < b.max_gpu_length_mm ? a : b));
  const r = checkBuild({ ...goodBuild(), gpu: longGpu, case: smallCase });
  assert.ok(r.errors.some((e) => e.parts.includes('gpu') && e.parts.includes('case')));
});

test('underpowered PSU is an error', () => {
  const hungryGpu = data.gpu.reduce((a, b) => (a.tgp_w > b.tgp_w ? a : b)); // 575 W
  const r = checkBuild({ ...goodBuild(), gpu: hungryGpu, psu: byId('psu', 'psu-750w-gold') });
  assert.ok(r.errors.some((e) => /Power supply is too weak/.test(e.message)));
});

test('ITX case requires SFX power supply', () => {
  const itxCase = find('case', (c) => c.form_factor === 'ITX');
  const itxBoard = find('motherboard', (m) => m.form_factor === 'Mini-ITX' && m.socket === 'AM5');
  const b = { ...goodBuild(), motherboard: itxBoard, case: itxCase, gpu: undefined };
  assert.ok(checkBuild(b).errors.some((e) => /SFX/.test(e.message)));
  const sfx = find('psu', (p) => p.form_factor === 'SFX');
  assert.ok(!checkBuild({ ...b, psu: sfx }).errors.some((e) => /SFX/.test(e.message)));
});

test('CPU without integrated graphics requires a GPU', () => {
  const kf = find('cpu', (c) => /KF$/.test(c.model) && c.socket === 'LGA1851');
  const mb = find('motherboard', (m) => m.socket === 'LGA1851' && m.form_factor === 'ATX');
  const b = { ...goodBuild(), cpu: kf, motherboard: mb, gpu: undefined };
  const r = checkBuild(b);
  assert.deepEqual(r.missing.map((m) => m.key), ['gpu']);
  assert.equal(r.complete, false);
  // with an iGPU the GPU is optional
  const withIgpu = { ...b, cpu: find('cpu', (c) => c.model === 'Core Ultra 5 225') };
  assert.equal(checkBuild(withIgpu).complete, true);
});

// ---------- multiple memory kits and drives ----------
const { capacity, caseBays25 } = require('../public/compat.js');

test('two memory kits fit a 4-slot board, but not a 2-slot board', () => {
  const kit = byId('ram', 'ram-ddr5-32gb-6000'); // 2x16GB
  const four = { ...goodBuild(), ram: [kit, kit] };
  assert.equal(four.motherboard.ram_slots, 4);
  assert.equal(checkBuild(four).complete, true);
  assert.equal(capacity(four).ramSlotsUsed, 4);

  const twoSlot = find('motherboard', (m) => m.ram_slots === 2 && m.socket === 'AM5');
  const r = checkBuild({ ...four, motherboard: twoSlot, case: find('case', (c) => (c.supports_form_factors || []).includes('ITX') && c.form_factor === 'ATX') });
  assert.ok(r.errors.some((e) => /needs 4 slots/.test(e.message)));
});

test('a third kit exceeds the slots of every board in the catalog', () => {
  const kit = byId('ram', 'ram-ddr5-32gb-6000');
  const r = checkBuild({ ...goodBuild(), ram: [kit, kit, kit] });
  assert.ok(r.errors.some((e) => /needs 6 slots/.test(e.message)));
});

test('total memory above the board maximum is an error', () => {
  const big = data.ram.reduce((a, b) => (a.capacity_gb > b.capacity_gb ? a : b)); // 128 GB kit
  const board = find('motherboard', (m) => m.ram_max_gb === 192 && m.ram_slots === 4 && m.socket === 'AM5');
  const r = checkBuild({ ...goodBuild(), motherboard: board, ram: [big, big] });
  assert.ok(r.errors.some((e) => /supports at most 192 GB/.test(e.message)));
});

test('mixing different memory kits gives a note, not an error', () => {
  const a = byId('ram', 'ram-ddr5-32gb-6000');
  const b = find('ram', (k) => k.id !== a.id && k.kit.startsWith('2x'));
  const r = checkBuild({ ...goodBuild(), ram: [a, b] });
  assert.equal(r.complete, true);
  assert.ok(r.notes.some((n) => /different memory kits/.test(n.message)));
});

test('NVMe drives are limited by the motherboard M.2 slots', () => {
  const nvme = byId('storage', 'ssd-sn850x-2tb');
  const b = goodBuild();
  const slots = b.motherboard.m2_slots;
  assert.equal(checkBuild({ ...b, storage: Array(slots).fill(nvme) }).complete, true);
  const r = checkBuild({ ...b, storage: Array(slots + 1).fill(nvme) });
  assert.ok(r.errors.some((e) => /M\.2 slots/.test(e.message) && e.parts.includes('motherboard')));
});

test('2.5-inch drives are limited by the case drive bays', () => {
  const sata = find('storage', (s) => /2\.5/.test(s.form_factor));
  const b = goodBuild();
  const bays = caseBays25(b.case);
  assert.equal(checkBuild({ ...b, storage: Array(bays).fill(sata) }).errors.length, 0);
  const r = checkBuild({ ...b, storage: Array(bays + 1).fill(sata) });
  assert.ok(r.errors.some((e) => /2\.5-inch drives/.test(e.message) && e.parts.includes('case')));
  assert.equal(caseBays25({ ...b.case, drive_bays_2_5: 6 }), 6, 'explicit drive_bays_2_5 in parts.txt wins');
});

test('a single part object is still accepted for memory and storage', () => {
  const b = goodBuild();
  assert.equal(checkBuild({ ...b, ram: b.ram, storage: b.storage }).complete, true);
  assert.equal(checkBuild({ ...b, ram: [] }).missing[0].key, 'ram');
});
