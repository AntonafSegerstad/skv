'use strict';
// Fullständighets- och kompatibilitetskontroll (KR-006 – KR-018, KR-051).
// Samma funktion används av API:t för bygglistan och vid beställning (KR-052).
const { CATEGORIES } = require('./catalog');

const MAX_STORAGE = 4; // Beslut B01: exakt en del per kategori, utom lagring (1–4 enheter).
const PSU_MARGIN = 1.2; // KR-010
const SYSTEM_OVERHEAD_W = 150; // KR-010

const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));

// Katalogen skriver formfaktor och chipset på olika sätt i olika kategorier.
function normFormFactor(v) {
  if (!v) return v;
  const s = String(v).trim().toLowerCase().replace(/[\s_-]/g, '');
  if (s === 'microatx' || s === 'matx' || s === 'uatx') return 'mATX';
  if (s === 'miniitx' || s === 'itx') return 'ITX';
  if (s === 'atx') return 'ATX';
  if (s === 'eatx') return 'E-ATX';
  return String(v).trim();
}
function normChipset(v) {
  return v ? String(v).trim().replace(/^(AMD|Intel)\s+/i, '').toUpperCase() : v;
}
function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function nvmeGen(iface) {
  const m = /NVMe\s+Gen(\d)/i.exec(iface || '');
  return m ? Number(m[1]) : null;
}
function boardGen(pcie) {
  const m = /Gen(\d)/i.exec(pcie || '');
  return m ? Number(m[1]) : null;
}

/**
 * Normaliserar en bygglista från klient/API till { cpu, gpu, ..., storage: [] }.
 * Kastar inte; ogiltiga former rapporteras som fel.
 */
function normalizeBuild(input) {
  const errors = [];
  const build = { storage: [] };
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { build, errors: ['Bygglistan har fel format.'] };
  }
  for (const { key } of CATEGORIES) {
    const v = input[key];
    if (key === 'storage') {
      const arr = v == null ? [] : Array.isArray(v) ? v : [v];
      if (!arr.every((x) => typeof x === 'string')) errors.push('Lagring måste anges som en lista med ID:n.');
      build.storage = arr.filter((x) => typeof x === 'string');
      if (build.storage.length > MAX_STORAGE) errors.push(`Högst ${MAX_STORAGE} lagringsenheter kan väljas.`);
    } else if (v != null && v !== '') {
      if (typeof v !== 'string') errors.push(`${LABEL[key]} måste anges som ett ID.`);
      else build[key] = v;
    }
  }
  return { build, errors };
}

/**
 * Kontrollerar ett bygge mot katalogen.
 * status: 'ok' | 'incomplete' | 'conflict' | 'unknown' | 'invalid'
 */
