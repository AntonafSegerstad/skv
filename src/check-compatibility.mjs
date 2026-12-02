const REQUIRED_CATEGORIES = ['processor', 'motherboard', 'ram', 'graphicsCard', 'ssd', 'powerSupply', 'case'];
const field = (component, ...names) => names.map((name) => component[name]).find((value) => value !== undefined && value !== null);
const number = (component, ...names) => Number(field(component, ...names));
const normalizeFormFactor = (value) => ({ 'micro-atx': 'matx', matx: 'matx', 'mini-itx': 'itx', itx: 'itx' })[String(value).toLowerCase()] || String(value).toLowerCase();
const normalizeChipset = (value) => String(value).trim().toUpperCase().replace(/^(AMD|INTEL)\s+/, '');

export function validateSelectedIds(ids, catalog) {
  if (!Array.isArray(ids)) throw new Error('Bygget saknar komponent-ID:n.');
  const components = ids.map((id) => catalog.find((component) => component.id === String(id)));
  if (components.some((component) => !component)) throw new Error('Bygget innehåller ett okänt komponent-ID.');
  const categories = new Set();
  for (const component of components) {
    if (!REQUIRED_CATEGORIES.includes(component.category)) throw new Error('Bygget innehåller en komponent i fel kategori.');
    if (categories.has(component.category)) throw new Error('Bygget innehåller fler än en komponent per kategori.');
    categories.add(component.category);
  }
  return components;
}

export function checkCompatibility(components) {
  const byCategory = Object.fromEntries(components.map((component) => [component.category, component]));
  const errors = [];
  const { processor, motherboard, ram, graphicsCard, ssd, powerSupply, case: computerCase } = byCategory;
  if (processor && motherboard) {
    const supported = field(processor, 'supportedChipsets', 'supported_chipsets', 'chipsets') || [];
    const motherboardChipset = normalizeChipset(field(motherboard, 'chipset'));
    if (field(processor, 'socket') !== field(motherboard, 'socket') || !supported.map(normalizeChipset).includes(motherboardChipset)) errors.push('Processor och moderkort har inte samma socket eller chipsetstöd.');
  }
  if (ram && motherboard && field(ram, 'memoryType', 'ram_type', 'type') !== field(motherboard, 'memoryType', 'ram_type', 'supportedMemoryType')) errors.push('RAM-minnet stöds inte av moderkortet.');
  if (motherboard && computerCase) {
    const formats = (field(computerCase, 'supportedFormFactors', 'supports_form_factors', 'formFactors') || []).map(normalizeFormFactor);
    if (!formats.includes(normalizeFormFactor(field(motherboard, 'formFactor', 'form_factor')))) errors.push('Chassit stöder inte moderkortets formfaktor.');
  }
  if (graphicsCard && computerCase && number(graphicsCard, 'lengthMm', 'length_mm', 'gpuLengthMm') > number(computerCase, 'maxGpuLengthMm', 'max_gpu_length_mm', 'maxGraphicsCardLengthMm')) errors.push('Grafikkortet är för långt för chassit.');
  if (processor && graphicsCard && powerSupply) {
    const required = Math.ceil((number(processor, 'tdpWatts', 'tdp_w', 'tdp') + number(graphicsCard, 'tgpWatts', 'tgp_w', 'tgp') + 150) * 1.2);
    if (number(powerSupply, 'watts', 'wattage_w', 'powerWatts') < required) errors.push(`Nätaggregatet behöver minst ${required} W.`);
  }
  if (ssd && motherboard && (!String(field(ssd, 'interface')).toUpperCase().startsWith('NVME') || number(motherboard, 'm2Slots', 'm2_slots', 'm2SlotCount') < 1)) errors.push('SSD:n kräver NVMe och minst en M.2-plats på moderkortet.');
  const missing = REQUIRED_CATEGORIES.filter((category) => !byCategory[category]);
  return { status: missing.length ? 'Ofullständigt' : errors.length ? 'Inkompatibelt' : 'Kompatibelt', missingCategories: missing, errors };
}
