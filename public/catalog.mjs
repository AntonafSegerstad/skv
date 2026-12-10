export const categories = {
  cpu: 'Processor', gpu: 'Grafikkort', motherboard: 'Moderkort', ram: 'Minne',
  storage: 'Lagring', psu: 'Nätaggregat', case: 'Chassi',
};

const isText = value => typeof value === 'string' && value.trim().length > 0;
const isNumber = value => Number.isFinite(value) && value >= 0;
const isList = value => Array.isArray(value) && value.every(isText);
const isConnection = value => value && ['NVMe', 'SATA'].includes(value.interface) &&
  (value.available == null || typeof value.available === 'boolean') &&
  (value.m2_sizes == null || isList(value.m2_sizes));

const fields = {
  cpu: { socket: isText, supported_chipsets: isList, ram_type: isText, tdp_w: isNumber },
  gpu: { length_mm: isNumber, tgp_w: isNumber },
  motherboard: { socket: isText, chipset: isText, ram_type: isText, form_factor: isText,
    ram_slots: isNumber, ram_max_gb: isNumber, m2_slots: isNumber, pcie_gen: isText,
    storage_connections: value => Array.isArray(value) && value.every(isConnection) },
  ram: { ram_type: isText, capacity_gb: isNumber, kit: isText },
  storage: { interface: isText, form_factor: isText, capacity_gb: isNumber },
  psu: { wattage_w: isNumber, form_factor: isText },
  case: { form_factor: isText, supports_form_factors: isList, max_gpu_length_mm: isNumber, max_cpu_cooler_mm: isNumber },
};

export function validateCatalog(catalog) {
  const ids = new Set();
  for (const category of Object.keys(categories)) {
    if (!Array.isArray(catalog?.[category])) throw new Error('Ogiltig katalogkategori');
    for (const part of catalog[category]) {
      if (!part || ![part.id, part.vendor, part.model].every(isText) || ids.has(part.id)) {
        throw new Error('Ogiltig produktidentitet');
      }
      ids.add(part.id);
      for (const [field, validate] of Object.entries({ ...fields[category], purchase_price_ore: isNumber })) {
        if (part[field] != null && !validate(part[field])) throw new Error('Ogiltig produktspecifikation');
      }
    }
  }
  return catalog;
}