function checkBuild(catalog, input) {
  const { build, errors } = normalizeBuild(input);
  const invalid = []; // okända ID:n eller ID i fel kategori (KR-051)
  const parts = {};
  for (const { key } of CATEGORIES) {
    const ids = key === 'storage' ? build.storage : build[key] ? [build[key]] : [];
    const found = [];
    for (const id of ids) {
      const c = catalog.byId.get(id);
      if (!c) invalid.push({ id, category: key, reason: `Okänt komponent-ID "${id}". Välj en giltig del i kategorin ${LABEL[key]}.` });
      else if (c.category !== key) invalid.push({ id, category: key, reason: `"${id}" är inte en del i kategorin ${LABEL[key]}.` });
      else found.push(c);
    }
    parts[key] = key === 'storage' ? found : found[0] || null;
  }

  const missing = CATEGORIES.filter(({ key }) => (key === 'storage' ? parts.storage.length === 0 : !parts[key])).map(
    ({ key, label }) => ({ category: key, label })
  );

  const conflicts = [];
  const unknown = [];
  const conflict = (rule, list, reason) => conflicts.push({ rule, parts: list.map((p) => p.id), reason });
  const cannot = (rule, list, reason) => unknown.push({ rule, parts: list.map((p) => p.id), reason });

  const { cpu, gpu, motherboard: mb, ram, psu } = parts;
  const pcCase = parts.case;

  // KR-007 Sockel
  if (cpu && mb) {
    if (!cpu.socket || !mb.socket) cannot('socket', [cpu, mb], 'Sockel saknas i katalogdata för processor eller moderkort.');
    else if (cpu.socket !== mb.socket)
      conflict('socket', [cpu, mb], `Processorns sockel ${cpu.socket} passar inte moderkortets sockel ${mb.socket}.`);
  }
  // KR-008 Chipset
  if (cpu && mb) {
    if (!Array.isArray(cpu.supported_chipsets) || !mb.chipset)
      cannot('chipset', [cpu, mb], 'Chipset-uppgifter saknas i katalogdata.');
    else if (!cpu.supported_chipsets.map(normChipset).includes(normChipset(mb.chipset)))
      conflict('chipset', [cpu, mb], `Processorn stöder inte moderkortets chipset ${normChipset(mb.chipset)}.`);
  }
  // KR-009 Minnestyp
  if (ram && mb) {
    if (!ram.ram_type || !mb.ram_type) cannot('ram_type', [ram, mb], 'Minnestyp saknas i katalogdata.');
    else if (ram.ram_type !== mb.ram_type)
      conflict('ram_type', [ram, mb], `Minnet är ${ram.ram_type} men moderkortet kräver ${mb.ram_type}.`);
  }
  // KR-010 Nätaggregat: effekt > 1,20 × (CPU + GPU + 150 W)
  if (psu && cpu && gpu) {
    if (!isNum(psu.wattage_w) || !isNum(cpu.tdp_w) || !isNum(gpu.tgp_w))
      cannot('psu', [psu, cpu, gpu], 'Effektuppgifter saknas i katalogdata.');
    else {
      const required = PSU_MARGIN * (cpu.tdp_w + gpu.tgp_w + SYSTEM_OVERHEAD_W);
      if (!(psu.wattage_w > required))
        conflict(
          'psu',
          [psu, cpu, gpu],
          `Nätaggregatet ger ${psu.wattage_w} W men måste överstiga ${Math.round(required)} W (1,20 × (${cpu.tdp_w} + ${gpu.tgp_w} + 150 W)).`
        );
    }
  }
  // KR-011 Chassi och moderkortets format
  if (pcCase && mb) {
    if (!Array.isArray(pcCase.supports_form_factors) || !mb.form_factor)
      cannot('form_factor', [pcCase, mb], 'Formatuppgifter saknas i katalogdata.');
    else if (!pcCase.supports_form_factors.map(normFormFactor).includes(normFormFactor(mb.form_factor)))
      conflict('form_factor', [pcCase, mb], `Chassit rymmer inte moderkortets format ${normFormFactor(mb.form_factor)}.`);
  }
  // KR-012 Grafikkortets längd (strikt större, B02)
  if (pcCase && gpu) {
    if (!isNum(pcCase.max_gpu_length_mm) || !isNum(gpu.length_mm))
      cannot('gpu_length', [pcCase, gpu], 'Längduppgifter saknas i katalogdata.');
    else if (!(pcCase.max_gpu_length_mm > gpu.length_mm))
      conflict(
        'gpu_length',
        [pcCase, gpu],
        `Grafikkortet är ${gpu.length_mm} mm men chassits gräns är ${pcCase.max_gpu_length_mm} mm (måste vara större).`
      );
  }
  // KR-013 Lagring – ledig anslutning med stöd för gränssnittet (B03: gissa inte)
  if (mb && parts.storage.length) {
    const nvme = parts.storage.filter((s) => nvmeGen(s.interface) != null);
    const other = parts.storage.filter((s) => nvmeGen(s.interface) == null);
    if (nvme.length) {
      if (!isNum(mb.m2_slots)) cannot('storage', [mb, ...nvme], 'Antal M.2-platser saknas för moderkortet.');
      else if (nvme.length > mb.m2_slots)
        conflict('storage', [mb, ...nvme], `Moderkortet har ${mb.m2_slots} M.2-platser men ${nvme.length} NVMe-enheter är valda.`);
      const bg = boardGen(mb.pcie_gen);
      for (const s of nvme) {
        if (bg == null) cannot('storage', [mb, s], 'Moderkortets PCIe-generation saknas i katalogdata.');
        else if (nvmeGen(s.interface) > bg)
          cannot(
            'storage',
            [mb, s],
            `${s.model} kräver NVMe Gen${nvmeGen(s.interface)} men moderkortet anges som ${mb.pcie_gen}. Katalogen saknar uppgift om varje M.2-plats, så stödet kan inte bedömas.`
          );
      }
    }
    for (const s of other) {
      if (/SATA/i.test(s.interface || ''))
        cannot('storage', [mb, s], `Katalogen saknar uppgift om moderkortets SATA-anslutningar. ${s.model} kan därför inte bedömas.`);
      else cannot('storage', [mb, s], `Okänt lagringsgränssnitt "${s.interface || 'saknas'}".`);
    }
  }

  let status = 'ok';
  if (errors.length || invalid.length) status = 'invalid';
  else if (conflicts.length) status = 'conflict';
  else if (missing.length) status = 'incomplete';
  else if (unknown.length) status = 'unknown';

  return {
    status,
    approved: status === 'ok',
    errors,
    invalid,
    missing,
    conflicts,
    unknown,
    build: {
      ...Object.fromEntries(CATEGORIES.filter((c) => c.key !== 'storage').map((c) => [c.key, parts[c.key] ? parts[c.key].id : null])),
      storage: parts.storage.map((s) => s.id),
    },
    total_ore: Object.values(parts)
      .flat()
      .filter(Boolean)
      .reduce((sum, p) => sum + (isNum(p.purchase_price_ore) ? p.purchase_price_ore : 0), 0),
  };
}

module.exports = { checkBuild, normalizeBuild, normFormFactor, normChipset, MAX_STORAGE };
