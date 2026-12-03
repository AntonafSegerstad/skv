import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBuild, normalizeChipset, normalizeFormFactor } from '../src/compatibility.mjs';

const cpu = { id: 'cpu-1', socket: 'AM5', supported_chipsets: ['B850'], ram_type: 'DDR5', tdp_w: 250 };
const gpu = { id: 'gpu-1', length_mm: 358, tgp_w: 575 };
const motherboard = { id: 'mb-1', socket: 'AM5', chipset: 'AMD B850', ram_type: 'DDR5', form_factor: 'ATX', m2_slots: 2 };
const ram = { id: 'ram-1', ram_type: 'DDR5' };
const storage = { id: 'storage-1', interface: 'SATA', form_factor: '2.5 inch' };
const psu = { id: 'psu-1', wattage_w: 1200 };
const caseItem = { id: 'case-1', supports_form_factors: ['ATX'], max_gpu_length_mm: 400 };

function resultFor(build, rule) {
  return evaluateBuild(build).checks.find((check) => check.rule === rule);
}

test('normaliserar chipset och chassiformat', () => {
  assert.equal(normalizeChipset('AMD B850'), 'B850');
  assert.equal(normalizeChipset('intel z890'), 'Z890');
  assert.equal(normalizeFormFactor('Micro-ATX'), 'MATX');
  assert.equal(normalizeFormFactor('Mini-ITX'), 'ITX');
});

test('markerar socket-konflikt', () => {
  const check = resultFor({ cpu, motherboard: { ...motherboard, socket: 'LGA1851' } }, 'BR-01');
  assert.equal(check.status, 'fail');
});

test('markerar chipset-konflikt', () => {
  const check = resultFor({ cpu, motherboard: { ...motherboard, chipset: 'X870' } }, 'BR-02');
  assert.equal(check.status, 'fail');
});

test('godkänner samma RAM-typ', () => {
  const check = resultFor({ motherboard, ram }, 'BR-03');
  assert.equal(check.status, 'pass');
});

test('kräver strikt högre PSU-effekt', () => {
  const check = resultFor({ cpu, gpu, psu: { ...psu, wattage_w: 1170 } }, 'BR-04');
  assert.equal(check.status, 'fail');
  assert.equal(check.requiredWatts, 1170);
});

test('markerar fel chassistöd och för långt grafikkort', () => {
  assert.equal(resultFor({ motherboard, case: { ...caseItem, supports_form_factors: ['ITX'] } }, 'BR-05').status, 'fail');
  assert.equal(resultFor({ gpu, case: { ...caseItem, max_gpu_length_mm: 341 } }, 'BR-06').status, 'fail');
});

test('markerar lagring utan komplett anslutningsdata som ej verifierad', () => {
  assert.equal(resultFor({ motherboard, storage }, 'BR-07').status, 'unverified');
});

test('blockerar ett ofullständigt bygge', () => {
  const result = evaluateBuild({ cpu });
  assert.equal(result.overall, 'incomplete');
  assert.equal(result.canCheckout, false);
});

test('godkänner komplett bygge endast när alla kontroller passerar', () => {
  const result = evaluateBuild({ cpu, gpu, motherboard, ram, psu, case: caseItem });
  assert.equal(result.overall, 'incomplete');
  assert.equal(result.canCheckout, false);
});
