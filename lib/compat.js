'use strict';
// Fullständighets- och kompatibilitetskontroll (KR-006 – KR-018, KR-051).
// Samma funktion används av API:t för bygglistan och vid beställning (KR-052).
const { CATEGORIES } = require('./catalog');

const MAX_STORAGE = 4; // Beslut B01: exakt en del per kategori, utom lagring (1–4 enheter) och minne (flera kit).
const MAX_RAM_KITS = 4; // övre gräns för antal minneskit; moderkortets RAM-platser avgör det verkliga taket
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
// Katalogregel: "Case form_factor must accept motherboard form_factor (ATX > mATX > ITX)".
const FORM_RANK = { ITX: 1, mATX: 2, ATX: 3, 'E-ATX': 4 };
function caseAccepts(pcCase, mbForm) {
  const f = normFormFactor(mbForm);
  if ((pcCase.supports_form_factors || []).map(normFormFactor).includes(f)) return true;
  const caseRank = FORM_RANK[normFormFactor(pcCase.form_factor)];
  return caseRank != null && FORM_RANK[f] != null && FORM_RANK[f] <= caseRank;
}
function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function nvmeGen(iface) {
  const m = /NVMe\s+Gen(\d)/i.exec(iface || '');
  return m ? Number(m[1]) : null;
}
/** Antal moduler i ett kit, t.ex. "2x16GB" → 2. */
function kitModules(ram) {
  const m = /^(\d+)\s*x/i.exec((ram && ram.kit) || '');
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
  const build = { storage: [], ram_count: 1 };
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
  if (input.ram_count != null) {
    const n = input.ram_count;
    if (!Number.isInteger(n) || n < 1 || n > MAX_RAM_KITS) errors.push(`Antal minneskit måste vara ett heltal mellan 1 och ${MAX_RAM_KITS}.`);
    else build.ram_count = n;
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
  // Minnesplatser: antal kit × moduler per kit får inte överstiga moderkortets RAM-platser.
  if (ram && mb) {
    const per = kitModules(ram);
    const count = build.ram_count;
    if (per == null || !isNum(mb.ram_slots)) cannot('ram_slots', [ram, mb], 'Antal minnesmoduler eller RAM-platser saknas i katalogdata.');
    else if (per * count > mb.ram_slots)
      conflict('ram_slots', [ram, mb], `${count} kit à ${per} moduler (${per * count} st) får inte plats – moderkortet har ${mb.ram_slots} RAM-platser.`);
    else if (isNum(mb.ram_max_gb) && isNum(ram.capacity_gb) && ram.capacity_gb * count > mb.ram_max_gb)
      conflict('ram_slots', [ram, mb], `${ram.capacity_gb * count} GB minne överstiger moderkortets maxgräns på ${mb.ram_max_gb} GB.`);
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
    if ((!Array.isArray(pcCase.supports_form_factors) && !pcCase.form_factor) || !mb.form_factor)
      cannot('form_factor', [pcCase, mb], 'Formatuppgifter saknas i katalogdata.');
    else if (!caseAccepts(pcCase, mb.form_factor))
      conflict(
        'form_factor',
        [pcCase, mb],
        `Chassit (${normFormFactor(pcCase.form_factor)}) rymmer inte moderkortets format ${normFormFactor(mb.form_factor)}. Ordningen är ATX > mATX > ITX.`
      );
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
  // KR-013 Lagring – katalogregel: "Storage interface (NVMe Gen5 / Gen4 / SATA) must match a free motherboard slot".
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
          conflict('storage', [mb, s], `${s.model} är NVMe Gen${nvmeGen(s.interface)} men moderkortets M.2-platser är ${mb.pcie_gen}. Gränssnittet måste matcha en ledig plats.`);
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
      ram_count: build.ram_count,
    },
    total_ore: Object.entries(parts)
      .flatMap(([key, v]) =>
        (Array.isArray(v) ? v : v ? [v] : []).map((p) => (isNum(p.purchase_price_ore) ? p.purchase_price_ore : 0) * (key === 'ram' ? build.ram_count : 1))
      )
      .reduce((sum, x) => sum + x, 0),
  };
}

// ---------------------------------------------------------------------------
// Hjälp för bygglistan: utgråning, förslag vid konflikt och slumpat bygge.
// Allt bygger på checkBuild så att reglerna bara finns på ett ställe.

