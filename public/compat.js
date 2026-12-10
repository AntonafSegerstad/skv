/*
 * Compatibility engine for the PC builder.
 * Implements the rules listed in parts.txt -> _meta.compatibility_rules, plus physical checks derived
 * from the part notes (SFX-only ITX cases, CPUs without integrated graphics) and capacity limits for
 * multiple memory kits and drives.
 *
 * A build maps category key -> part. Memory ("ram") and storage may hold several parts: pass an array
 * (a single part object is also accepted and treated as a one-element array).
 *
 * Works both in the browser (window.Compat) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  const CATEGORIES = [
    { key: 'cpu', label: 'Processor (CPU)' },
    { key: 'motherboard', label: 'Motherboard' },
    { key: 'ram', label: 'Memory (RAM)', multi: true },
    { key: 'gpu', label: 'Graphics card (GPU)' },
    { key: 'storage', label: 'Storage', multi: true },
    { key: 'psu', label: 'Power supply (PSU)' },
    { key: 'case', label: 'Case' },
  ];
  const MULTI = new Set(CATEGORIES.filter((c) => c.multi).map((c) => c.key));

  // Power draw estimate: CPU + GPU + 150 W for the rest of the system (motherboard, fans, one memory kit and
  // one drive), plus a little for every extra memory kit or drive.
  const SYSTEM_OVERHEAD_W = 150;
  const EXTRA_RAM_KIT_W = 10;
  const EXTRA_DRIVE_W = 8;
  // The PSU must cover the draw; we recommend this much extra headroom on top (not required).
  const PSU_RECOMMENDED_HEADROOM_W = 100;

  // parts.txt has no drive-bay data for cases. Unless a case defines "drive_bays_2_5", use these
  // conservative defaults so we never sell more 2.5-inch drives than the case can hold.
  const DEFAULT_25_BAYS = { ATX: 2, mATX: 2, ITX: 1 };
  // Upper bound on extra drives/kits per build, so the UI never offers silly quantities.
  const MAX_PER_CATEGORY = 8;

  // "AMD A620A" -> "A620A", "Intel Z890" -> "Z890"
  function normChipset(chipset) {
    return String(chipset || '').replace(/^(AMD|Intel)\s+/i, '').trim().toUpperCase();
  }

  // "Micro-ATX" -> "mATX", "Mini-ITX" -> "ITX"
  function normFormFactor(ff) {
    const s = String(ff || '').toLowerCase().replace(/[\s_-]/g, '');
    if (s === 'microatx' || s === 'matx') return 'mATX';
    if (s === 'miniitx' || s === 'itx') return 'ITX';
    if (s === 'atx') return 'ATX';
    return ff;
  }

  // Intel F / KF SKUs ship without integrated graphics.
  function cpuHasIntegratedGraphics(cpu) {
    if (!cpu) return true;
    if (/intel/i.test(cpu.vendor) && /\d+K?F$/i.test(cpu.model.trim())) return false;
    return true;
  }

  function sticksInKit(ram) {
    const m = /^(\d+)\s*x/i.exec(ram.kit || '');
    return m ? Number(m[1]) : 1;
  }

  const isNvme = (s) => /nvme/i.test(s.interface || '');
  const is25Inch = (s) => /2\.5/.test(s.form_factor || '');

  function storageGen(storage) {
    const m = /NVMe\s+Gen(\d)/i.exec(storage.interface || '');
    return m ? Number(m[1]) : null;
  }

  function boardGen(mb) {
    const m = /Gen(\d)/i.exec(mb.pcie_gen || '');
    return m ? Number(m[1]) : null;
  }

  function caseBays25(pcCase) {
    if (Number.isInteger(pcCase.drive_bays_2_5)) return pcCase.drive_bays_2_5;
    return DEFAULT_25_BAYS[normFormFactor(pcCase.form_factor)] ?? 1;
  }

  // Returns a copy where multi categories are always arrays and empty values are removed.
  function normalize(build) {
    const out = {};
    for (const c of CATEGORIES) {
      const v = build[c.key];
      if (c.multi) {
        const list = (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
        if (list.length) out[c.key] = list;
      } else if (v) {
        out[c.key] = v;
      }
    }
    return out;
  }

  // Flat list of every part in the build.
  const allParts = (build) => Object.values(normalize(build)).flat();

  // Breakdown of the estimated power draw in watts.
  function powerBreakdown(rawBuild) {
    const b = normalize(rawBuild);
    const cpu = b.cpu ? b.cpu.tdp_w : 0;
    const gpu = b.gpu ? b.gpu.tgp_w : 0;
    const extras = Math.max(0, (b.ram || []).length - 1) * EXTRA_RAM_KIT_W + Math.max(0, (b.storage || []).length - 1) * EXTRA_DRIVE_W;
    return { cpu, gpu, system: SYSTEM_OVERHEAD_W, extras, total: cpu + gpu + SYSTEM_OVERHEAD_W + extras };
  }

  // Minimum PSU wattage needed to power the chosen parts.
  const requiredPowerW = (build) => powerBreakdown(build).total;
  // Recommended PSU wattage: the requirement plus 100 W headroom.
  const recommendedPowerW = (build) => requiredPowerW(build) + PSU_RECOMMENDED_HEADROOM_W;

  // Slot / capacity usage for the UI. Totals are null when the limiting part is not chosen yet.
  function capacity(rawBuild) {
    const b = normalize(rawBuild);
    const ram = b.ram || [];
    const storage = b.storage || [];
    return {
      ramSlotsUsed: ram.reduce((s, k) => s + sticksInKit(k), 0),
      ramSlotsTotal: b.motherboard ? b.motherboard.ram_slots : null,
      ramGbUsed: ram.reduce((s, k) => s + k.capacity_gb, 0),
      ramGbMax: b.motherboard ? b.motherboard.ram_max_gb : null,
      m2Used: storage.filter(isNvme).length,
      m2Total: b.motherboard ? b.motherboard.m2_slots : null,
      bays25Used: storage.filter(is25Inch).length,
      bays25Total: b.case ? caseBays25(b.case) : null,
      storageGbTotal: storage.reduce((s, d) => s + d.capacity_gb, 0),
    };
  }

  /**
   * Checks a build.
   * Returns:
   *   errors:   incompatibilities (block checkout)  { message, parts: [categoryKeys] }
   *   missing:  required categories not yet chosen  { key, label, reason }
   *   notes:    advisories that do not block checkout { message, parts }
   *   complete: true when nothing is missing and there are no errors
   */
  function checkBuild(rawBuild) {
    const build = normalize(rawBuild);
    const errors = [];
    const notes = [];
    const { cpu, motherboard: mb, gpu, psu } = build;
    const ram = build.ram || [];
    const storage = build.storage || [];
    const pcCase = build.case;

    // CPU <-> motherboard
    if (cpu && mb) {
      if (cpu.socket !== mb.socket) {
        errors.push({
          message: `CPU socket ${cpu.socket} does not fit motherboard socket ${mb.socket}.`,
          parts: ['cpu', 'motherboard'],
        });
      } else {
        const supported = (cpu.supported_chipsets || []).map(normChipset);
        if (!supported.includes(normChipset(mb.chipset))) {
          errors.push({
            message: `Motherboard chipset ${normChipset(mb.chipset)} is not supported by ${cpu.model} (supports ${supported.join(', ')}).`,
            parts: ['cpu', 'motherboard'],
          });
        }
      }
    }

    // RAM <-> motherboard / CPU
    for (const kit of new Set(ram)) {
      if (mb && kit.ram_type !== mb.ram_type) {
        errors.push({ message: `RAM type ${kit.ram_type} does not match motherboard memory type ${mb.ram_type}.`, parts: ['ram', 'motherboard'] });
      }
      if (cpu && cpu.ram_type && kit.ram_type !== cpu.ram_type) {
        errors.push({ message: `RAM type ${kit.ram_type} is not supported by ${cpu.model} (${cpu.ram_type}).`, parts: ['ram', 'cpu'] });
      }
    }
    if (ram.length && mb) {
      const cap = capacity(build);
      if (cap.ramSlotsUsed > mb.ram_slots) {
        errors.push({
          message: `Your memory needs ${cap.ramSlotsUsed} slots but the motherboard only has ${mb.ram_slots}.`,
          parts: ['ram', 'motherboard'],
        });
      }
      if (mb.ram_max_gb && cap.ramGbUsed > mb.ram_max_gb) {
        errors.push({
          message: `Your memory totals ${cap.ramGbUsed} GB but the motherboard supports at most ${mb.ram_max_gb} GB.`,
          parts: ['ram', 'motherboard'],
        });
      }
    }
    if (new Set(ram.map((k) => k.id)).size > 1) {
      notes.push({
        message: 'You have chosen different memory kits. Mixed kits may not run at their rated speed; identical kits are the safest choice.',
        parts: ['ram'],
      });
    }

    // Storage <-> motherboard (M.2 slots) and case (2.5-inch bays)
    if (storage.length && mb) {
      const nvme = storage.filter(isNvme);
      if (nvme.length > (mb.m2_slots || 0)) {
        errors.push({
          message: mb.m2_slots
            ? `You have ${nvme.length} M.2 NVMe drives but the motherboard only has ${mb.m2_slots} M.2 slots.`
            : 'The motherboard has no M.2 slot for an NVMe drive.',
          parts: ['storage', 'motherboard'],
        });
      }
      const bg = boardGen(mb);
      for (const drive of new Set(nvme)) {
        const sg = storageGen(drive);
        if (sg && bg && sg > bg) {
          notes.push({
            message: `${drive.model} is a PCIe Gen${sg} drive; this motherboard is Gen${bg}, so the drive will work but run at Gen${bg} speed.`,
            parts: ['storage', 'motherboard'],
          });
        }
      }
    }
    if (storage.length && pcCase) {
      const used = storage.filter(is25Inch).length;
      const bays = caseBays25(pcCase);
      if (used > bays) {
        errors.push({
          message: `You have ${used} 2.5-inch drives but the ${pcCase.model} case has room for ${bays}.`,
          parts: ['storage', 'case'],
        });
      }
    }

    // Motherboard <-> case
    if (mb && pcCase) {
      const mbFF = normFormFactor(mb.form_factor);
      const supported = (pcCase.supports_form_factors || [pcCase.form_factor]).map(normFormFactor);
      if (!supported.includes(mbFF)) {
        errors.push({
          message: `Case ${pcCase.model} does not fit ${mbFF} motherboards (fits ${supported.join(', ')}).`,
          parts: ['motherboard', 'case'],
        });
      }
    }

    // GPU <-> case
    if (gpu && pcCase && pcCase.max_gpu_length_mm && gpu.length_mm >= pcCase.max_gpu_length_mm) {
      errors.push({
        message: `GPU is ${gpu.length_mm} mm long but the case only fits GPUs shorter than ${pcCase.max_gpu_length_mm} mm.`,
        parts: ['gpu', 'case'],
      });
    }

    // PSU <-> case (Mini-ITX cases in this catalog require an SFX/SFX-L power supply)
    if (psu && pcCase && normFormFactor(pcCase.form_factor) === 'ITX' && !/^SFX/i.test(psu.form_factor)) {
      errors.push({
        message: `Case ${pcCase.model} requires an SFX power supply; ${psu.model} is ${psu.form_factor}.`,
        parts: ['psu', 'case'],
      });
    }

    // PSU wattage: must power the parts (error); 100 W extra headroom is recommended (note only).
    if (psu && (cpu || gpu)) {
      const p = powerBreakdown(build);
      const recommended = p.total + PSU_RECOMMENDED_HEADROOM_W;
      const detail = `CPU ${p.cpu} W + GPU ${p.gpu} W + ${p.system} W system${p.extras ? ` + ${p.extras} W extra memory/drives` : ''}`;
      if (psu.wattage_w < p.total) {
        errors.push({
          message: `Power supply is too weak: ${psu.wattage_w} W, but these parts draw about ${p.total} W (${detail}).`,
          parts: ['psu', 'cpu', 'gpu', 'ram', 'storage'].filter((k) => build[k]),
        });
      } else if (psu.wattage_w < recommended) {
        notes.push({
          message: `Your ${psu.wattage_w} W power supply can power these parts (about ${p.total} W), but we recommend at least ${recommended} W ` +
            `so it has ${PSU_RECOMMENDED_HEADROOM_W} W to spare for power spikes and future upgrades.`,
          parts: ['psu'],
        });
      }
    }

    // Missing parts
    const missing = [];
    for (const c of CATEGORIES) {
      if (build[c.key]) continue;
      if (c.key === 'gpu') {
        if (cpu && !cpuHasIntegratedGraphics(cpu)) {
          missing.push({ ...c, reason: `${cpu.model} has no integrated graphics, so a graphics card is required.` });
        }
        continue; // GPU is optional when the CPU has integrated graphics
      }
      missing.push({ ...c, reason: null });
    }

    if (!gpu && cpu && cpuHasIntegratedGraphics(cpu)) {
      notes.push({
        message: `No graphics card selected - the build will use the integrated graphics of ${cpu.model}.`,
        parts: ['gpu'],
      });
    }

    return { errors, missing, notes, complete: errors.length === 0 && missing.length === 0 };
  }

  const api = {
    CATEGORIES,
    MULTI,
    MAX_PER_CATEGORY,
    DEFAULT_25_BAYS,
    checkBuild,
    capacity,
    normalize,
    allParts,
    requiredPowerW,
    recommendedPowerW,
    powerBreakdown,
    PSU_RECOMMENDED_HEADROOM_W,
    cpuHasIntegratedGraphics,
    normChipset,
    normFormFactor,
    sticksInKit,
    caseBays25,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Compat = api;
})(typeof window !== 'undefined' ? window : globalThis);
