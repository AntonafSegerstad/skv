import { categories, validateCatalog } from './catalog.mjs';
import { assess, memoryUsage } from './compatibility.mjs';
import { createShopView } from './shop.mjs';
import { navigate } from './navigation.mjs';

const byId = id => document.getElementById(id);
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const name = part => part.vendor + ' ' + part.model;
const selected = new Map();
const controls = new Map();
const pickerGroups = new Map([
  ['platform-pickers', ['cpu', 'motherboard', 'ram']],
  ['performance-pickers', ['gpu', 'storage']],
  ['enclosure-pickers', ['psu', 'case']],
]);
const extraStorage = new Map();
let nextDrive = 2;
let ramQuantity = 1;
let editingId;
let draftId;
let originalDraft;
let saving = false;
let catalog;
let health = 'loading';
let loading = false;
const canConfirm = result => health === 'ready' && result.canConfirm && result.invalid.length === 0;

const specifications = {
  cpu: [['socket', 'Sockel'], ['cores', 'Kärnor'], ['tdp_w', 'TDP', ' W'], ['supported_chipsets', 'Chipsetstöd']],
  gpu: [['vram_gb', 'Grafikminne', ' GB'], ['length_mm', 'Längd', ' mm'], ['tgp_w', 'TGP', ' W']],
  motherboard: [['socket', 'Sockel'], ['chipset', 'Chipset'], ['form_factor', 'Format'], ['ram_type', 'Minnestyp'],
    ['ram_slots', 'Minnesplatser'], ['m2_slots', 'M.2-platser']],
  ram: [['ram_type', 'Minnestyp'], ['capacity_gb', 'Kapacitet', ' GB'], ['kit', 'Moduler'], ['speed_mtps', 'Hastighet', ' MT/s']],
  storage: [['interface', 'Gränssnitt'], ['form_factor', 'Format'], ['capacity_gb', 'Kapacitet', ' GB']],
  psu: [['wattage_w', 'Effekt', ' W'], ['form_factor', 'Format'], ['efficiency', 'Effektivitetsklass']],
  case: [['supports_form_factors', 'Formatstöd'], ['max_gpu_length_mm', 'GPU-utrymme', ' mm']],
};

function showDetails(category, part, details) {
  details.replaceChildren();
  details.hidden = !part;
  if (!part) return;
  for (const [field, label, unit = ''] of [['vendor', 'Tillverkare'], ['model', 'Modell'], ...specifications[category]]) {
    const raw = part[field];
    const value = typeof raw === 'string' || typeof raw === 'number' ? raw :
      Array.isArray(raw) ? raw.join(', ') : 'Uppgift saknas';
    details.append(make('dt', label), make('dd', typeof raw === 'number' ? value + unit : value));
  }
}

const selectedPart = (category, key = category) =>
  catalog?.[category].find(part => part.id === selected.get(key));
const storageKeys = () => ['storage', ...extraStorage.keys()];
const allPickers = () => [...controls.values(), ...extraStorage.values()];

function currentBuild() {
  const build = Object.fromEntries(Object.keys(categories).map(category => [category, selectedPart(category)]));
  return { ...build, ramQuantity, storage: storageKeys().map(key => selectedPart('storage', key)) };
}

function assessSelection(build) {
  const invalid = allPickers().filter(picker => selected.has(picker.key) && !selectedPart(picker.category, picker.key));
  return { ...assess(build), invalid };
}

function conflictsFor(build, category) {
  return assess(build).checks.filter(check => check.status === 'conflict' && check.categories.includes(category));
}

