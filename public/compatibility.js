const REQUIRED = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case'];
function normalise(value = '') { return String(value).toUpperCase().replace(/^(AMD|INTEL)\s+/, '').replace(/MICRO-?ATX/g, 'MATX').replace(/MINI-?ITX/g, 'ITX').replace(/[^A-Z0-9]/g, ''); }
function check(id, status, message) { return { id, status, message }; }
export function evaluateBuild(build) {
  const missing = REQUIRED.filter((category) => !build[category]); const checks = [];
  const { cpu, gpu, motherboard, ram, storage, psu, case: computerCase } = build;
  if (cpu && motherboard) {
    checks.push(cpu.socket && motherboard.socket && normalise(cpu.socket) === normalise(motherboard.socket) ? check('socket', 'ok', 'Processor och moderkort har samma socket.') : check('socket', 'error', 'Processor och moderkort har olika socket.'));
    const supported = cpu.supported_chipsets;
    checks.push(Array.isArray(supported) && motherboard.chipset ? (supported.some((item) => normalise(item) === normalise(motherboard.chipset)) ? check('chipset', 'ok', 'Chipset stöds av processorn.') : check('chipset', 'error', 'Moderkortets chipset stöds inte av processorn.')) : check('chipset', 'unknown', 'Chipset kan inte verifieras.'));
  }
  if (motherboard && ram) checks.push(motherboard.ram_type && ram.ram_type && normalise(motherboard.ram_type) === normalise(ram.ram_type) ? check('ram', 'ok', 'Minnestypen passar moderkortet.') : check('ram', 'error', 'Minnestypen passar inte moderkortet.'));
  if (cpu && gpu && psu) { const requiredWatts = (Number(cpu.tdp_w) + Number(gpu.tgp_w) + 150) * 1.2; checks.push(Number.isFinite(requiredWatts) && Number.isFinite(Number(psu.wattage_w)) ? (Number(psu.wattage_w) > requiredWatts ? check('power', 'ok', `Nätaggregatet klarar kravet på mer än ${Math.ceil(requiredWatts)} W.`) : check('power', 'error', `Nätaggregatet måste vara större än ${Math.ceil(requiredWatts)} W.`)) : check('power', 'unknown', 'Effektkravet kan inte verifieras.')); }
  if (motherboard && computerCase) { const supports = computerCase.supports_form_factors; checks.push(Array.isArray(supports) && motherboard.form_factor ? (supports.some((item) => normalise(item) === normalise(motherboard.form_factor)) ? check('form-factor', 'ok', 'Moderkortet får plats i chassit.') : check('form-factor', 'error', 'Moderkortet får inte plats i chassit.')) : check('form-factor', 'unknown', 'Chassits moderkortsstöd kan inte verifieras.')); }
  if (gpu && computerCase) checks.push(Number.isFinite(Number(gpu.length_mm)) && Number.isFinite(Number(computerCase.max_gpu_length_mm)) ? (Number(computerCase.max_gpu_length_mm) > Number(gpu.length_mm) ? check('gpu-size', 'ok', 'Grafikkortet får plats i chassit.') : check('gpu-size', 'error', 'Grafikkortet är för långt för chassit.')) : check('gpu-size', 'unknown', 'Grafikkortets utrymme kan inte verifieras.'));
  if (storage && motherboard) checks.push(check('storage', 'unknown', 'Lagringsanslutningen är okänd i katalogen. Kontrollera den före köp.'));
  const complete = missing.length === 0; const hasErrors = checks.some((item) => item.status === 'error');
  return { missing, checks, complete, canComplete: complete && !hasErrors };
}
