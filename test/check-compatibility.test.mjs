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
test('avvisar DDR4-RAM till DDR5-moderkort', () => {
  const build = structuredClone(validBuild); build[2].memoryType = 'DDR4';
  const result = checkCompatibility(build);
  assert.equal(result.status, 'Inkompatibelt');
  assert.equal(result.errors.length, 1);
});
test('avvisar grafikkort som överstiger chassits gräns med en millimeter', () => {
  const build = structuredClone(validBuild); build[3].lengthMm = 301;
  assert.equal(checkCompatibility(build).errors.length, 1);
});
test('kräver rätt effekt vid gränsvärdet', () => {
  const build = structuredClone(validBuild); build[5].watts = 599;
  assert.equal(checkCompatibility(build).status, 'Inkompatibelt');
  build[5].watts = 600;
  assert.equal(checkCompatibility(build).status, 'Kompatibelt');
});
test('kräver 602 W när beräkningen ger den gränsen', () => {
  const build = structuredClone(validBuild); build[3].tgpWatts = 251; build[5].watts = 601;
  assert.equal(checkCompatibility(build).status, 'Inkompatibelt');
  build[5].watts = 602;
  assert.equal(checkCompatibility(build).status, 'Kompatibelt');
});
test('visar två fel även när bygget saknar RAM', () => {
  const build = structuredClone(validBuild); build[3].lengthMm = 301; build[5].watts = 599;
  const result = checkCompatibility(build.filter((component) => component.category !== 'ram'));
  assert.equal(result.status, 'Ofullständigt');
  assert.equal(result.errors.length, 2);
});
test('avvisar två komponenter i samma kategori', () => assert.throws(() => validateSelectedIds(['cpu', 'cpu'], validBuild), /fler än en/));
