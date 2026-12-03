export const REQUIRED_CATEGORIES = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case'];

export function normalizeChipset(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/^(AMD|INTEL)\s+/, '');
}

export function normalizeFormFactor(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/MICRO[- ]?ATX|M-?ATX/g, 'MATX')
    .replace(/MINI[- ]?ITX/g, 'ITX');
}

function check(rule, status, message, extra = {}) {
  return { rule, status, message, ...extra };
}

function pending(rule) {
  return check(rule, 'pending', 'Kontrollen väntar på fler val.');
}

function allValues(product, fields) {
  return product && fields.every((field) => product[field] !== undefined && product[field] !== null);
}

export function evaluateBuild(build = {}) {
  const { cpu, gpu, motherboard, ram, storage, psu, case: caseItem } = build;
  const checks = [];

  if (!cpu || !motherboard) checks.push(pending('BR-01'));
  else if (!allValues(cpu, ['socket']) || !allValues(motherboard, ['socket'])) checks.push(check('BR-01', 'unverified', 'Socketdata saknas.'));
  else checks.push(check('BR-01', cpu.socket === motherboard.socket ? 'pass' : 'fail', cpu.socket === motherboard.socket ? 'Processorn och moderkortet har samma socket.' : `Socket-konflikt: ${cpu.socket} och ${motherboard.socket}.`));

  if (!cpu || !motherboard) checks.push(pending('BR-02'));
  else if (!Array.isArray(cpu.supported_chipsets) || !motherboard.chipset) checks.push(check('BR-02', 'unverified', 'Chipsetdata saknas.'));
  else {
    const supported = cpu.supported_chipsets.map(normalizeChipset);
    const chipset = normalizeChipset(motherboard.chipset);
    checks.push(check('BR-02', supported.includes(chipset) ? 'pass' : 'fail', supported.includes(chipset) ? 'Processorn stöder moderkortets chipset.' : `Chipset-konflikt: processorn stöder inte ${motherboard.chipset}.`));
  }

  if (!motherboard || !ram) checks.push(pending('BR-03'));
  else if (!allValues(motherboard, ['ram_type']) || !allValues(ram, ['ram_type'])) checks.push(check('BR-03', 'unverified', 'Minnestyp saknas.'));
  else checks.push(check('BR-03', motherboard.ram_type === ram.ram_type ? 'pass' : 'fail', motherboard.ram_type === ram.ram_type ? 'Minnestypen passar.' : `Minnestyp-konflikt: ${motherboard.ram_type} och ${ram.ram_type}.`));

  if (!cpu || !gpu || !psu) checks.push(pending('BR-04'));
  else if (!allValues(cpu, ['tdp_w']) || !allValues(gpu, ['tgp_w']) || !allValues(psu, ['wattage_w'])) checks.push(check('BR-04', 'unverified', 'Effektdata saknas.'));
  else {
    const requiredWatts = (Number(cpu.tdp_w) + Number(gpu.tgp_w) + 150) * 1.2;
    const passes = Number(psu.wattage_w) > requiredWatts;
    checks.push(check('BR-04', passes ? 'pass' : 'fail', passes ? 'Nätaggregatets effekt räcker.' : `Nätaggregatet ger ${psu.wattage_w} W. Kravet är mer än ${requiredWatts} W.`, { requiredWatts }));
  }

  if (!motherboard || !caseItem) checks.push(pending('BR-05'));
  else if (!motherboard.form_factor || !Array.isArray(caseItem.supports_form_factors)) checks.push(check('BR-05', 'unverified', 'Chassidata saknas.'));
  else {
    const boardFormat = normalizeFormFactor(motherboard.form_factor);
    const supported = caseItem.supports_form_factors.map(normalizeFormFactor);
    checks.push(check('BR-05', supported.includes(boardFormat) ? 'pass' : 'fail', supported.includes(boardFormat) ? 'Moderkortet får plats i chassit.' : `Chassit stöder inte ${motherboard.form_factor}.`));
  }

  if (!gpu || !caseItem) checks.push(pending('BR-06'));
  else if (!allValues(gpu, ['length_mm']) || !allValues(caseItem, ['max_gpu_length_mm'])) checks.push(check('BR-06', 'unverified', 'Måttdata saknas.'));
  else checks.push(check('BR-06', Number(caseItem.max_gpu_length_mm) > Number(gpu.length_mm) ? 'pass' : 'fail', Number(caseItem.max_gpu_length_mm) > Number(gpu.length_mm) ? 'Grafikkortet får plats i chassit.' : `Grafikkortet är ${gpu.length_mm} mm. Chassit har ${caseItem.max_gpu_length_mm} mm utrymme.`));

  if (!motherboard || !storage) checks.push(pending('BR-07'));
  else checks.push(check('BR-07', 'unverified', 'Lagringsanslutningen kan inte verifieras eftersom katalogen saknar fullständig anslutningsdata.'));

  const missing = REQUIRED_CATEGORIES.filter((category) => !build[category]);
  const blocking = checks.some((item) => item.status === 'fail' || item.status === 'unverified');
  const overall = missing.length > 0 ? 'incomplete' : blocking ? 'blocked' : 'compatible';
  return {
    checks,
    missing,
    overall,
    canCheckout: overall === 'compatible'
  };
}
