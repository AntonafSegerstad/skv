import assert from 'node:assert/strict';
import test from 'node:test';
import { assess } from '../public/compatibility.mjs';

const build = {
  cpu: { socket: 'AM5', supported_chipsets: ['B850'], tdp_w: 250 },
  gpu: { length_mm: 358, tgp_w: 575 },
  motherboard: { socket: 'AM5', chipset: 'AMD B850', ram_type: 'DDR5', form_factor: 'Micro-ATX',
    ram_slots: 4, ram_max_gb: 64,
    storage_connections: [{ interface: 'NVMe', m2_sizes: ['2280'], available: true }] },
  ram: { ram_type: 'DDR5', kit: '2x16GB', capacity_gb: 32 },
  ramQuantity: 1,
  storage: [{ interface: 'NVMe Gen5 x4', form_factor: 'M.2 2280' }],
  psu: { wattage_w: 1171 },
  case: { max_gpu_length_mm: 359, supports_form_factors: ['mATX'] },
};

test('BR-01–12: a complete build is approved regardless of selection order', () => {
  const result = assess(build);
  assert.equal(result.ready, true);
  assert.equal(result.canConfirm, true);
  assert.equal(result.checks.length, 9);
  assert.deepEqual(assess(Object.fromEntries(Object.entries(build).reverse())), result);
  assert.equal(assess({ ...build, gpu: undefined }).ready, false);
  assert.equal(assess({ ...build, gpu: undefined }).canConfirm, false);
  assert.deepEqual(assess({ ...build, gpu: undefined }).missing, ['gpu']);
});

for (const [rule, category, changes] of [
  ['BR-01', 'motherboard', { socket: 'LGA1851' }],
  ['BR-02', 'motherboard', { chipset: 'Intel Z890' }],
  ['BR-03', 'ram', { ram_type: 'DDR4' }],
  ['BR-04', 'psu', { wattage_w: 850 }],
  ['BR-04', 'psu', { wattage_w: 1170 }],
  ['BR-05', 'case', { supports_form_factors: ['ITX'] }],
  ['BR-06', 'case', { max_gpu_length_mm: 341 }],
  ['BR-06', 'case', { max_gpu_length_mm: 358 }],
  ['BR-07', 'motherboard', { storage_connections: [] }],
  ['BR-07', 'motherboard', { storage_connections: [{ interface: 'NVMe', available: false, m2_sizes: ['2280'] }] }],
]) {
  test(rule + ' rejects ' + JSON.stringify(changes), () => {
    const result = assess({ ...build, [category]: { ...build[category], ...changes } });
    const check = result.checks.find(entry => entry.rule === rule);
    assert.equal(check.status, 'conflict');
    assert.ok(check.categories.includes(category));
    if (rule === 'BR-04') assert.match(check.message, /1170/);
    assert.equal(result.ready, false);
    assert.equal(result.canConfirm, false);
    assert.equal(assess(build).ready, true);
  });
}

test('BR-05: Mini-ITX and ITX match', () => {
  assert.equal(assess({
    ...build,
    motherboard: { ...build.motherboard, form_factor: 'Mini-ITX' },
    case: { ...build.case, supports_form_factors: ['ITX'] },
  }).ready, true);
});

test('BR-07 and BR-11: missing SATA data is unverified, established support passes', () => {
  const sata = { ...build, storage: [{ interface: 'SATA III 6Gb/s', form_factor: '2.5-inch' }] };
  const result = assess({ ...sata, motherboard: { ...build.motherboard, storage_connections: undefined, m2_slots: 4 } });
  assert.equal(result.checks.find(entry => entry.rule === 'BR-07').status, 'unverified');
  assert.equal(result.ready, false);
  assert.equal(result.canConfirm, true);
  const conflicting = assess({
    ...sata,
    motherboard: { ...build.motherboard, socket: 'LGA1851', storage_connections: undefined },
  });
  assert.equal(conflicting.canConfirm, false);
  assert.equal(assess({
    ...sata,
    motherboard: { ...build.motherboard, storage_connections: [{ interface: 'SATA', available: true }] },
  }).ready, true);
});

test('BR-11: missing, malformed, or ambiguous rule inputs cannot pass', () => {
  for (const psu of [{}, { wattage_w: null }, { wattage_w: '1500' }, { wattage_w: NaN }]) {
    const result = assess({ ...build, psu });
    assert.equal(result.checks.find(entry => entry.rule === 'BR-04').status, 'unverified');
    assert.equal(result.ready, false);
  }
  const motherboard = { ...build.motherboard, storage_connections: [{ interface: 'NVMe', m2_sizes: ['2280'] }] };
  assert.equal(assess({ ...build, motherboard }).checks.find(check => check.rule === 'BR-07').status, 'unverified');
});

test('BR-07: matches each drive to a separate port, independent of drive order', () => {
  const [standard] = build.storage;
  const short = { ...standard, form_factor: 'M.2 2242' };
  const sata = { interface: 'SATA III 6Gb/s' };
  const storage = [standard, short, sata];
  const motherboard = {
    ...build.motherboard,
    storage_connections: [
      { interface: 'NVMe', m2_sizes: ['2280', '2242'], available: true },
      { interface: 'NVMe', m2_sizes: ['2280'], available: true },
      { interface: 'SATA', available: true },
    ],
  };
  assert.equal(assess({ ...build, motherboard, storage }).ready, true);
  assert.equal(assess({ ...build, motherboard, storage: [...storage].reverse() }).ready, true);
  assert.equal(assess({ ...build, motherboard, storage: [standard, short, short] }).canConfirm, false);
  assert.equal(assess({ ...build, motherboard, storage: [...storage, sata] }).canConfirm, false);
  assert.deepEqual(assess({ ...build, motherboard, storage: [] }).missing, ['storage']);
});

test('BR-07: an unknown port can prevent verification but cannot make one port count twice', () => {
  const sata = { interface: 'SATA III 6Gb/s' };
  const motherboard = {
    ...build.motherboard,
    storage_connections: [{ interface: 'SATA', available: true }, { interface: 'SATA' }],
  };
  const evaluate = storage => assess({ ...build, motherboard, storage }).checks.find(check => check.rule === 'BR-07').status;
  assert.equal(evaluate([sata]), 'passed');
  assert.equal(evaluate([sata, sata]), 'unverified');
  assert.equal(evaluate([sata, sata, sata]), 'conflict');
});

test('BR-13/14: identical kits can fill every slot exactly at the memory limit', () => {
  assert.equal(assess({ ...build, ramQuantity: 2 }).ready, true);
  const evaluate = (quantity, boardFields) => assess({
    ...build,
    ramQuantity: quantity,
    motherboard: { ...build.motherboard, ...boardFields },
  });
  assert.equal(evaluate(3, { ram_max_gb: 128 }).checks.find(check => check.rule === 'BR-13').status, 'conflict');
  assert.equal(evaluate(2, { ram_max_gb: 48 }).checks.find(check => check.rule === 'BR-14').status, 'conflict');
  assert.equal(evaluate(2, { ram_slots: undefined }).ready, false);
  assert.equal(evaluate(2, { ram_slots: undefined }).canConfirm, true);
  assert.equal(evaluate(0, {}).canConfirm, false);
  assert.equal(evaluate(1.5, {}).canConfirm, false);
});
