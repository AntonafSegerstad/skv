import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, runRule, normalizeChipset, normalizeFormFactor, requiredWattage } from '../../shared/rules.js';
import * as f from './fixtures.js';

const rule = (id) => RULES.find((r) => r.id === id);
const run = (id, parts) => runRule(rule(id), parts);

test('normalisering: chipset-prefix och formfaktor', () => {
  assert.equal(normalizeChipset('AMD B850'), 'B850');
  assert.equal(normalizeChipset(' intel z890 '), 'Z890');
  assert.equal(normalizeFormFactor('Micro-ATX'), normalizeFormFactor('mATX'));
  assert.equal(normalizeFormFactor('Mini-ITX'), normalizeFormFactor('ITX'));
  assert.notEqual(normalizeFormFactor('ATX'), normalizeFormFactor('mATX'));
});

test('KR-007: olika socklar ger konflikt, samma sockel godkänns', () => {
  const bad = run('socket', { cpu: f.cpuAM5, motherboard: f.mbIntel });
  assert.equal(bad.status, 'conflict');
  assert.deepEqual(bad.parts.sort(), [f.cpuAM5.id, f.mbIntel.id].sort());
  assert.match(bad.message, /AM5/);
  assert.match(bad.message, /LGA1851/);
  assert.equal(run('socket', { cpu: f.cpuAM5, motherboard: f.mbAM5 }).status, 'ok');
});

test('KR-008: chipset som saknas i supported_chipsets ger konflikt; AMD-prefix normaliseras', () => {
  assert.equal(run('chipset', { cpu: f.cpuAM5, motherboard: f.mbAM5 }).status, 'ok'); // "AMD B850" = "B850"
  const bad = run('chipset', { cpu: f.cpuAM5, motherboard: f.mbAM5A620 });
  assert.equal(bad.status, 'conflict');
  assert.match(bad.message, /A620A/);
});

test('KR-009: olika ram_type ger konflikt, samma typ godkänns', () => {
  assert.equal(run('ramType', { motherboard: f.mbAM5, ram: f.ramDDR5 }).status, 'ok');
  assert.equal(run('ramType', { motherboard: f.mbAM5, ram: f.ramDDR4 }).status, 'conflict');
});

test('KR-010: effektkrav 1,20 × (CPU + GPU + 150 W); 250 + 575 W kräver 1170 W, 850 W är otillräckligt', () => {
  assert.equal(requiredWattage(250, 575), 1170);
  const bad = run('power', { cpu: f.cpuIntel, gpu: f.gpuLong, psu: f.psu850 });
  assert.equal(bad.status, 'conflict');
  assert.match(bad.message, /1170/);
  assert.equal(run('power', { cpu: f.cpuIntel, gpu: f.gpuLong, psu: { ...f.psu850, wattage_w: 1170 } }).status, 'conflict', 'lika effekt ger konflikt');
  assert.equal(run('power', { cpu: f.cpuIntel, gpu: f.gpuLong, psu: { ...f.psu850, wattage_w: 1171 } }).status, 'ok');
});

test('KR-011: moderkortets format måste finnas i chassits supports_form_factors', () => {
  assert.equal(run('formFactor', { motherboard: f.mbAM5, case: f.caseItx }).status, 'conflict');
  assert.equal(run('formFactor', { motherboard: f.mbAM5Itx, case: f.caseItx }).status, 'ok');
  assert.equal(run('formFactor', { motherboard: f.mbAM5Matx, case: f.caseAtx }).status, 'ok');
});

test('KR-012: chassits max_gpu_length_mm måste vara strikt större än GPU-längden', () => {
  assert.equal(run('gpuLength', { gpu: f.gpuLong, case: f.case341 }).status, 'conflict');
  assert.equal(run('gpuLength', { gpu: { ...f.gpu, length_mm: 341 }, case: f.case341 }).status, 'conflict', 'lika längd ger konflikt');
  assert.equal(run('gpuLength', { gpu: { ...f.gpu, length_mm: 340.9 }, case: f.case341 }).status, 'ok');
});

test('KR-013/D-04: NVMe kräver m2_slots ≥ 1; SATA utan sata_ports kan inte bedömas', () => {
  assert.equal(run('storage', { motherboard: f.mbAM5, storage: f.nvme }).status, 'ok');
  assert.equal(run('storage', { motherboard: { ...f.mbAM5, m2_slots: 0 }, storage: f.nvme }).status, 'conflict');
  const unknown = run('storage', { motherboard: f.mbAM5, storage: f.sata });
  assert.equal(unknown.status, 'unknown');
  assert.match(unknown.message, /sata_ports/);
  assert.equal(run('storage', { motherboard: { ...f.mbAM5, sata_ports: 4 }, storage: f.sata }).status, 'ok');
  assert.equal(run('storage', { motherboard: { ...f.mbAM5, sata_ports: 0 }, storage: f.sata }).status, 'conflict');
  assert.equal(run('storage', { motherboard: f.mbAM5, storage: { ...f.nvme, interface: 'Okänd' } }).status, 'unknown');
});

test('KR-018: saknade kontrolluppgifter ger "unknown" och namnger uppgiften – inga värden hittas på', () => {
  const { tdp_w, ...cpuNoTdp } = f.cpuAM5;
  const r = run('power', { cpu: cpuNoTdp, gpu: f.gpu, psu: f.psu1000 });
  assert.equal(r.status, 'unknown');
  assert.match(r.message, /tdp_w/);
  const { socket, ...mbNoSocket } = f.mbAM5;
  assert.equal(run('socket', { cpu: f.cpuAM5, motherboard: mbNoSocket }).status, 'unknown');
  assert.equal(run('chipset', { cpu: { ...f.cpuAM5, supported_chipsets: 'B850' }, motherboard: f.mbAM5 }).status, 'unknown');
  assert.equal(run('gpuLength', { gpu: { ...f.gpu, length_mm: '300' }, case: f.caseAtx }).status, 'unknown');
});

test('regel utan alla delar valda väntar (pending)', () => {
  assert.equal(run('socket', { cpu: f.cpuAM5 }).status, 'pending');
});