/** Bygget med `id` insatt i sin kategori. Lagring läggs till, eller ersätter `replaceId`. */
function withPart(build, cat, id, replaceId) {
  const b = { ...build, storage: build.storage.slice() };
  if (cat === 'storage') {
    if (replaceId) b.storage = b.storage.map((x) => (x === replaceId ? id : x));
    else b.storage.push(id);
  } else b[cat] = id;
  return b;
}
function lessThan(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

const SATA_REASON =
  'SATA-enheter kan inte godkännas: katalogen saknar uppgift om moderkortens SATA-anslutningar, så regeln om ledig plats kan inte kontrolleras. Välj en NVMe-enhet.';

/**
 * Delar som inte passar med det som redan är valt i andra kategorier.
 * Returnerar { [id]: anledning } för varje del som skulle ge en konflikt om den valdes.
 */
function blockedOptions(catalog, input) {
  const { build } = normalizeBuild(input);
  const blocked = {};
  const baseUnknown = new Set(checkBuild(catalog, build).unknown.map((u) => u.reason));
  for (const { key } of CATEGORIES) {
    for (const c of catalog.components[key] || []) {
      if (key !== 'storage' && build[key] === c.id) continue;
      const b = withPart(build, key, c.id);
      if (b.storage.length > MAX_STORAGE) b.storage = b.storage.slice(-MAX_STORAGE);
      if (key === 'storage' && nvmeGen(c.interface) == null) {
        blocked[c.id] = SATA_REASON;
        continue;
      }
      const r = checkBuild(catalog, b);
      const own = [...r.conflicts, ...r.unknown.filter((u) => !baseUnknown.has(u.reason))].filter((k) => k.parts.includes(c.id));
      if (own.length) blocked[c.id] = own.map((k) => k.reason).join(' ');
    }
  }
  return blocked;
}

/**
 * Förslag på ersättare för delar i konflikt. För varje del i en konflikt söks en del i samma
 * kategori som minskar antalet konflikter utan att själv hamna i en. Färst kvarvarande
 * konflikter, sedan färst obedömbara kontroller, sedan närmast i pris.
 */
function suggestAlternatives(catalog, input, result) {
  const { build } = normalizeBuild(input);
  const before = result || checkBuild(catalog, build);
  const out = [];
  const seen = new Set();
  for (const k of before.conflicts) {
    for (const id of k.parts) {
      if (seen.has(id)) continue;
      seen.add(id);
      const cur = catalog.byId.get(id);
      if (!cur) continue;
      const cat = cur.category;
      let best = null;
      for (const cand of catalog.components[cat] || []) {
        if (cand.id === id) continue;
        const after = checkBuild(catalog, withPart(build, cat, cand.id, cat === 'storage' ? id : null));
        if (after.conflicts.length >= before.conflicts.length) continue;
        if (after.conflicts.some((x) => x.parts.includes(cand.id))) continue;
        const score = [after.conflicts.length, after.unknown.length, Math.abs((cand.purchase_price_ore || 0) - (cur.purchase_price_ore || 0))];
        if (!best || lessThan(score, best.score)) best = { score, cand };
      }
      if (best) out.push({ category: cat, replace: id, with: best.cand.id, resolves_all: best.score[0] === 0 });
    }
  }
  return out;
}

/** Slumpar fram ett komplett och godkänt bygge. `rng` kan bytas ut i tester. */
function randomBuild(catalog, rng = Math.random, attempts = 100) {
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const order = ['cpu', 'motherboard', 'ram', 'gpu', 'case', 'psu', 'storage'];
  for (let a = 0; a < attempts; a++) {
    let build = { storage: [], ram_count: 1 };
    let ok = true;
    for (const cat of order) {
      const options = (catalog.components[cat] || []).filter((c) => {
        const r = checkBuild(catalog, withPart(build, cat, c.id));
        return !r.conflicts.length && !r.unknown.some((u) => u.parts.includes(c.id));
      });
      if (!options.length) {
        ok = false;
        break;
      }
      build = withPart(build, cat, pick(options).id);
    }
    if (!ok) continue;
    // Ibland två minneskit, om moderkortet har plats.
    const mb = catalog.byId.get(build.motherboard);
    const ram = catalog.byId.get(build.ram);
    if (rng() < 0.3 && mb && ram && kitModules(ram) * 2 <= mb.ram_slots) build.ram_count = 2;
    const r = checkBuild(catalog, build);
    if (r.approved) return r.build;
  }
  return null;
}

module.exports = {
  checkBuild,
  normalizeBuild,
  normFormFactor,
  normChipset,
  blockedOptions,
  suggestAlternatives,
  randomBuild,
  kitModules,
  MAX_STORAGE,
  MAX_RAM_KITS,
};
