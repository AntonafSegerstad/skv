// D-14: grafikkort är valfritt när processorn har inbyggd grafik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, runRule } from '../../shared/rules.js';
import { evaluateBuild, trySelectPart, emptySelection } from '../../shared/build.js';
import * as f from './fixtures.js';

const run = (id, parts) => runRule(RULES.find((r) => r.id === id), parts);
const cpuIgpu = { ...f.cpuAM5, id: 't-cpu-igpu', integrated_graphics: true };
const cpuNoIgpu = { ...f.cpuAM5, id: 't-cpu-f', integrated_graphics: false };
const cpuUnknown = { ...f.cpuAM5, id: 't-cpu-unknown' }; // fältet saknas
const catalog = f.makeCatalog({ cpu: [cpuIgpu, cpuNoIgpu, cpuUnknown] });
const noGpu = (cpu) => ({ ...f.okSelection, cpu: cpu.id, gpu: null });

test('D-14: tomt bygge – grafikkort räknas inte som saknat', () => {
  assert.ok(!evaluateBuild(emptySelection(), catalog).missing.includes('gpu'));
});

test('D-14: bygge utan grafikkort med inbyggd grafik är komplett', () => {
  const ev = evaluateBuild(noGpu(cpuIgpu), catalog);
  assert.equal(ev.status, 'complete', ev.reasons.join(' '));
  assert.equal(ev.canAddToCart, true);
  assert.equal(ev.checks.find((c) => c.ruleId === 'display').status, 'ok');
  assert.equal(ev.checks.find((c) => c.ruleId === 'gpuLength').status, 'na');
});

test('D-14: processor utan inbyggd grafik kräver grafikkort – det anges som saknad del, inte konflikt', () => {
  const ev = evaluateBuild(noGpu(cpuNoIgpu), catalog);
  assert.equal(ev.status, 'incomplete');
  assert.deepEqual(ev.missing, ['gpu']);
  assert.ok(ev.reasons.some((r) => /inbyggd grafik/.test(r)));
  // processorn kan ändå väljas (blockeras inte)
  assert.equal(trySelectPart({ motherboard: f.mbAM5.id }, catalog, 'cpu', cpuNoIgpu.id).ok, true);
  // med grafikkort är bygget komplett
  assert.equal(evaluateBuild({ ...noGpu(cpuNoIgpu), gpu: f.gpu.id }, catalog).status, 'complete');
});

test('D-14/KR-018: okänt om processorn har inbyggd grafik utan grafikkort → kan inte bedömas', () => {
  const ev = evaluateBuild(noGpu(cpuUnknown), catalog);
  assert.equal(ev.status, 'unverifiable');
  assert.equal(ev.canAddToCart, false);
  assert.match(ev.checks.find((c) => c.ruleId === 'display').message, /integrated_graphics/);
});

test('KR-010/D-14: effektkravet utan grafikkort räknar 0 W för grafik', () => {
  const r = run('power', { cpu: cpuIgpu, psu: { ...f.psu850, wattage_w: 325 } });
  assert.equal(r.status, 'ok'); // 1,2 × (120 + 0 + 150) = 324
  assert.equal(run('power', { cpu: cpuIgpu, psu: { ...f.psu850, wattage_w: 324 } }).status, 'conflict');
  assert.match(r.message, /utan grafikkort/);
});
