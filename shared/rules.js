// Kompatibilitetsregler KR-007–KR-013. Endast produkternas egenskaper används, aldrig ID:n.
// Resultat per regel: ok | conflict | unknown (kan inte bedömas) | pending (delar saknas).

import { productName, isMulti, isOptional } from './catalog.js';

export function normalizeChipset(v) {
  return String(v).trim().toUpperCase().replace(/^(AMD|INTEL)\s+/, '');
}

export function normalizeFormFactor(v) {
  const s = String(v).trim().toUpperCase().replace(/[\s_-]/g, '');
  if (s === 'MICROATX' || s === 'MATX' || s === 'µATX' || s === 'UATX') return 'MATX';
  if (s === 'MINIITX' || s === 'ITX') return 'ITX';
  return s;
}

const norm = (v) => String(v).trim().toUpperCase();
const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isStrArray = (v) => Array.isArray(v) && v.every(isStr);

/** D-12: antal minnesstickor i ett kit, t.ex. "2x16GB" → 2. null om formatet är okänt. */
export function kitSticks(ram) {
  const m = /^\s*(\d+)\s*x\s*\d+(?:[.,]\d+)?\s*GB\s*$/i.exec(typeof ram?.kit === 'string' ? ram.kit : '');
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

const uniq = (ids) => [...new Set(ids)];
const names = (list) => uniq(list.map(productName)).join(', ');

/** KR-010: kravet i watt. Heltalsräkning för att undvika flyttalsfel (×1,2 = ×12/10). */
export function requiredWattage(tdp, tgp) {
  return ((tdp + tgp + 150) * 12) / 10;
}

const LABEL = { cpu: 'Processorns', gpu: 'Grafikkortets', motherboard: 'Moderkortets', ram: 'Minnets', storage: 'Lagringens', psu: 'Nätaggregatets', case: 'Chassits' };

/** Ger "unknown"-resultat om något fält saknas/har fel typ. */
function requireFields(parts, specs) {
  const missing = [];
  for (const [cat, field, check] of specs) {
    if (!check(parts[cat]?.[field])) missing.push(`${LABEL[cat]} ${field} (${productName(parts[cat])})`);
  }
  return missing.length ? `Uppgift saknas eller är ogiltig: ${missing.join(', ')}.` : null;
}

export const RULES = [
  {
    id: 'socket', req: 'KR-007', label: 'Processorsockel', categories: ['cpu', 'motherboard'],
    evaluate({ cpu, motherboard: mb }) {
      const miss = requireFields({ cpu, motherboard: mb }, [['cpu', 'socket', isStr], ['motherboard', 'socket', isStr]]);
      if (miss) return { status: 'unknown', message: miss };
      return norm(cpu.socket) === norm(mb.socket)
        ? { status: 'ok', message: `Båda använder sockel ${cpu.socket}.` }
        : { status: 'conflict', message: `Processorn har sockel ${cpu.socket} men moderkortet har sockel ${mb.socket}.` };
    },
  },
  {
    id: 'chipset', req: 'KR-008', label: 'Chipset', categories: ['cpu', 'motherboard'],
    evaluate({ cpu, motherboard: mb }) {
      const miss = requireFields({ cpu, motherboard: mb }, [['cpu', 'supported_chipsets', isStrArray], ['motherboard', 'chipset', isStr]]);
      if (miss) return { status: 'unknown', message: miss };
      const chip = normalizeChipset(mb.chipset);
      return cpu.supported_chipsets.map(normalizeChipset).includes(chip)
        ? { status: 'ok', message: `Processorn stöder chipset ${chip}.` }
        : { status: 'conflict', message: `Processorn stöder inte moderkortets chipset ${chip} (stöder ${cpu.supported_chipsets.join(', ')}).` };
    },
  },
  {
    id: 'ramType', req: 'KR-009', label: 'Minnestyp', categories: ['motherboard', 'ram'],
    evaluate({ motherboard: mb, ram }) {
      const miss = requireFields({ motherboard: mb }, [['motherboard', 'ram_type', isStr]]) ?? ram.map((r) => requireFields({ ram: r }, [['ram', 'ram_type', isStr]])).find(Boolean);
      if (miss) return { status: 'unknown', message: miss };
      const wrong = ram.filter((r) => norm(r.ram_type) !== norm(mb.ram_type));
      return wrong.length === 0
        ? { status: 'ok', message: `Moderkort och minne använder ${mb.ram_type}.` }
        : { status: 'conflict', parts: uniq([mb.id, ...wrong.map((r) => r.id)]), message: `Moderkortet kräver ${mb.ram_type} men ${names(wrong)} är ${uniq(wrong.map((r) => r.ram_type)).join('/')}.` };
    },
  },
  {
    id: 'ramSlots', req: 'D-12', label: 'Minnesplatser', categories: ['motherboard', 'ram'],
    evaluate({ motherboard: mb, ram }) {
      if (!Number.isInteger(mb.ram_slots) || mb.ram_slots < 0) return { status: 'unknown', message: `Uppgift saknas eller är ogiltig: Moderkortets ram_slots (${productName(mb)}).` };
      const sticks = ram.map(kitSticks);
      if (sticks.includes(null)) return { status: 'unknown', message: `Antal stickor kan inte utläsas ur kit-uppgiften för ${names(ram.filter((r, i) => sticks[i] === null))}.` };
      const total = sticks.reduce((n, x) => n + x, 0);
      return total <= mb.ram_slots
        ? { status: 'ok', message: `${total} av ${mb.ram_slots} minnesplatser används.` }
        : { status: 'conflict', message: `Minnet består av ${total} stickor men moderkortet har bara ${mb.ram_slots} minnesplatser.` };
    },
  },
  {
    id: 'ramCapacity', req: 'D-12', label: 'Minnesmängd', categories: ['motherboard', 'ram'],
    evaluate({ motherboard: mb, ram }) {
      const miss = requireFields({ motherboard: mb }, [['motherboard', 'ram_max_gb', isNum]]) ?? ram.map((r) => requireFields({ ram: r }, [['ram', 'capacity_gb', isNum]])).find(Boolean);
      if (miss) return { status: 'unknown', message: miss };
      const total = ram.reduce((n, r) => n + r.capacity_gb, 0);
      return total <= mb.ram_max_gb
        ? { status: 'ok', message: `${total} GB minne, moderkortet klarar upp till ${mb.ram_max_gb} GB.` }
        : { status: 'conflict', message: `${total} GB minne är mer än moderkortets max ${mb.ram_max_gb} GB.` };
    },
  },
  {
    id: 'power', req: 'KR-010', label: 'Strömförsörjning', categories: ['cpu', 'psu'], optional: ['gpu'],
    evaluate({ cpu, gpu, psu }) {
      const specs = [['cpu', 'tdp_w', isNum], ['psu', 'wattage_w', isNum]];
      if (gpu) specs.push(['gpu', 'tgp_w', isNum]);
      const miss = requireFields({ cpu, gpu, psu }, specs);
      if (miss) return { status: 'unknown', message: miss };
      const tgp = gpu ? gpu.tgp_w : 0; // D-14: utan grafikkort
      const need = requiredWattage(cpu.tdp_w, tgp);
      const calc = `1,20 × (${cpu.tdp_w} + ${tgp} + 150) = ${need} W${gpu ? '' : ' (utan grafikkort)'}`;
      return psu.wattage_w > need
        ? { status: 'ok', message: `Nätaggregatet ger ${psu.wattage_w} W, kravet är mer än ${calc}.` }
        : { status: 'conflict', message: `Nätaggregatet är otillräckligt: ${psu.wattage_w} W, men kravet är mer än ${calc}.` };
    },
  },
  {
    // D-14: bildutgång – grafikkort eller processorns inbyggda grafik. Saknas båda blir grafikkortet en saknad del.
    id: 'display', req: 'D-14', label: 'Bildutgång', categories: ['cpu'], optional: ['gpu'],
    evaluate({ cpu, gpu }) {
      if (gpu) return { status: 'ok', message: `Grafikkortet ${productName(gpu)} ger bildutgång.` };
      if (cpu.integrated_graphics === true) return { status: 'ok', message: 'Inget grafikkort valt – processorns inbyggda grafik ger bildutgång.' };
      if (cpu.integrated_graphics === false) {
        return { status: 'pending', requires: 'gpu', message: `Grafikkort krävs eftersom ${productName(cpu)} saknar inbyggd grafik.` };
      }
      return { status: 'unknown', message: `Kan inte bedömas utan grafikkort: katalogen anger inte om ${productName(cpu)} har inbyggd grafik (integrated_graphics). Välj ett grafikkort.` };
    },
  },
  {
    id: 'formFactor', req: 'KR-011', label: 'Moderkortsformat', categories: ['motherboard', 'case'],
    evaluate({ motherboard: mb, case: cs }) {
      const miss = requireFields({ motherboard: mb, case: cs }, [['motherboard', 'form_factor', isStr], ['case', 'supports_form_factors', isStrArray]]);
      if (miss) return { status: 'unknown', message: miss };
      return cs.supports_form_factors.map(normalizeFormFactor).includes(normalizeFormFactor(mb.form_factor))
        ? { status: 'ok', message: `Chassit stöder ${mb.form_factor}.` }
        : { status: 'conflict', message: `Moderkortet är ${mb.form_factor} men chassit stöder bara ${cs.supports_form_factors.join(', ')}.` };
    },
  },
  {
    id: 'gpuLength', req: 'KR-012', label: 'Grafikkortets längd', categories: ['gpu', 'case'],
    evaluate({ gpu, case: cs }) {
      const miss = requireFields({ gpu, case: cs }, [['gpu', 'length_mm', isNum], ['case', 'max_gpu_length_mm', isNum]]);
      if (miss) return { status: 'unknown', message: miss };
      return cs.max_gpu_length_mm > gpu.length_mm
        ? { status: 'ok', message: `Grafikkortet (${gpu.length_mm} mm) ryms, chassit tar upp till ${cs.max_gpu_length_mm} mm.` }
        : { status: 'conflict', message: `Grafikkortet är ${gpu.length_mm} mm men chassit har bara ${cs.max_gpu_length_mm} mm utrymme.` };
    },
  },
  {
    id: 'storage', req: 'KR-013', label: 'Lagringsanslutning', categories: ['motherboard', 'storage'],
    evaluate({ motherboard: mb, storage }) {
      // D-04/D-12: NVMe-diskar ≤ m2_slots. SATA-diskar ≤ sata_ports (fältet saknas i nuvarande katalog).
      const kindOf = (d) => (isStr(d.interface) ? (d.interface.toUpperCase().includes('NVME') ? 'NVMe' : d.interface.toUpperCase().includes('SATA') ? 'SATA' : null) : null);
      const odd = storage.filter((d) => !kindOf(d));
      const conflicts = [];
      const unknowns = [];
      const oks = [];
      if (odd.length) unknowns.push(`Gränssnittet saknas eller är okänt för ${names(odd)}.`);
      for (const [kind, field, label] of [['NVMe', 'm2_slots', 'M.2-platser'], ['SATA', 'sata_ports', 'SATA-anslutningar']]) {
        const drives = storage.filter((d) => kindOf(d) === kind);
        if (!drives.length) continue;
        const n = mb[field];
        if (!(Number.isInteger(n) && n >= 0)) {
          unknowns.push(`Katalogen anger inte moderkortets ${label} (${field}) för ${kind}-lagring.`);
        } else if (drives.length > n) {
          conflicts.push({ ids: drives.map((d) => d.id), msg: n === 0 ? `Moderkortet saknar ${label} för ${kind}-lagring.` : `${drives.length} ${kind}-diskar men moderkortet har bara ${n} ${label}.` });
        } else {
          oks.push(`${drives.length} av ${n} ${label} används.`);
        }
      }
      if (conflicts.length) return { status: 'conflict', parts: uniq([mb.id, ...conflicts.flatMap((x) => x.ids)]), message: conflicts.map((x) => x.msg).join(' ') };
      if (unknowns.length) return { status: 'unknown', message: `Kan inte bedömas: ${unknowns.join(' ')}` };
      return { status: 'ok', message: `Moderkortet har plats för lagringen: ${oks.join(' ')}` };
    },
  },
];

/** Kör en regel. parts: { kategori: produkt | produkt[] (RAM/lagring) }. */
export function runRule(rule, input) {
  const parts = {};
  const all = [...rule.categories, ...(rule.optional ?? [])];
  for (const c of all) {
    const v = input[c];
    parts[c] = isMulti(c) ? (Array.isArray(v) ? v.filter(Boolean) : v ? [v] : []) : v ?? null;
  }
  const has = (c) => (Array.isArray(parts[c]) ? parts[c].length > 0 : Boolean(parts[c]));
  const present = all.filter(has);
  const base = { ruleId: rule.id, req: rule.req, label: rule.label, categories: all, parts: uniq(present.flatMap((c) => [].concat(parts[c]).map((p) => p.id))) };
  const absent = rule.categories.filter((c) => !has(c));
  // D-14: bara valfria kategorier saknas (t.ex. inget grafikkort) → kontrollen är inte aktuell
  if (absent.length && present.length && absent.every(isOptional)) {
    return { ...base, status: 'na', message: `Ej aktuell: inget ${absent.map((c) => (c === 'gpu' ? 'grafikkort' : c)).join(', ')} valt.` };
  }
  if (absent.length) {
    return { ...base, status: 'pending', message: 'Väntar på att alla berörda delar väljs.' };
  }
  try {
    return { ...base, ...rule.evaluate(parts) };
  } catch {
    return { ...base, status: 'unknown', message: 'Kontrollen kunde inte genomföras med de uppgifter som finns.' };
  }
}
