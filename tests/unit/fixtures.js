// Minimala testprodukter. Egna ID:n för att visa att reglerna inte beror på katalogens ID:n.
export const cpuAM5 = { id: 't-cpu-am5', vendor: 'AMD', model: 'Test AM5', socket: 'AM5', supported_chipsets: ['X870E', 'B850', 'B650'], ram_type: 'DDR5', tdp_w: 120, purchase_price_ore: 100000 };
export const cpuIntel = { id: 't-cpu-1851', vendor: 'Intel', model: 'Test 1851', socket: 'LGA1851', supported_chipsets: ['Z890', 'B860'], ram_type: 'DDR5', tdp_w: 250, purchase_price_ore: 200000 };
export const mbAM5 = { id: 't-mb-am5', vendor: 'X', model: 'MB AM5', socket: 'AM5', chipset: 'AMD B850', form_factor: 'ATX', ram_type: 'DDR5', ram_slots: 4, ram_max_gb: 192, m2_slots: 3, purchase_price_ore: 150000 };
export const mbAM5A620 = { ...mbAM5, id: 't-mb-a620', chipset: 'AMD A620A' };
export const mbIntel = { id: 't-mb-1851', vendor: 'X', model: 'MB 1851', socket: 'LGA1851', chipset: 'Intel Z890', form_factor: 'ATX', ram_type: 'DDR5', ram_slots: 4, ram_max_gb: 256, m2_slots: 4, purchase_price_ore: 250000 };
export const mbAM5Itx = { ...mbAM5, id: 't-mb-itx', form_factor: 'Mini-ITX' };
export const mbAM5Matx = { ...mbAM5, id: 't-mb-matx', form_factor: 'Micro-ATX' };
export const ramDDR5 = { id: 't-ram', vendor: 'X', model: 'RAM', ram_type: 'DDR5', capacity_gb: 32, kit: '2x16GB', purchase_price_ore: 80000 };
export const ramDDR4 = { ...ramDDR5, id: 't-ram4', ram_type: 'DDR4' };
export const gpu = { id: 't-gpu', vendor: 'X', model: 'GPU', length_mm: 300, tgp_w: 300, purchase_price_ore: 500000 };
export const gpuLong = { ...gpu, id: 't-gpu-long', length_mm: 358, tgp_w: 575 };
export const nvme = { id: 't-nvme', vendor: 'X', model: 'NVMe', interface: 'NVMe Gen4 x4', form_factor: 'M.2 2280', capacity_gb: 1000, purchase_price_ore: 90000 };
export const sata = { id: 't-sata', vendor: 'X', model: 'SATA', interface: 'SATA III 6Gb/s', form_factor: '2.5-inch', capacity_gb: 1000, purchase_price_ore: 70000 };
export const psu1000 = { id: 't-psu1000', vendor: 'X', model: 'PSU 1000', wattage_w: 1000, form_factor: 'ATX 3.1', purchase_price_ore: 150000 };
export const psu850 = { ...psu1000, id: 't-psu850', wattage_w: 850 };
export const caseAtx = { id: 't-case', vendor: 'X', model: 'Case ATX', form_factor: 'ATX', supports_form_factors: ['ATX', 'mATX', 'ITX'], max_gpu_length_mm: 400, max_cpu_cooler_mm: 170, purchase_price_ore: 100000 };
export const caseItx = { ...caseAtx, id: 't-case-itx', form_factor: 'ITX', supports_form_factors: ['ITX'] };
export const case341 = { ...caseAtx, id: 't-case-341', max_gpu_length_mm: 341 };

export function makeCatalog(extra = {}) {
  const base = {
    cpu: [cpuAM5, cpuIntel], gpu: [gpu, gpuLong], motherboard: [mbAM5, mbAM5A620, mbIntel, mbAM5Itx, mbAM5Matx],
    ram: [ramDDR5, ramDDR4], storage: [nvme, sata], psu: [psu1000, psu850], case: [caseAtx, caseItx, case341],
  };
  for (const [k, v] of Object.entries(extra)) base[k] = [...base[k], ...v];
  return { meta: {}, categories: base };
}

export const okSelection = {
  cpu: cpuAM5.id, gpu: gpu.id, motherboard: mbAM5.id, ram: ramDDR5.id, storage: nvme.id, psu: psu1000.id, case: caseAtx.id,
};
