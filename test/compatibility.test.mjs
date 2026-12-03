import assert from 'node:assert/strict';
import { evaluateBuild } from '../public/compatibility.js';

const cpu = { id: 'cpu', socket: 'AM5', supported_chipsets: ['B650'], tdp_w: 65 };
const gpu = { id: 'gpu', length_mm: 300, tgp_w: 250 };
const motherboard = { id: 'mb', socket: 'AM5', chipset: 'AMD B650', ram_type: 'DDR5', form_factor: 'ATX' };
const ram = { id: 'ram', ram_type: 'DDR5' };
const psu = { id: 'psu', wattage_w: 1000 };
const casePart = { id: 'case', supports_form_factors: ['Micro-ATX', 'ATX'], max_gpu_length_mm: 350 };

function complete(storage = { id: 'storage', interface: 'SATA' }) {
  return { cpu, gpu, motherboard, ram, storage, psu, case: casePart };
}

{
  const result = evaluateBuild(complete());
  assert.equal(result.complete, true);
  assert.equal(result.canComplete, true);
  assert.ok(result.checks.some((check) => check.id === 'storage' && check.status === 'unknown'));
}

{
  const result = evaluateBuild({ ...complete(), motherboard: { ...motherboard, socket: 'LGA1851' } });
  assert.equal(result.canComplete, false);
  assert.ok(result.checks.some((check) => check.id === 'socket' && check.status === 'error'));
}

{
  const result = evaluateBuild({ ...complete(), psu: { ...psu, wattage_w: 500 } });
  assert.equal(result.canComplete, false);
  assert.ok(result.checks.some((check) => check.id === 'power' && check.status === 'error'));
}

console.log('Compatibility tests passed');