function updateOptionAvailability(build) {
  const driveKeys = storageKeys();
  for (const { category, key, label: categoryLabel, select, options, explanations, explanationSummary, explanationList } of allPickers()) {
    const driveIndex = driveKeys.indexOf(key);
    const blocked = [];
    for (const part of catalog?.[category] ?? []) {
      const option = options.get(part.id);
      const candidate = driveIndex === -1 ? part : build.storage.with(driveIndex, part);
      const conflicts = conflictsFor({ ...build, [category]: candidate }, category);
      const reason = conflicts.map(check => check.message).join(' ');
      const label = name(part) + (reason ? ' – Inkompatibel' : '');
      if (option.text !== label) option.text = label;
      option.disabled = Boolean(reason) && part.id !== selected.get(key);
      if (option.disabled) {
        const explanation = make('li');
        explanation.append(make('strong', name(part)), ' – ' + reason);
        blocked.push(explanation);
      }
    }
    explanations.hidden = blocked.length === 0;
    explanationList.replaceChildren(...blocked);
    if (blocked.length) {
      explanationSummary.textContent = 'Spärrade alternativ för ' + categoryLabel.toLocaleLowerCase('sv-SE') +
        ' (' + blocked.length + ')';
      select.setAttribute('aria-describedby', 'compatibility-help ' + explanationSummary.id);
    } else {
      explanations.open = false;
      select.removeAttribute('aria-describedby');
    }
  }
}

function renderBuild() {
  const build = currentBuild();
  updateOptionAvailability(build);
  const result = assessSelection(build);
  const issues = result.checks.filter(check => check.status !== 'passed').map(check => {
    const prefix = check.status === 'conflict' ? 'Konflikt' : 'Kan inte bedömas';
    const affected = check.categories.map(category =>
      category === 'storage' ? build.storage.filter(Boolean).map(name).join(', ') : name(build[category]));
    return prefix + ': ' + affected.join(' / ') + '. ' + check.message;
  });
  if (result.invalid.length) issues.push('Valet finns inte längre i katalogen: ' + result.invalid.map(picker => picker.label).join(', ') + '.');

  let status = 'Ofullständigt bygge';
  if (result.checks.some(check => check.status === 'conflict')) status = 'Inkompatibelt bygge';
  else if (health !== 'ready' || issues.length) status = 'Bygget kan inte verifieras';
  else if (result.ready) status = 'Komplett kompatibelt bygge';

  const progress = (Object.keys(categories).length - result.missing.length) + ' av 7 kategorier valda';
  byId('progress').textContent = progress;
  byId('build-status').textContent = status;
  byId('issues').replaceChildren(...issues.map(issue => make('li', issue)));
  byId('issues').hidden = !issues.length;
  const confirmable = canConfirm(result);
  byId('finish').disabled = !confirmable || saving;
  byId('finish').textContent = editingId ? 'Spara ändringar' : 'Lägg i varukorg';
  byId('cancel-edit').hidden = !editingId;
  byId('finish-help').textContent = confirmable && !result.ready
    ? 'Bygget kan sparas med ej verifierad kompatibilitet. Kontrollera uppgifterna före köp.'
    : 'Kompletta byggen utan bekräftade konflikter kan läggas i varukorgen.';
  byId('confirmation').textContent = '';
  byId('show-cart').hidden = true;

  for (const picker of allPickers()) {
    const { category, key, summary, remove, details } = picker;
    const part = selectedPart(category, key);
    if (summary) {
      const products = category === 'storage' ? build.storage.filter(Boolean) : part ? [part] : [];
      const lines = products.map(product => make('span', category === 'ram' ? ramQuantity + ' × ' + name(product) : name(product)));
      summary.replaceChildren(...(lines.length ? lines : [selected.has(key) ? 'Välj en annan del' : 'Saknas']));
      remove.hidden = !selected.has(key);
    }
    showDetails(category, part, details);
  }
  const firstDrive = controls.get('storage');
  firstDrive.remove.setAttribute('aria-label', extraStorage.size ? 'Ta bort första lagringsenheten' : 'Ta bort lagring');
  addDrive.disabled = !build.storage.some(Boolean) || [...extraStorage.keys()].some(key => !selected.has(key));
  renderRamControls(build);
}

function populatePicker({ category, key, select, options }) {
  const parts = catalog[category];
  options.clear();
  select.replaceChildren(new Option(parts.length ? 'Välj komponent' : 'Inga delar', ''));
  for (const part of parts) {
    const option = new Option(name(part), part.id);
    options.set(part.id, option);
    select.add(option);
  }
  const id = selected.get(key);
  if (options.has(id)) select.value = id;
  select.disabled = !parts.length;
}

