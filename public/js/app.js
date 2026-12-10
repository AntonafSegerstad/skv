// Presentation. Affärslogik finns i /shared, datahämtning i apiClient.js.
import { CATEGORIES, CATEGORY_KEYS, categoryLabel, productName, isMulti, isOptional } from '../../shared/catalog.js';
import { evaluateBuild, previewPart, sortByCompatibility, trySelectPart, removePart, sanitizeSelection, countSelected, partList } from '../../shared/build.js';
import { customerPriceKr, buildTotal, formatKr } from '../../shared/pricing.js';
import { addBuildToCart, removeFromCart, groupParts } from '../../shared/cart.js';
import { createApiClient } from './apiClient.js';
import { createAccountView } from './account.js';
import { createCheckoutView } from './checkout.js';

const api = createApiClient({ baseUrl: window.KRETS_CONFIG?.apiBaseUrl ?? '' });
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const PRESETS = 'presets';

// ---------- Sessionstillstånd (KR-041: val finns kvar efter fel under sessionen) ----------
const store = {
  load(key, fallback) { try { return JSON.parse(sessionStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  save(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* privat läge */ } },
};

function hasAnyPart(sel) {
  return CATEGORY_KEYS.some((k) => (isMulti(k) ? sel[k].length > 0 : Boolean(sel[k])));
}

const initialSelection = sanitizeSelection(store.load('krets.selection', {}));
const state = {
  catalog: null,
  loading: false,
  error: null,
  isEmpty: false,
  presets: [],
  presetsError: null,
  // Första besöket: börja med färdiga byggen (D-13)
  active: store.load('krets.category', hasAnyPart(initialSelection) ? 'cpu' : PRESETS),
  selection: initialSelection,
  cart: Array.isArray(store.load('krets.cart', [])) ? store.load('krets.cart', []) : [],
  cartError: null,
  busy: false,
};
if (!CATEGORY_KEYS.includes(state.active) && state.active !== PRESETS) state.active = 'cpu';

// ---------- Visningsdata ----------
const FIELD_LABELS = {
  socket: 'Sockel', cores: 'Kärnor', threads: 'Trådar', boost_ghz: 'Boost (GHz)', tdp_w: 'Effekt, TDP (W)',
  supported_chipsets: 'Stödda chipset', ram_type: 'Minnestyp', vram_gb: 'Grafikminne (GB)', tgp_w: 'Effekt, TGP (W)',
  length_mm: 'Längd (mm)', pcie: 'PCIe', chipset: 'Chipset', form_factor: 'Formfaktor', ram_slots: 'Minnesplatser',
  ram_max_gb: 'Max minne (GB)', m2_slots: 'M.2-platser', sata_ports: 'SATA-portar', pcie_gen: 'PCIe-generation',
  capacity_gb: 'Kapacitet (GB)', kit: 'Kit', speed_mtps: 'Hastighet (MT/s)', cas_latency: 'CAS-latens',
  interface: 'Gränssnitt', read_mbps: 'Läsning (MB/s)', write_mbps: 'Skrivning (MB/s)', wattage_w: 'Effekt (W)',
  efficiency: 'Verkningsgrad', modular: 'Modulärt', pcie_5_connectors: 'PCIe 5-kontakter',
  supports_form_factors: 'Stödda moderkortsformat', max_gpu_length_mm: 'Max grafikkortslängd (mm)',
  max_cpu_cooler_mm: 'Max kylarhöjd (mm)', performance_tier: 'Prestandanivå', use_cases: 'Användning',
  notes: 'Anteckning (engelska)', last_verified: 'Senast verifierad', source: 'Källa',
  integrated_graphics: 'Inbyggd grafik', integrated_graphics_source: 'Källa (inbyggd grafik)',
};
const KEY_SPECS = {
  cpu: [['socket', ''], ['cores', ' kärnor'], ['boost_ghz', ' GHz'], ['tdp_w', ' W'], ['integrated_graphics', '']],
  gpu: [['vram_gb', ' GB'], ['length_mm', ' mm'], ['tgp_w', ' W']],
  motherboard: [['socket', ''], ['chipset', ''], ['form_factor', ''], ['ram_slots', ' minnesplatser'], ['m2_slots', ' st M.2']],
  ram: [['ram_type', ''], ['capacity_gb', ' GB'], ['kit', ''], ['speed_mtps', ' MT/s']],
  storage: [['interface', ''], ['capacity_gb', ' GB'], ['form_factor', '']],
  psu: [['wattage_w', ' W'], ['efficiency', ''], ['form_factor', '']],
  case: [['supports_form_factors', ''], ['max_gpu_length_mm', ' mm GPU'], ['max_cpu_cooler_mm', ' mm kylare']],
};
const HIDDEN_FIELDS = new Set(['id', 'vendor', 'model', 'purchase_price_ore']);
const isUrl = (v) => typeof v === 'string' && /^https?:\/\//.test(v);

function fmtValue(v) {
  if (v === null || v === undefined || v === '') return 'Uppgift saknas';
  if (Array.isArray(v)) return v.map(fmtValue).join(', ');
  if (typeof v === 'boolean') return v ? 'Ja' : 'Nej';
  if (typeof v === 'number') return new Intl.NumberFormat('sv-SE').format(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
function keySpec(field, value, unit) {
  if (field === 'integrated_graphics') return value ? 'Inbyggd grafik' : 'Ingen inbyggd grafik';
  return `${fmtValue(value)}${unit}`;
}

function priceHtml(kr, cls = 'price') {
  return kr === null ? '<span class="price-missing">Pris saknas</span>' : `<span class="${cls}">${esc(formatKr(kr))}</span>`;
}

const STATUS_VIEW = {
  complete: { icon: '✓', title: 'Klart! Bygget är komplett och kompatibelt.' },
  conflict: { icon: '✕', title: 'Konflikt i bygget' },
  unverifiable: { icon: '?', title: 'Kompatibiliteten kan inte bedömas' },
  incomplete: { icon: '○', title: 'Bygget är inte komplett' },
  unavailable: { icon: '!', title: 'Bygget kan inte kontrolleras' },
};
const CHECK_VIEW = {
  ok: ['✓', 'Godkänd'], conflict: ['✕', 'Konflikt'], unknown: ['?', 'Kan inte bedömas'], pending: ['–', 'Väntar på delar'], na: ['–', 'Ej aktuell'],
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function statusDetail(ev) {
  const n = (k) => ev.checks.filter((c) => c.status === k).length;
  const missing = ev.missing.length ? ` Saknas: ${ev.missing.map(categoryLabel).join(', ')}.` : '';
  switch (ev.status) {
    case 'complete': return 'Alla delar är valda och alla kontroller är godkända.';
    case 'conflict': return `${plural(n('conflict'), 'konflikt', 'konflikter')} måste åtgärdas.${missing}`;
    case 'unverifiable': return `${plural(n('unknown'), 'kontroll saknar', 'kontroller saknar')} uppgifter i katalogen.${missing}`;
    case 'incomplete': return `${plural(ev.missing.length, 'del saknas', 'delar saknas')}:${missing.replace(' Saknas:', '')}`;
    default: return 'Katalogen är inte hämtad. Dina val sparas och kontrolleras när katalogen finns.';
  }
}

// ---------- Hjälpare ----------
function announce(msg) {
  const live = $('live');
  live.textContent = '';
  setTimeout(() => { live.textContent = msg; }, 60);
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

const currentEvaluation = () => evaluateBuild(state.selection, state.catalog);

/** Färdiga byggen som är kompletta och kompatibla mot aktuell katalog (D-13). */
function validPresets() {
  if (!state.catalog) return [];
  return state.presets.map((p) => ({ preset: p, ev: evaluateBuild(p.selection, state.catalog) })).filter((x) => x.ev.canAddToCart);
}

// ---------- Rendering ----------
function renderCategories() {
  const ev = currentEvaluation();
  const presetCount = state.catalog ? validPresets().length : null;
  const presetChip = `<li><button type="button" class="chip-presets" data-action="category" data-category="${PRESETS}" ${state.active === PRESETS ? 'aria-current="true"' : ''}>
      <span aria-hidden="true">🎁</span><span>Färdiga byggen</span>${presetCount !== null ? `<span class="count">(${presetCount})</span>` : ''}</button></li>`;
  $('category-list').innerHTML = presetChip + CATEGORIES.map((c) => {
    const count = state.catalog ? state.catalog.categories[c.key].length : null;
    const p = ev.parts[c.key];
    const picked = state.catalog && (Array.isArray(p) ? p.length > 0 : Boolean(p));
    return `<li><button type="button" data-action="category" data-category="${c.key}" ${c.key === state.active ? 'aria-current="true"' : ''}>
      ${picked ? '<span class="picked" aria-hidden="true">✓</span>' : ''}
      <span>${esc(c.label)}</span>${count !== null ? `<span class="count">(${count})</span>` : ''}
      <span class="visually-hidden">${picked ? ', vald' : c.optional ? ', valfri' : ', inte vald'}</span>
    </button></li>`;
  }).join('');
}

function catalogNotice() {
  if (state.error) {
    return `<div class="notice notice-error" role="alert">
      <p><strong>Katalogen kunde inte hämtas.</strong></p><p>${esc(state.error)}</p>
      ${state.catalog ? '<p>Du ser den senast hämtade katalogen.</p>' : '<p>Dina val i bygget finns kvar.</p>'}
      <button type="button" class="btn btn-primary" data-action="reload">Försök igen</button></div>`;
  }
  if (state.isEmpty) return '<div class="notice notice-info" role="status"><p><strong>Inga delar.</strong> Katalogen innehåller inga komponenter just nu.</p></div>';
  return '';
}

function renderMain() {
  const msg = $('catalog-message');
  const list = $('product-list');
  if (state.loading && !state.catalog) {
    $('category-heading').textContent = 'Laddar katalogen…';
    $('category-info').textContent = '';
    msg.innerHTML = '<div class="notice notice-info" role="status"><p>Hämtar komponenter från katalogen…</p></div>';
    list.innerHTML = '';
    return;
  }
  msg.innerHTML = catalogNotice();
  if (state.active === PRESETS) return renderPresets();

  const cat = CATEGORIES.find((c) => c.key === state.active);
  $('category-heading').textContent = cat.plural;
  if (!state.catalog) { list.innerHTML = ''; $('category-info').textContent = ''; return; }

  const products = state.catalog.categories[cat.key];
  const hints = [];
  if (products.length) hints.push(`${plural(products.length, 'produkt', 'produkter')}. Delar som inte passar med det du redan valt kan inte väljas.`);
  if (cat.multi) hints.push('Du kan lägga till flera.');
  if (cat.optional) hints.push('Grafikkort är valfritt om processorn har inbyggd grafik.');
  $('category-info').textContent = hints.join(' ');
  if (!products.length && !state.isEmpty) {
    list.innerHTML = `<li class="notice notice-info"><p>Inga delar i kategorin ${esc(cat.label.toLowerCase())}.</p></li>`;
    return;
  }
  // D-25: delar som inte passar med nuvarande val visas sist, under en egen rubrik
  const rows = sortByCompatibility(products, state.selection, state.catalog, cat.key);
  const firstBlocked = rows.findIndex((r) => r.blocked);
  const blockedCount = rows.filter((r) => r.blocked).length;
  list.innerHTML = rows.map((r, i) => (i === firstBlocked
    ? `<li class="list-divider"><h2>Passar inte med dina val (${blockedCount})</h2><p class="muted small">Byt eller ta bort den krockande delen i ditt bygge om du vill välja någon av dessa.</p></li>`
    : '') + productCard(cat.key, r.product, i)).join('');
}

function renderPresets() {
  const list = $('product-list');
  $('category-heading').textContent = 'Färdiga byggen';
  $('category-info').textContent = 'Kontrollerade datorer, redo att köpa – en perfekt julklapp. Du kan också utgå från ett bygge och byta delar.';
  if (!state.catalog) { list.innerHTML = ''; return; }
  if (state.presetsError) {
    list.innerHTML = `<li class="notice notice-error" role="alert"><p>${esc(state.presetsError)}</p><button type="button" class="btn btn-primary" data-action="reload-presets">Försök igen</button></li>`;
    return;
  }
  const items = validPresets();
  if (!items.length) { list.innerHTML = '<li class="notice notice-info"><p>Inga färdiga byggen finns just nu.</p></li>'; return; }
  list.innerHTML = items.map(({ preset, ev }, i) => {
    const rows = groupParts(ev.parts);
    const { totalKr } = buildTotal(partList(ev.parts));
    const gpuRow = ev.parts.gpu ? '' : '<li><span class="muted">Grafikkort:</span> Processorns inbyggda grafik</li>';
    return `<li><article class="card preset-card" aria-labelledby="preset-${i}">
      <p class="vendor"><span aria-hidden="true">🎁 </span>Färdigt bygge</p>
      <h2 id="preset-${i}">${esc(preset.name)}</h2>
      ${preset.description ? `<p class="preset-desc">${esc(preset.description)}</p>` : ''}
      <ul class="preset-parts">${rows.map((r) => `<li><span class="muted">${esc(r.categoryLabel)}:</span> ${r.qty > 1 ? `${r.qty} × ` : ''}${esc(r.name)}</li>`).join('')}${gpuRow}</ul>
      <p class="tag tag-ok"><span class="icon" aria-hidden="true">✓</span><span>Kontrollerat: komplett och kompatibelt</span></p>
      <div class="card-bottom">${priceHtml(totalKr)}
        <span class="preset-actions">
          <button type="button" class="btn btn-ghost" data-action="customize-preset" data-id="${esc(preset.id)}">Anpassa<span class="visually-hidden"> ${esc(preset.name)}</span></button>
          <button type="button" class="btn btn-primary" data-action="buy-preset" data-id="${esc(preset.id)}" data-focus="buy-${esc(preset.id)}">Lägg i varukorg<span class="visually-hidden">: ${esc(preset.name)}</span></button>
        </span></div>
    </article></li>`;
  }).join('');
}

/**
 * D-12: antalsväljare (− antal +) för RAM och lagring. where = 'card' eller 'slot' så att fokus stannar där kunden klickade.
 * Plus är spärrat när delen inte får plats (t.ex. inga lediga minnesplatser); orsaken visas i text på kortet.
 */
function stepperHtml(category, p, count, { canAdd, where, reason = '' }) {
  const name = esc(productName(p));
  const id = esc(p.id);
  return `<div class="qty qty-${where}" role="group" aria-label="Antal av ${name}">
    <button type="button" class="qty-btn" data-action="remove" data-category="${category}" data-id="${id}" data-focus="${where}-remove-${id}">
      <span aria-hidden="true">−</span><span class="visually-hidden">Ta bort en ${name}</span></button>
    <span class="qty-value">${count} st</span>
    <button type="button" class="qty-btn" ${canAdd ? `data-action="select" data-category="${category}" data-id="${id}" data-focus="${where}-add-${id}"` : 'disabled'}>
      <span aria-hidden="true">+</span><span class="visually-hidden">Lägg till en till ${name}${canAdd ? '' : ` (går inte: ${esc(reason)})`}</span></button>
  </div>`;
}

function productCard(category, p, i) {
  const multi = isMulti(category);
  const count = countSelected(state.selection, category, p.id);
  const selected = count > 0;
  const name = productName(p);
  const hid = `p-${category}-${i}`;
  const specs = (KEY_SPECS[category] ?? [])
    .filter(([f]) => p[f] !== undefined && p[f] !== null && p[f] !== '')
    .map(([f, unit]) => `<li><span class="visually-hidden">${esc(FIELD_LABELS[f] ?? f)}: </span>${esc(keySpec(f, p[f], unit))}</li>`).join('');
  const details = Object.entries(p).filter(([k]) => !HIDDEN_FIELDS.has(k)).map(([k, v]) => {
    const val = isUrl(v)
      ? `<a href="${esc(v)}" rel="noopener noreferrer" target="_blank">Tillverkarens sida<span class="visually-hidden"> (öppnas i nytt fönster)</span></a>`
      : esc(fmtValue(v));
    return `<dt>${esc(FIELD_LABELS[k] ?? k)}</dt><dd>${val}</dd>`;
  }).join('');

  // Kan den läggas till / väljas? (D-09)
  const pv = previewPart(state.selection, state.catalog, category, p);
  const blocked = !(selected && !multi) && pv.conflicts.length > 0;
  let tag = '';
  if (blocked) {
    const others = [...new Set(pv.conflicts.flatMap((c) => c.categories).filter((k) => k !== category))].map((k) => categoryLabel(k).toLowerCase());
    const why = pv.conflicts.map((c) => c.label.toLowerCase()).join(', ');
    tag = selected && multi
      ? `<p class="tag tag-warn"><span class="icon" aria-hidden="true">!</span><span>Inga fler får plats (${esc(why)}).</span></p>`
      : `<p class="tag tag-bad"><span class="icon" aria-hidden="true">✕</span><span>${others.length ? `Passar inte med vald ${esc(others.join(' och '))}` : 'Passar inte i bygget'} (${esc(why)}). Byt eller ta bort den delen först om du vill välja denna.</span></p>`;
  }
  if (selected) {
    tag = `<p class="tag tag-info"><span class="icon" aria-hidden="true">✓</span><span>${multi ? 'I ditt bygge' : 'Vald i ditt bygge'}</span></p>${blocked ? tag : ''}`;
  } else if (!blocked) {
    if (pv.unknowns.length) tag = `<p class="tag tag-warn"><span class="icon" aria-hidden="true">?</span><span>Kan inte bedömas: ${esc(pv.unknowns.map((c) => c.label.toLowerCase()).join(', '))}</span></p>`;
    else if (pv.checked) tag = '<p class="tag tag-ok"><span class="icon" aria-hidden="true">✓</span><span>Passar med dina val</span></p>';
  }

  const hidden = `<span class="visually-hidden"> ${esc(name)}</span>`;
  let buttons;
  if (multi) {
    const reason = pv.conflicts.map((c) => c.label.toLowerCase()).join(', ');
    if (selected) buttons = stepperHtml(category, p, count, { canAdd: !blocked, where: 'card', reason });
    else if (blocked) buttons = `<button type="button" class="btn btn-primary" disabled>Passar inte${hidden}</button>`;
    else buttons = `<button type="button" class="btn btn-primary" data-action="select" data-category="${category}" data-id="${esc(p.id)}" data-focus="select-${esc(p.id)}">Lägg till${hidden}</button>`;
  } else if (selected) {
    buttons = `<button type="button" class="btn btn-secondary" data-action="remove" data-category="${category}" data-focus="remove-${esc(p.id)}">Ta bort${hidden}<span class="visually-hidden"> ur bygget</span></button>`;
  } else if (blocked) {
    buttons = `<button type="button" class="btn btn-primary" disabled>Passar inte${hidden}</button>`;
  } else {
    buttons = `<button type="button" class="btn btn-primary" data-action="select" data-category="${category}" data-id="${esc(p.id)}" data-focus="select-${esc(p.id)}">${state.selection[category] ? 'Byt till' : 'Välj'}${hidden}</button>`;
  }

  return `<li><article class="card${selected ? ' is-selected' : ''}" aria-labelledby="${hid}">
    <p class="vendor">${esc(p.vendor ?? 'Tillverkare saknas')}</p>
    <h2 id="${hid}">${esc(typeof p.model === 'string' && p.model ? p.model : name)}</h2>
    ${specs ? `<ul class="spec-list" aria-label="Viktiga specifikationer">${specs}</ul>` : ''}
    ${tag}
    ${details ? `<details><summary>Alla specifikationer</summary><dl>${details}</dl></details>` : ''}
    <div class="card-bottom">${priceHtml(customerPriceKr(p))}${buttons}</div>
  </article></li>`;
}

function slotHtml(c, ev) {
  const parts = ev.parts[c.key];
  const list = Array.isArray(parts) ? parts : parts ? [parts] : [];
  const unknown = ev.unknownIds.filter((u) => u.category === c.key);
  const lower = c.label.toLowerCase();
  const unknownTags = unknown.map((u) => `<span class="slot-state tag tag-bad"><span class="icon" aria-hidden="true">!</span><span>Delen "${esc(u.id)}" finns inte längre i katalogen</span></span>`).join('');

  if (list.length) {
    const rows = groupParts({ [c.key]: list });
    const conflict = list.some((p) => ev.conflictPartIds.has(p.id));
    const rowsHtml = rows.map((r) => {
      if (!c.multi) return `<span class="slot-row"><span class="slot-name">${esc(r.name)}</span>${priceHtml(r.priceKr, 'slot-price')}</span>`;
      const product = list.find((p) => p.id === r.id);
      const pv = previewPart(state.selection, state.catalog, c.key, product);
      return `<span class="slot-row slot-row-multi">
        <span class="slot-name">${esc(r.name)}</span>
        <span class="slot-row-bottom">${stepperHtml(c.key, product, r.qty, { canAdd: pv.conflicts.length === 0, where: 'slot', reason: pv.conflicts.map((x) => x.label.toLowerCase()).join(', ') })}${priceHtml(r.priceKr, 'slot-price')}</span>
      </span>`;
    }).join('');
    return `<li class="slot${conflict ? ' is-conflict' : ''}">
      <span class="slot-cat">${esc(c.label)}</span>
      ${rowsHtml}${unknownTags}
      ${conflict ? '<span class="slot-state tag tag-bad"><span class="icon" aria-hidden="true">✕</span><span>Har konflikt, se kontrollen nedan</span></span>' : ''}
      <span class="slot-actions">
        ${c.multi
          ? `<button type="button" class="btn btn-ghost btn-small" data-action="category" data-category="${c.key}" data-focus-heading="1" data-focus="slot-${c.key}">Lägg till ${esc(lower)}</button>`
          : `<button type="button" class="btn btn-ghost btn-small" data-action="category" data-category="${c.key}" data-focus-heading="1" aria-label="Byt ${esc(lower)}">Byt</button>
             <button type="button" class="btn btn-danger-ghost btn-small" data-action="remove" data-category="${c.key}" data-focus="slot-${c.key}">Ta bort<span class="visually-hidden"> ${esc(lower)}: ${esc(productName(list[0]))}</span></button>`}
      </span></li>`;
  }

  const required = ev.missing.includes(c.key);
  const pendingCheck = !state.catalog && (Array.isArray(state.selection[c.key]) ? state.selection[c.key].length : state.selection[c.key]);
  let state_;
  if (unknownTags) state_ = unknownTags;
  else if (pendingCheck) state_ = '<span class="slot-state tag tag-warn"><span class="icon" aria-hidden="true">○</span><span>Vald, visas när katalogen har hämtats</span></span>';
  else if (c.optional && !required) {
    const igpu = ev.checks.find((x) => x.ruleId === 'display')?.status === 'ok';
    state_ = `<span class="slot-state tag tag-info"><span class="icon" aria-hidden="true">–</span><span>${igpu ? 'Inget valt – processorns inbyggda grafik används' : 'Valfritt'}</span></span>`;
  } else {
    const why = ev.checks.find((x) => x.requires === c.key);
    state_ = `<span class="slot-state tag tag-warn"><span class="icon" aria-hidden="true">○</span><span>${why ? `Saknas – krävs eftersom processorn saknar inbyggd grafik` : 'Saknas'}</span></span>`;
  }
  const optionalClass = c.optional && !required && !unknown.length ? ' is-optional' : ' is-missing';
  return `<li class="slot${optionalClass}">
    <span class="slot-cat">${esc(c.label)}</span>${state_}
    <span class="slot-actions"><button type="button" class="btn btn-ghost btn-small" data-action="category" data-category="${c.key}" data-focus-heading="1" data-focus="slot-${c.key}">${c.multi ? 'Lägg till' : 'Välj'} ${esc(lower)}</button></span>
  </li>`;
}

function renderBuild() {
  const ev = currentEvaluation();
  const sv = STATUS_VIEW[ev.status];
  $('build-status').className = `build-status status-${ev.status}`;
  $('build-status').innerHTML = `<span class="icon" aria-hidden="true">${sv.icon}</span><div><span>${esc(sv.title)}</span><p>${esc(statusDetail(ev))}</p></div>`;
  $('build-list').innerHTML = CATEGORIES.map((c) => slotHtml(c, ev)).join('');

  $('check-list').innerHTML = ev.checks.map((c) => {
    const [icon, word] = CHECK_VIEW[c.status === 'pending' && c.requires ? 'pending' : c.status];
    const showMsg = c.status !== 'pending' || c.requires;
    return `<li class="${c.status}"><span class="icon" aria-hidden="true">${icon}</span>
      <span><strong>${esc(c.label)}</strong>: <span class="state">${word}</span></span>
      ${showMsg ? `<span class="msg">${esc(c.message)}</span>` : ''}</li>`;
  }).join('');

  const { totalKr, missingPrice } = buildTotal(partList(ev.parts));
  $('build-total').textContent = formatKr(totalKr) + (missingPrice.length ? ' + pris saknas' : '');

  const addBtn = $('add-to-cart');
  addBtn.disabled = !ev.canAddToCart || state.busy;
  addBtn.textContent = state.busy ? 'Kontrollerar…' : 'Lägg i varukorg';
  const reasons = $('cart-reasons');
  if (state.cartError) {
    reasons.innerHTML = `<p class="tag tag-bad" role="alert"><span class="icon" aria-hidden="true">!</span><span>${esc(state.cartError)}</span></p>`;
  } else if (!ev.canAddToCart) {
    reasons.innerHTML = `<p><strong>Innan du kan lägga bygget i varukorgen:</strong></p><ul>${ev.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  } else {
    reasons.innerHTML = '<p class="muted">Bygget är godkänt och kan läggas i varukorgen.</p>';
  }

  const short = ev.status === 'complete' ? 'Klart att köpa' : ev.status === 'conflict' ? 'Konflikt' : ev.status === 'unverifiable' ? 'Kan inte bedömas' : ev.status === 'unavailable' ? 'Katalog saknas' : plural(ev.missing.length, 'del saknas', 'delar saknas');
  $('mobile-status').textContent = `${sv.icon} ${short} · ${formatKr(totalKr)}`;
  return ev;
}

function renderCart() {
  $('cart-count').textContent = String(state.cart.length);
  $('cart-count-label').textContent = state.cart.length === 1 ? 'bygge' : 'byggen';
  $('cart-content').innerHTML = state.cart.length
    ? state.cart.map((b, i) => {
      const title = b.name || `Datorbygge ${i + 1}`;
      return `<article class="cart-item" aria-labelledby="cart-${i}">
        <h3 id="cart-${i}">${esc(title)}</h3>
        <ul>${b.parts.map((p) => `<li><span><span class="muted">${esc(p.categoryLabel)}:</span> ${(p.qty ?? 1) > 1 ? `${p.qty} × ` : ''}${esc(p.name)}</span><span>${p.priceKr === null ? 'Pris saknas' : esc(formatKr(p.priceKr))}</span></li>`).join('')}</ul>
        <div class="row"><strong>Totalt ${esc(formatKr(b.totalKr))}${b.missingPrice?.length ? ' + pris saknas' : ''}</strong>
        <button type="button" class="btn btn-danger-ghost btn-small" data-action="cart-remove" data-id="${esc(b.id)}">Ta bort<span class="visually-hidden"> ${esc(title)} ur varukorgen</span></button></div>
      </article>`;
    }).join('')
    : '<p>Varukorgen är tom.</p>';
  renderCheckout();
}

function renderCheckout() {
  const el = $('checkout');
  if (!el) return;
  if (!state.cart.length) { el.innerHTML = ''; return; }
  const total = state.cart.reduce((n, b) => n + (b.totalKr ?? 0), 0);
  const head = `<div class="checkout-total"><span>Totalt</span><strong>${esc(formatKr(total))}</strong></div>
    <p class="small">Montering och inslagning i julklappspapper ingår. Leverans med tomtens släde på julafton. Betalning mot faktura (14 dagar).</p>`;
  el.innerHTML = `${head}${account.user ? '' : '<p class="small">Du kan logga in eller beställa som gäst i kassan.</p>'}<a class="btn btn-primary btn-block" href="#kassa" data-close-cart>Till kassan</a>`;
}

function render({ focus } = {}) {
  renderCategories();
  renderMain();
  const ev = renderBuild();
  renderCart();
  if (focus) restoreFocus(focus);
  return ev;
}

function restoreFocus(focus) {
  const el = document.querySelector(`[data-focus="${CSS.escape(focus)}"]`) ?? $(focus);
  el?.focus();
  return Boolean(el);
}

function announceChange(prefix) {
  const ev = currentEvaluation();
  announce(`${prefix} ${STATUS_VIEW[ev.status].title} ${statusDetail(ev)}`);
}

// ---------- Åtgärder ----------
function persist() {
  store.save('krets.selection', state.selection);
  store.save('krets.category', state.active);
  store.save('krets.cart', state.cart);
}

async function loadPresets() {
  const r = await api.fetchPresets();
  state.presets = r.ok ? r.presets : [];
  state.presetsError = r.ok ? null : r.error;
}

async function loadCatalog() {
  state.loading = true;
  render();
  const [r] = await Promise.all([api.fetchCatalog(), loadPresets()]);
  state.loading = false;
  if (r.ok) {
    state.catalog = r.catalog;
    state.isEmpty = r.isEmpty;
    state.error = null;
    const total = CATEGORY_KEYS.reduce((n, k) => n + r.catalog.categories[k].length, 0);
    const attr = r.catalog.meta?.attribution_required;
    if (typeof attr === 'string') $('attribution').textContent = `Komponentdata: ${attr}`;
    render();
    announce(r.isEmpty ? 'Katalogen är tom. Inga delar finns just nu.' : `Katalogen är hämtad: ${total} delar.`);
  } else {
    state.error = r.error.message; // behåll ev. tidigare katalog och val (KR-041)
    render();
  }
}

function setCategory(key, { focusHeading = false } = {}) {
  state.active = key;
  persist();
  render();
  // Ny kategori börjar alltid högst upp på sidan. Fokus flyttas till rubriken när man kommer från byggpanelen,
  // annars stannar det på menyknappen så att tangentbordsanvändare kan fortsätta i menyn.
  if (focusHeading) $('category-heading').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function choose(category, id, focusKey) {
  const p = state.catalog?.categories[category].find((x) => x.id === id);
  const replaced = !isMulti(category) && state.selection[category] && state.selection[category] !== id;
  const res = trySelectPart(state.selection, state.catalog, category, id);
  if (!res.ok) {
    announce(`${p ? productName(p) : id} kan inte väljas: ${res.error ?? res.conflicts.map((c) => c.message).join(' ')}`);
    render();
    return;
  }
  state.selection = res.selection;
  state.cartError = null;
  persist();
  render();
  [focusKey, `card-add-${id}`, `remove-${id}`, `select-${id}`].filter(Boolean).some((k) => restoreFocus(k));
  const what = isMulti(category) ? `har lagts till (${countSelected(state.selection, category, id)} st)` : replaced ? 'har ersatt tidigare val' : 'är vald';
  announceChange(`${categoryLabel(category)}: ${p ? productName(p) : id} ${what}.`);
}

function remove(category, id, focusKey) {
  const ev = currentEvaluation();
  const p = isMulti(category) ? ev.parts[category].find((x) => x.id === id) : ev.parts[category];
  state.selection = removePart(state.selection, category, isMulti(category) ? id : undefined);
  state.cartError = null;
  persist();
  render();
  // Knappen kan ha bytts ut (t.ex. "Ta bort" → "Välj"): prova i tur och ordning
  // Fokus stannar där kunden klickade: i byggpanelen → panelens knapp för kategorin, på kortet → kortets knapp
  const candidates = (focusKey?.startsWith('slot-')
    ? [focusKey, `slot-${category}`, 'build-heading']
    : [focusKey, p && `card-remove-${p.id}`, p && `remove-${p.id}`, p && `select-${p.id}`, `slot-${category}`, 'build-heading']).filter(Boolean);
  candidates.some((k) => restoreFocus(k));
  const left = isMulti(category) && p ? countSelected(state.selection, category, p.id) : 0;
  announceChange(`${categoryLabel(category)}${p ? `: ${productName(p)}` : ''} ${isMulti(category) ? `– en borttagen (${left} kvar)` : 'är borttagen'}.`);
}

/** Lägger ett urval i varukorgen efter kontroll på servern (KR-052). */
async function addSelectionToCart(selection, name = null) {
  const ev = evaluateBuild(selection, state.catalog);
  if (!ev.canAddToCart) return { ok: false, error: ev.reasons.join(' ') };
  const server = await api.validateBuild(selection);
  if (!server.ok) return { ok: false, error: server.error };
  if (!server.summary.canAddToCart) return { ok: false, error: `Bygget godkändes inte: ${(server.summary.reasons ?? []).join(' ')} Ladda om sidan och kontrollera dina val.` };
  const res = addBuildToCart(state.cart, ev, undefined, name);
  if (!res.ok) return { ok: false, error: res.reasons.join(' ') };
  state.cart = res.cart;
  persist();
  renderCart();
  toast(`${name ? `”${name}”` : 'Bygget'} har lagts i varukorgen (${formatKr(res.item.totalKr)}). God jul!`);
  return { ok: true };
}

async function addToCart() {
  if (!currentEvaluation().canAddToCart || state.busy) return;
  state.busy = true;
  state.cartError = null;
  renderBuild();
  const r = await addSelectionToCart(state.selection);
  state.busy = false;
  if (!r.ok) state.cartError = r.error;
  renderBuild();
  if (state.cartError) announce(state.cartError);
  $('add-to-cart').focus();
}

async function buyPreset(id, btn) {
  const preset = state.presets.find((p) => p.id === id);
  if (!preset) return;
  btn.disabled = true;
  const r = await addSelectionToCart(preset.selection, preset.name);
  btn.disabled = false;
  if (!r.ok) { announce(r.error); toast(r.error); }
  btn.focus();
}

function customizePreset(id) {
  const preset = state.presets.find((p) => p.id === id);
  if (!preset) return;
  if (hasAnyPart(state.selection) && !window.confirm(`Vill du ersätta ditt nuvarande bygge med ”${preset.name}”?`)) return;
  state.selection = sanitizeSelection(preset.selection);
  state.active = 'cpu';
  state.cartError = null;
  persist();
  render();
  $('bygge').focus();
  $('bygge').scrollIntoView({ block: 'start' });
  announceChange(`”${preset.name}” är nu ditt bygge. Du kan byta delar i kategorierna.`);
}

// ---------- Händelser ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, category, id } = el.dataset;
  if (action === 'category') setCategory(category, { focusHeading: Boolean(el.dataset.focusHeading) });
  else if (action === 'select') choose(category, id, el.dataset.focus);
  else if (action === 'remove') remove(category, id, el.dataset.focus);
  else if (action === 'reload') loadCatalog().then(() => $('category-heading').focus());
  else if (action === 'reload-presets') loadPresets().then(() => render());
  else if (action === 'buy-preset') buyPreset(id, el);
  else if (action === 'customize-preset') customizePreset(id);
  else if (action === 'cart-remove') {
    state.cart = removeFromCart(state.cart, id);
    persist();
    renderCart();
    announce('Bygget är borttaget ur varukorgen.');
    ($('cart-content').querySelector('button') ?? $('cart-close')).focus();
  }
});

const account = createAccountView({
  api, root: $('konto'), announce,
  cartCount: () => state.cart.length,
  onUserChange: (u) => { $('account-link-text').textContent = u ? 'Mitt konto' : 'Logga in'; renderCheckout(); },
});

const checkout = createCheckoutView({
  api, root: $('kassa'), announce,
  getCart: () => state.cart,
  getUser: () => account.user,
  checkUser: () => account.check(),
  onOrderPlaced: () => { state.cart = []; persist(); renderCart(); },
});

/** Enkel vyväxling: #konto och #kassa har egna vyer, allt annat visar byggverktyget. */
function route() {
  const view = location.hash === '#konto' ? 'konto' : location.hash === '#kassa' ? 'kassa' : 'builder';
  $('builder-view').hidden = view !== 'builder';
  $('konto').hidden = view !== 'konto';
  $('kassa').hidden = view !== 'kassa';
  $('mobile-bar').hidden = view !== 'builder';
  if (view === 'konto') $('account-link').setAttribute('aria-current', 'page'); else $('account-link').removeAttribute('aria-current');
  document.title = { konto: 'Mitt konto', kassa: 'Kassa', builder: 'Bygg din dator' }[view] + ' – Kretsverket';
  if (view === 'konto') account.show();
  if (view === 'kassa') checkout.show();
}
window.addEventListener('hashchange', route);

$('add-to-cart').addEventListener('click', addToCart);
$('cart-dialog').addEventListener('click', (e) => {
  if (e.target.closest('[data-close-cart]')) $('cart-dialog').close();
});
$('cart-button').addEventListener('click', () => { renderCart(); $('cart-dialog').showModal(); });
$('cart-close').addEventListener('click', () => $('cart-dialog').close());
$('cart-dialog').addEventListener('close', () => $('cart-button').focus());

render();
loadCatalog();
account.check().then(() => route());
route();
