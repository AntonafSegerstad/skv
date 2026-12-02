import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCompatibility, validateSelectedIds } from '../src/check-compatibility.mjs';

const validBuild = [
  { id: 'cpu', category: 'processor', socket: 'AM5', supportedChipsets: ['B650'], tdpWatts: 100 },
  { id: 'board', category: 'motherboard', socket: 'AM5', chipset: 'B650', memoryType: 'DDR5', formFactor: 'mATX', m2Slots: 1 },
  { id: 'ram', category: 'ram', memoryType: 'DDR5' }, { id: 'gpu', category: 'graphicsCard', lengthMm: 300, tgpWatts: 250 },
  { id: 'ssd', category: 'ssd', interface: 'NVMe' }, { id: 'psu', category: 'powerSupply', watts: 600 },
  { id: 'case', category: 'case', supportedFormFactors: ['Micro-ATX'], maxGpuLengthMm: 300 }
];
test('godkänner ett giltigt bygge vid exakta gränsvärden', () => assert.equal(checkCompatibility(validBuild).status, 'Kompatibelt'));
test('godkänner chipset när katalogen har AMD eller Intel som prefix', () => {
  const amdBuild = structuredClone(validBuild); amdBuild[1].chipset = 'AMD B650';
  const intelBuild = structuredClone(validBuild); intelBuild[0] = { ...intelBuild[0], socket: 'LGA1851', supportedChipsets: ['Z890'], supported_chipsets: ['Z890'] }; intelBuild[1] = { ...intelBuild[1], socket: 'LGA1851', chipset: 'Intel Z890' };
  assert.equal(checkCompatibility(amdBuild).errors.length, 0);
  assert.equal(checkCompatibility(intelBuild).errors.length, 0);
});
test('visar flera fel samtidigt', () => {
  const build = structuredClone(validBuild); build[3].lengthMm = 301; build[5].watts = 599;
  const result = checkCompatibility(build); assert.equal(result.status, 'Inkompatibelt'); assert.equal(result.errors.length, 2);
});
test('visar fel för valda delar även när bygget är ofullständigt', () => {
  const result = checkCompatibility([validBuild[3], { ...validBuild[6], maxGpuLengthMm: 299 }]);
  assert.equal(result.status, 'Ofullständigt'); assert.equal(result.errors.length, 1);
});
test('avvisar två komponenter i samma kategori', () => assert.throws(() => validateSelectedIds(['cpu', 'cpu'], validBuild), /fler än en/));