function createPicker(category, key, label, className) {
  const field = make('div', undefined, className);
  const caption = make('label', label);
  const select = make('select');
  const details = make('dl', undefined, 'details');
  const explanations = make('details', undefined, 'blocked-options');
  const explanationSummary = make('summary');
  const explanationList = make('ul');
  select.id = 'select-' + key;
  explanationSummary.id = 'blocked-' + key;
  explanations.hidden = true;
  explanations.append(explanationSummary, explanationList);
  caption.htmlFor = select.id;
  select.disabled = true;
  select.add(new Option('Välj komponent', ''));
  select.addEventListener('change', () => {
    draftId = undefined;
    if (select.value) selected.set(key, select.value);
    else {
      selected.delete(key);
      if (category === 'ram') ramQuantity = 1;
    }
    renderBuild();
  });
  field.append(caption, select, explanations, details);
  return { category, key, label, field, select, details, options: new Map(), explanations, explanationSummary, explanationList };
}

for (const [group, category] of [...pickerGroups].flatMap(([group, entries]) => entries.map(category => [group, category]))) {
  const label = categories[category];
  const picker = createPicker(category, category, label, 'component');
  const { field, select } = picker;
  byId(group).append(field);

  const row = make('li', undefined, 'build-row');
  const description = make('p');
  const summary = make('span');
  description.append(make('strong', label), summary);
  const remove = make('button', 'Ta bort');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Ta bort ' + label.toLocaleLowerCase('sv-SE'));
  remove.addEventListener('click', () => {
    draftId = undefined;
    selected.delete(category);
    if (category === 'ram') ramQuantity = 1;
    select.value = '';
    renderBuild();
    (select.disabled ? byId('reload') : select).focus();
  });
  row.append(description, remove);
  byId('build').append(row);
  controls.set(category, { ...picker, summary, remove });
}

