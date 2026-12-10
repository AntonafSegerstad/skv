import { categories } from './catalog.mjs';

const normalize = value => typeof value === 'string' ? value.trim().toUpperCase() || undefined : undefined;
const chipset = value => normalize(value)?.replace(/^(AMD|INTEL)\s+/, '');
const form = value => {
  const formatted = normalize(value);
  return ({ 'MICRO-ATX': 'MATX', 'MINI-ITX': 'ITX' })[formatted] ?? formatted;
};
const number = value => Number.isFinite(value) && value >= 0 ? value : undefined;

function compare(values, predicate, failure, missing) {
  if (values.some(value => value === undefined)) return { status: 'unverified', message: missing };
  return predicate(...values) ? { status: 'passed' } : { status: 'conflict', message: failure };
}

function storageMatch(drive, connection) {
  const protocol = normalize(drive.interface)?.match(/^(NVME|SATA)\b/)?.[1];
  const size = normalize(drive.form_factor)?.match(/^M\.2\s+(\d+)$/)?.[1];
  if (connection.available === false || (protocol && protocol !== normalize(connection.interface))) return 'conflict';
  if (protocol === 'NVME' && size && connection.m2_sizes && !connection.m2_sizes.includes(size)) return 'conflict';
  if (connection.available !== true || !protocol || (protocol === 'NVME' && (!size || !connection.m2_sizes))) {
    return 'unverified';
  }
  return 'passed';
}

function canAssignPorts(matches, allowUnverified) {
  const assigned = new Map();
  function assign(driveIndex, visited) {
    return matches[driveIndex].some((status, portIndex) => {
      if (visited.has(portIndex) || status === 'conflict' || (!allowUnverified && status !== 'passed')) return false;
      visited.add(portIndex);
      if (assigned.has(portIndex) && !assign(assigned.get(portIndex), visited)) return false;
      assigned.set(portIndex, driveIndex);
      return true;
    });
  }
  return matches.every((_, driveIndex) => assign(driveIndex, new Set()));
}

function storageCheck(board, drives) {
  const unknown = message => ({ status: 'unverified', message });
  if (!Array.isArray(board.storage_connections)) {
    return unknown('Moderkortets anslutningar och gränssnittsstöd behöver verifieras.');
  }
  const matches = drives.map(drive => board.storage_connections.map(connection => storageMatch(drive, connection)));
  if (canAssignPorts(matches, false)) return { status: 'passed' };
  if (canAssignPorts(matches, true)) return unknown('En eller flera lagringsanslutningars tillgänglighet, gränssnitt eller formatstöd behöver verifieras.');
  return { status: 'conflict', message: 'Moderkortet har inte tillräckligt med lediga anslutningar med rätt gränssnitt och format för de valda lagringsenheterna.' };
}

export function memoryUsage(kit, quantity) {
  const count = Number(normalize(kit.kit)?.match(/^([1-9]\d*)\s*[X×]\s*\d+(?:[.,]\d+)?\s*GB$/)?.[1]);
  return {
    slots: Number.isSafeInteger(count * quantity) && count > 0 ? count * quantity : undefined,
    capacity: number(kit.capacity_gb) === undefined ? undefined : number(kit.capacity_gb * quantity),
  };
}

export function assess(build) {
  const drives = build.storage?.filter(Boolean);
  const parts = { ...build, storage: drives?.length ? drives : undefined };
  const checks = [];
  const check = (rule, related, evaluate) => {
    if (related.every(category => parts[category])) {
      checks.push({ rule, categories: related, ...evaluate(...related.map(category => parts[category])) });
    }
  };
  const equal = (first, second) => first === second;
  const includes = (list, value) => list.includes(value);
  const supported = (values, transform) => {
    if (!Array.isArray(values)) return undefined;
    const mapped = values.map(transform);
    return mapped.every(Boolean) ? mapped : undefined;
  };
  check('BR-01', ['cpu', 'motherboard'], (cpu, board) =>
    compare([normalize(cpu.socket), normalize(board.socket)], equal,
      'Processorn och moderkortet har olika socklar.', 'Uppgift om processorsockel eller moderkortssockel saknas.'));
  check('BR-02', ['cpu', 'motherboard'], (cpu, board) =>
    compare([supported(cpu.supported_chipsets, chipset), chipset(board.chipset)], includes,
      'Processorn stöder inte moderkortets chipset.', 'Uppgift om moderkortets chipset eller processorns chipsetstöd saknas.'));
  check('BR-03', ['motherboard', 'ram'], (board, ram) =>
    compare([normalize(board.ram_type), normalize(ram.ram_type)], equal,
      'Minnet och moderkortet använder olika minnestyper.', 'Uppgift om minnestyp saknas.'));
  check('BR-04', ['cpu', 'gpu', 'psu'], (cpu, gpu, psu) => {
    const cpuPower = number(cpu.tdp_w);
    const gpuPower = number(gpu.tgp_w);
    const threshold = cpuPower === undefined || gpuPower === undefined ? undefined : (cpuPower + gpuPower + 150) * 6 / 5;
    return compare([number(psu.wattage_w), threshold], (power, minimum) => power > minimum,
      'Nätaggregatets effekt måste överstiga ' + threshold + ' W.', 'Effektuppgift för processor, grafikkort eller nätaggregat saknas.');
  });
  check('BR-05', ['motherboard', 'case'], (board, enclosure) =>
    compare([supported(enclosure.supports_form_factors, form), form(board.form_factor)], includes,
      'Chassit stöder inte moderkortets format.', 'Uppgift om moderkortets format eller chassits formatstöd saknas.'));
  check('BR-06', ['gpu', 'case'], (gpu, enclosure) =>
    compare([number(enclosure.max_gpu_length_mm), number(gpu.length_mm)], (clearance, length) => clearance > length,
      'Chassits utrymme måste vara större än grafikkortets längd.', 'Uppgift om grafikkortets längd eller chassits utrymme saknas.'));
  check('BR-07', ['motherboard', 'storage'], storageCheck);
  check('BR-13', ['motherboard', 'ram'], (board, kit) => {
    if (!Number.isSafeInteger(build.ramQuantity) || build.ramQuantity < 1) {
      return { status: 'conflict', message: 'Välj ett helt antal minneskit, minst ett.' };
    }
    const usage = memoryUsage(kit, build.ramQuantity);
    const slots = number(board.ram_slots);
    return compare([usage.slots, slots], (required, available) => required <= available,
      'Minneskitten behöver ' + usage.slots + ' platser. Moderkortet har ' + slots + '.',
      'Uppgift om antal minnesmoduler eller minnesplatser saknas.');
  });
  check('BR-14', ['motherboard', 'ram'], (board, kit) => {
    const usage = memoryUsage(kit, build.ramQuantity);
    const capacity = number(board.ram_max_gb);
    return compare([usage.capacity, capacity], (required, maximum) => required <= maximum,
      'Minnets totala kapacitet är ' + usage.capacity + ' GB. Moderkortet stöder som mest ' + capacity + ' GB.',
      'Uppgift om total minneskapacitet saknas.');
  });

  const missing = Object.keys(categories).filter(category => !parts[category]);
  const ready = missing.length === 0 && checks.every(entry => entry.status === 'passed');
  const canConfirm = missing.length === 0 && checks.every(entry => entry.status !== 'conflict');
  return { checks, missing, ready, canConfirm };
}