function actionButton(label, handler) {
  const button = make('button', label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

const driveList = make('div');
function appendDrive(id) {
  const number = nextDrive++;
  const picker = createPicker('storage', 'drive-' + number, 'Lagringsenhet ' + number, 'extra-drive');
  const remove = actionButton('Ta bort lagringsenhet ' + number, () => {
    draftId = undefined;
    selected.delete(picker.key);
    extraStorage.delete(picker.key);
    picker.field.remove();
    renderBuild();
    (addDrive.disabled ? controls.get('storage').select : addDrive).focus();
  });
  picker.field.append(remove);
  extraStorage.set(picker.key, picker);
  if (id) selected.set(picker.key, id);
  populatePicker(picker);
  driveList.append(picker.field);
  return picker;
}

const addDrive = actionButton('Lägg till lagringsenhet', () => {
  const picker = appendDrive();
  renderBuild();
  picker.select.focus();
});
controls.get('storage').field.append(driveList, addDrive);

const memoryControls = make('div', undefined, 'quantity-controls');
const memoryCount = make('p');
memoryCount.setAttribute('role', 'status');
const memoryLimit = make('p');
memoryLimit.id = 'memory-limit';
const fewerKits = actionButton('Ta bort ett minneskit', () => changeRamQuantity(-1));
const moreKits = actionButton('Lägg till ett minneskit', () => changeRamQuantity(1));
memoryControls.append(memoryCount, fewerKits, moreKits, memoryLimit);
controls.get('ram').field.append(memoryControls);

function changeRamQuantity(change) {
  const candidate = ramQuantity + change;
  if (candidate < 1 || (change > 0 && conflictsFor({ ...currentBuild(), ramQuantity: candidate }, 'ram').length)) return;
  draftId = undefined;
  ramQuantity = candidate;
  renderBuild();
}

function renderRamControls(build) {
  memoryControls.hidden = !build.ram;
  if (!build.ram) return;
  const { slots, capacity } = memoryUsage(build.ram, ramQuantity);
  const availableSlots = build.motherboard?.ram_slots;
  const slotText = slots === undefined ? 'Antalet minnesplatser som behövs är okänt.' :
    availableSlots == null ? slots + ' minnesplatser behövs.' : slots + ' av ' + availableSlots + ' minnesplatser används.';
  memoryCount.textContent = slotText + (capacity === undefined ? '' : ' Totalt ' + capacity + ' GB.');
  const nextConflicts = conflictsFor({ ...build, ramQuantity: ramQuantity + 1 }, 'ram');
  fewerKits.setAttribute('aria-disabled', String(ramQuantity === 1));
  moreKits.setAttribute('aria-disabled', String(nextConflicts.length > 0));
  memoryLimit.textContent = nextConflicts.map(check => check.message).join(' ');
  if (nextConflicts.length) moreKits.setAttribute('aria-describedby', memoryLimit.id);
  else moreKits.removeAttribute('aria-describedby');
}

async function loadCatalog() {
  if (loading) return;
  loading = true;
  health = 'loading';
  byId('reload').setAttribute('aria-disabled', 'true');
  byId('catalog-status').textContent = 'Hämtar katalogen …';
  renderBuild();
  try {
    const request = { cache: 'no-store', signal: AbortSignal.timeout(10000) };
    const configuration = await fetch('/config.json', request);
    if (!configuration.ok) throw new Error();
    const { catalogUrl } = await configuration.json();
    if (typeof catalogUrl !== 'string' || !catalogUrl) throw new Error();
    const response = await fetch(catalogUrl, request);
    if (!response.ok) throw new Error();
    catalog = validateCatalog(await response.json());
    health = 'ready';
    allPickers().forEach(populatePicker);
    const count = Object.keys(categories).reduce((total, category) => total + catalog[category].length, 0);
    byId('catalog-status').textContent = count ? count + ' komponenter' : 'Inga delar.';
  } catch {
    health = 'error';
    byId('catalog-status').textContent = 'Katalogen kunde inte hämtas. Försök igen.';
  } finally {
    loading = false;
    byId('reload').removeAttribute('aria-disabled');
    renderBuild();
  }
}

byId('reload').addEventListener('click', loadCatalog);

function storedBuild() {
  return {
    ...Object.fromEntries(Object.keys(categories).map(category => [category, selected.get(category)])),
    ramQuantity,
    storage: storageKeys().map(key => selected.get(key)).filter(Boolean),
  };
}

function restoreBuild(build) {
  selected.clear();
  extraStorage.clear();
  driveList.replaceChildren();
  nextDrive = 2;
  ramQuantity = build.ramQuantity;
  for (const category of Object.keys(categories)) {
    const id = category === 'storage' ? build.storage[0] : build[category];
    if (id) selected.set(category, id);
    populatePicker(controls.get(category));
  }
  build.storage.slice(1).forEach(id => appendDrive(id));
  renderBuild();
}

const shop = createShopView(item => {
  if (health !== 'ready' || saving) return false;
  if (!editingId) originalDraft = { build: storedBuild(), id: draftId };
  editingId = item.id;
  restoreBuild(item.build);
  navigate('bygg');
  return true;
});

byId('cancel-edit').addEventListener('click', () => {
  if (saving || !originalDraft) return;
  const draft = originalDraft;
  editingId = undefined;
  originalDraft = undefined;
  draftId = draft.id;
  restoreBuild(draft.build);
  navigate('varukorg');
});

byId('finish').addEventListener('click', async () => {
  const result = assessSelection(currentBuild());
  if (!canConfirm(result) || saving) return;
  const editing = Boolean(editingId);
  const id = editingId ?? (draftId ??= crypto.randomUUID());
  saving = true;
  byId('finish').setAttribute('aria-disabled', 'true');
  byId('confirmation').textContent = 'Sparar bygget …';
  let message;
  let saved = false;
  try {
    await shop.save(id, storedBuild(), editing);
    saved = true;
    if (editing) {
      editingId = undefined;
      originalDraft = undefined;
      draftId = id;
    }
    message = editing ? 'Bygget uppdaterades i varukorgen.' : result.ready ? 'Bygget lades i varukorgen.' :
      'Bygget lades i varukorgen med ej verifierad kompatibilitet.';
  } catch (error) {
    message = error.status ? error.message : 'Bygget kunde inte sparas. Försök igen.';
  } finally {
    saving = false;
    renderBuild();
    byId('finish').removeAttribute('aria-disabled');
    byId('confirmation').textContent = message;
  }
  if (saved && editing) {
    byId('cart-status').textContent = message;
    if (document.body.dataset.view === 'bygg') navigate('varukorg');
  } else if (saved) {
    byId('show-cart').hidden = false;
  }
});
loadCatalog();
