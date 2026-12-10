(function () {
  'use strict';

  const {
    CATEGORIES, MULTI, MAX_PER_CATEGORY, checkBuild, capacity, allParts, requiredPowerW, recommendedPowerW, PSU_RECOMMENDED_HEADROOM_W,
    cpuHasIntegratedGraphics, normFormFactor, sticksInKit, caseBays25,
  } = window.Compat;
  const BUILD_KEY = 'kretsverket.build';
  const BASKET_KEY = 'kretsverket.basket';
  const VAT = 0.25;

  const state = {
    parts: {},          // category -> [part]
    byId: new Map(),    // id -> part
    build: {},          // category -> part id, or array of part ids for memory and storage
    active: 'cpu',
    onlyCompatible: false,
    search: '',
    sort: 'recommended',
    basket: [],
  };
  // Most generous limits in the catalogue, used before a motherboard / case is chosen.
  const catalogMax = { ramSlots: 0, m2: 0, bays25: 0 };

  const $ = (id) => document.getElementById(id);

  // ---------- helpers ----------
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (k === 'class') node.className = v;
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const hidden = (text) => el('span', { class: 'visually-hidden' }, text);

  // Decorative <svg><use href="#symbol"></svg>, hidden from assistive technology.
  function decorativeIcon(symbolId, className) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', `sprite.svg#${symbolId}`);
    svg.append(use);
    return svg;
  }

  const sek = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
  const formatOre = (ore) => sek.format(ore / 100);
  const withVat = (ore) => Math.round(ore * (1 + VAT));
  const gb = (n) => (n >= 1000 ? `${n / 1000} TB` : `${n} GB`);

  const categoryLabel = (key) => CATEGORIES.find((c) => c.key === key).label;
  const partLabel = (p) => `${p.vendor} ${p.model}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const isMulti = (cat) => MULTI.has(cat);

  // Polite screen-reader announcement (WCAG 4.1.3 Status Messages).
  let announceTimer;
  function announce(message) {
    const region = $('announcer');
    region.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { region.textContent = message; }, 60);
  }

  function specs(cat, p) {
    switch (cat) {
      case 'cpu':
        return [`${p.cores} cores / ${p.threads} threads`, `${p.boost_ghz} GHz boost`, `Socket ${p.socket}`, `${p.tdp_w} W`,
          cpuHasIntegratedGraphics(p) ? null : { text: 'No integrated graphics', warn: true }];
      case 'gpu':
        return [`${p.vram_gb} GB VRAM`, `${p.tgp_w} W`, `${p.length_mm} mm long`, `PCIe ${p.pcie}`];
      case 'motherboard':
        return [`Socket ${p.socket}`, `Chipset ${p.chipset.replace(/^(AMD|Intel)\s+/, '')}`, normFormFactor(p.form_factor),
          `${p.ram_slots}× ${p.ram_type} slots, max ${p.ram_max_gb} GB`, `${p.m2_slots}× M.2`, `PCIe ${p.pcie_gen}`];
      case 'ram':
        return [`${p.capacity_gb} GB (${p.kit})`, `Uses ${sticksInKit(p)} slots`, `${p.ram_type}-${p.speed_mtps}`, `CL${p.cas_latency}`];
      case 'storage':
        return [gb(p.capacity_gb), p.interface, /nvme/i.test(p.interface) ? 'Uses 1 M.2 slot' : 'Uses 1 drive bay', p.form_factor,
          `${p.read_mbps.toLocaleString('en-US')} MB/s read`];
      case 'psu': {
        const b = currentBuild();
        let fit = null;
        if (b.cpu || b.gpu) {
          const need = requiredPowerW(b);
          const rec = recommendedPowerW(b);
          if (p.wattage_w >= rec) fit = { text: 'Recommended for your build', ok: true };
          else if (p.wattage_w >= need) fit = { text: `Enough, but we recommend ${rec} W`, warn: true };
        }
        return [`${p.wattage_w} W`, p.efficiency, p.form_factor, p.modular, fit];
      }
      case 'case':
        return [`${p.form_factor} case`, `Fits ${(p.supports_form_factors || []).join(', ')}`, `GPU up to ${p.max_gpu_length_mm} mm`,
          `${caseBays25(p)}× 2.5-inch drive bay${caseBays25(p) === 1 ? '' : 's'}`];
      default:
        return [];
    }
  }

  // Build with part objects (memory and storage are arrays).
  function currentBuild() {
    const b = {};
    for (const [cat, value] of Object.entries(state.build)) {
      if (isMulti(cat)) {
        const list = value.map((id) => state.byId.get(id)).filter(Boolean);
        if (list.length) b[cat] = list;
      } else {
        const p = state.byId.get(value);
        if (p) b[cat] = p;
      }
    }
    return b;
  }

  const buildTotalOre = (build) => allParts(build).reduce((sum, p) => sum + (p.purchase_price_ore || 0), 0);
  const countInBuild = (cat, id) => (isMulti(cat) ? (state.build[cat] || []).filter((x) => x === id).length
    : state.build[cat] === id ? 1 : 0);

  // Limits that apply before the motherboard / case is chosen: nothing in the catalogue could hold more.
  function catalogLimitErrors(trial) {
    const cap = capacity(trial);
    const errs = [];
    if (!trial.motherboard && cap.ramSlotsUsed > catalogMax.ramSlots) {
      errs.push({ message: `No motherboard in our range has more than ${catalogMax.ramSlots} memory slots.`, parts: ['ram'] });
    }
    if (!trial.motherboard && cap.m2Used > catalogMax.m2) {
      errs.push({ message: `No motherboard in our range has more than ${catalogMax.m2} M.2 slots.`, parts: ['storage'] });
    }
    if (!trial.case && cap.bays25Used > catalogMax.bays25) {
      errs.push({ message: `No case in our range has room for more than ${catalogMax.bays25} 2.5-inch drives.`, parts: ['storage'] });
    }
    return errs;
  }

  // Problems choosing this part would cause. For memory/storage this means adding one more.
  function candidateErrors(cat, part) {
    const build = currentBuild();
    const trial = { ...build, [cat]: isMulti(cat) ? [...(build[cat] || []), part] : part };
    if (isMulti(cat) && trial[cat].length > MAX_PER_CATEGORY) {
      return [{ message: `You can add at most ${MAX_PER_CATEGORY} items here.`, parts: [cat] }];
    }
    return [...checkBuild(trial).errors, ...catalogLimitErrors(trial)].filter((e) => e.parts.includes(cat));
  }

  // ---------- persistence ----------
  function save() {
    try {
      localStorage.setItem(BUILD_KEY, JSON.stringify(state.build));
      localStorage.setItem(BASKET_KEY, JSON.stringify(state.basket));
    } catch { /* storage may be unavailable (private mode); the app still works for this session */ }
  }

  function load() {
    // The shop used to be called Tomteshoppen: carry over a saved build and basket from the old keys.
    try {
      for (const [oldKey, newKey] of [['tomteshoppen.build', BUILD_KEY], ['tomteshoppen.basket', BASKET_KEY]]) {
        const old = localStorage.getItem(oldKey);
        if (old !== null && localStorage.getItem(newKey) === null) localStorage.setItem(newKey, old);
        localStorage.removeItem(oldKey);
      }
    } catch { /* storage unavailable */ }
    try {
      const b = JSON.parse(localStorage.getItem(BUILD_KEY) || '{}');
      for (const c of CATEGORIES) {
        const v = b[c.key];
        if (c.multi) {
          // Older saved builds stored a single id.
          const ids = (Array.isArray(v) ? v : v ? [v] : []).filter((id) => state.byId.has(id)).slice(0, MAX_PER_CATEGORY);
          if (ids.length) state.build[c.key] = ids;
        } else if (typeof v === 'string' && state.byId.has(v)) {
          state.build[c.key] = v;
        }
      }
      const basket = JSON.parse(localStorage.getItem(BASKET_KEY) || '[]');
      state.basket = Array.isArray(basket) ? basket : [];
    } catch { state.basket = []; }
  }

  // ---------- rendering ----------
  // Re-rendering replaces DOM nodes, so remember which control had focus (by data-focus key)
  // and put focus back afterwards. Keeps keyboard and screen-reader users in place (WCAG 2.4.3).
  function render(focusOverride) {
    const focused = focusOverride || (document.activeElement && document.activeElement.dataset
      ? document.activeElement.dataset.focus : null);

    const build = currentBuild();
    const result = checkBuild(build);
    renderSlots(build, result);
    renderCatalog(build, result);
    renderStatus(build, result);
    renderBasketCount();
    save();

    if (focused) {
      const target = document.querySelector(`[data-focus="${CSS.escape(focused)}"]`);
      if (target) target.focus();
    }
    return result;
  }

  // "2× G.Skill Trident…" lines for memory/storage.
  function groupedNames(list) {
    const counts = new Map();
    for (const p of list) counts.set(p, (counts.get(p) || 0) + 1);
    return [...counts.entries()].map(([p, n]) => `${n > 1 ? `${n}× ` : ''}${partLabel(p)}`);
  }

  function slotSummary(cat, build) {
    const cap = capacity(build);
    if (cat === 'ram') {
      return `${cap.ramGbUsed} GB · ${cap.ramSlotsUsed}${cap.ramSlotsTotal ? ` of ${cap.ramSlotsTotal}` : ''} slots used`;
    }
    if (cat === 'storage') {
      const bits = [gb(cap.storageGbTotal)];
      if (cap.m2Used) bits.push(`${cap.m2Used}${cap.m2Total !== null ? ` of ${cap.m2Total}` : ''} M.2`);
      if (cap.bays25Used) bits.push(`${cap.bays25Used}${cap.bays25Total !== null ? ` of ${cap.bays25Total}` : ''} bays`);
      return bits.join(' · ');
    }
    return null;
  }

  function renderSlots(build, result) {
    const errorCats = new Set(result.errors.flatMap((e) => e.parts));
    const missingCats = new Set(result.missing.map((m) => m.key));
    const required = CATEGORIES.filter((c) => c.key !== 'gpu' || missingCats.has('gpu') || build.gpu);
    const done = required.filter((c) => build[c.key]).length;
    $('progress-text').textContent = `${done} of ${required.length} required parts selected`;
    $('progress-fill').style.width = `${Math.round((done / required.length) * 100)}%`;

    $('slot-list').replaceChildren(...CATEGORIES.map((c, i) => {
      const value = build[c.key];
      const hasError = errorCats.has(c.key);
      const isMissing = missingCats.has(c.key);
      const optional = c.key === 'gpu' && !value && !isMissing;
      let stateText;
      let icon;
      if (hasError) { stateText = 'Not compatible'; icon = '!'; }
      else if (value) { stateText = c.multi ? slotSummary(c.key, build) : 'Selected'; icon = '✓'; }
      else if (optional) { stateText = 'Optional – integrated graphics will be used'; icon = String(i + 1); }
      else { stateText = 'Required – not selected'; icon = String(i + 1); }

      const classes = ['slot'];
      if (hasError) classes.push('has-error');
      else if (value) classes.push('is-done');
      if (isMissing) classes.push('is-missing');

      const names = !value ? ['Nothing selected'] : c.multi ? groupedNames(value) : [partLabel(value)];
      return el('li', null, el('button', {
        type: 'button',
        class: classes.join(' '),
        'data-focus': `slot:${c.key}`,
        'aria-current': state.active === c.key ? 'true' : null,
        onclick: () => showCategory(c.key, false),
      },
      el('span', { class: 'slot-icon', 'aria-hidden': 'true' }, icon),
      el('span', { class: 'slot-label' }, c.label),
      names.map((n) => el('span', { class: 'slot-value' }, n)),
      el('span', { class: 'slot-state' }, stateText)));
    }));
  }

  function filteredItems(cat) {
    const q = state.search.trim().toLowerCase();
    const items = (state.parts[cat] || [])
      .map((p, index) => ({ p, index, count: countInBuild(cat, p.id), errs: candidateErrors(cat, p) }))
      .filter(({ errs, count }) => !state.onlyCompatible || errs.length === 0 || count > 0)
      .filter(({ p }) => !q || `${p.vendor} ${p.model} ${specs(cat, p).filter(Boolean).map((s) => s.text || s).join(' ')}`
        .toLowerCase().includes(q));

    const price = (x) => x.p.purchase_price_ore || 0;
    const sorters = {
      recommended: (a, b) => (a.errs.length > 0) - (b.errs.length > 0) || a.index - b.index,
      'price-asc': (a, b) => price(a) - price(b),
      'price-desc': (a, b) => price(b) - price(a),
      name: (a, b) => partLabel(a.p).localeCompare(partLabel(b.p)),
    };
    return items.sort((a, b) => (b.count > 0) - (a.count > 0) || sorters[state.sort](a, b));
  }

  function renderCapacityInfo(cat, build) {
    const box = $('capacity-info');
    if (!isMulti(cat)) { box.hidden = true; return; }
    const cap = capacity(build);
    const lines = [];
    if (cat === 'ram') {
      lines.push(cap.ramSlotsTotal !== null
        ? `Memory slots: ${cap.ramSlotsUsed} of ${cap.ramSlotsTotal} used · ${cap.ramGbUsed} of max ${cap.ramGbMax} GB`
        : `Memory slots used: ${cap.ramSlotsUsed}. Choose a motherboard to see how many slots you have.`);
      lines.push('Need more memory? Add another kit if your motherboard has free slots.');
    } else {
      lines.push(cap.m2Total !== null
        ? `M.2 slots on the motherboard: ${cap.m2Used} of ${cap.m2Total} used`
        : `M.2 drives: ${cap.m2Used}. Choose a motherboard to see how many M.2 slots you have.`);
      lines.push(cap.bays25Total !== null
        ? `2.5-inch drive bays in the case: ${cap.bays25Used} of ${cap.bays25Total} used`
        : `2.5-inch drives: ${cap.bays25Used}. Choose a case to see how many drive bays you have.`);
    }
    box.replaceChildren(el('ul', null, lines.map((l) => el('li', null, l))));
    box.hidden = false;
  }

  function renderCatalog(build, result) {
    const cat = state.active;
    const label = categoryLabel(cat);
    $('catalog-title').textContent = label;
    $('search').setAttribute('placeholder', `e.g. ${state.parts[cat][0] ? state.parts[cat][0].vendor : ''}`);

    const missing = result.missing.find((m) => m.key === cat);
    $('catalog-help').textContent = cat === 'gpu' && !missing
      ? 'Optional: your processor has integrated graphics, but a graphics card gives much better gaming performance.'
      : missing && missing.reason ? missing.reason
        : cat === 'psu' && (build.cpu || build.gpu)
          ? `Your parts draw about ${requiredPowerW(build)} W, so the power supply must deliver at least that. We recommend ${recommendedPowerW(build)} W or more (${PSU_RECOMMENDED_HEADROOM_W} W extra headroom).`
        : isMulti(cat) ? 'You can add more than one. Parts that do not fit your build cannot be added.'
          : 'Parts that do not work with your current choices cannot be selected.';
    renderCapacityInfo(cat, build);

    const items = filteredItems(cat);
    const total = (state.parts[cat] || []).length;
    const blocked = items.filter((i) => i.errs.length && !i.count).length;
    $('result-count').textContent = (items.length === total ? plural(total, 'product', 'products')
      : `Showing ${items.length} of ${plural(total, 'product', 'products')}`) +
      (blocked ? ` · ${blocked} not compatible with your build` : '');

    const list = $('part-list');
    if (items.length === 0) {
      list.replaceChildren(el('li', { class: 'empty-state' },
        state.search ? 'No products match your search.' : 'No compatible products for your current selection. Change another part, or turn off “Show only compatible parts”.'));
    } else {
      list.replaceChildren(...items.map(({ p, errs, count }) => partCard(cat, p, errs, count)));
    }

    // "Next step" button – lets the user move on without the page moving under them.
    const next = result.missing.find((m) => m.key !== cat) ||
      (result.complete ? null : CATEGORIES.find((c) => c.key !== cat && result.errors.some((e) => e.parts.includes(c.key))));
    const nextBox = $('next-step');
    if (build[cat] && next) {
      nextBox.replaceChildren(el('button', {
        type: 'button', class: 'button-secondary', 'data-focus': 'next-step',
        onclick: () => showCategory(next.key, true),
      }, `Next: ${next.label} →`));
    } else if (build[cat] && result.complete) {
      nextBox.replaceChildren(el('a', { href: '#status', class: 'button-secondary', onclick: (ev) => {
        ev.preventDefault(); $('status-title').focus();
      } }, 'Review build and add to basket →'));
    } else {
      nextBox.replaceChildren();
    }
  }

  // Buttons that remove the already-chosen parts a candidate conflicts with.
  function conflictActions(cat, p, errs) {
    const build = currentBuild();
    const others = [...new Set(errs.flatMap((e) => e.parts))].filter((k) => k !== cat && build[k]);
    if (!others.length) return null;
    return el('div', { class: 'conflict-actions' }, others.map((k) => el('button', {
      type: 'button', class: 'button-secondary button-small', 'data-focus': `conflict:${p.id}:${k}`,
      onclick: () => removeCategory(k, `part:${p.id}`),
    }, isMulti(k) ? `Remove all ${categoryLabel(k).replace(/ \(.*\)/, '').toLowerCase()}` : `Remove ${build[k].model}`)));
  }

  function partCard(cat, p, errs, count) {
    const warnId = `warn-${p.id}`;
    const multi = isMulti(cat);
    const selected = count > 0;
    const classes = ['part'];
    if (selected) classes.push('is-selected');
    if (errs.length && !selected) classes.push('is-incompatible');

    let actions;
    if (multi && selected) {
      // Quantity stepper: remove one / add another.
      const canAdd = errs.length === 0;
      actions = el('div', { class: 'stepper', role: 'group', 'aria-label': `Quantity of ${p.model}` },
        el('button', {
          type: 'button', class: 'stepper-btn', 'data-focus': `minus:${p.id}`,
          onclick: () => removeOne(cat, p.id),
        }, el('span', { 'aria-hidden': 'true' }, '−'), hidden(`Remove one ${p.model}`)),
        el('span', { class: 'stepper-count' }, `${count} in build`),
        el('button', {
          type: 'button', class: 'stepper-btn', 'data-focus': `part:${p.id}`,
          'aria-disabled': canAdd ? null : 'true', 'aria-describedby': canAdd ? null : warnId,
          onclick: () => addOne(cat, p.id),
        }, el('span', { 'aria-hidden': 'true' }, '+'), hidden(`Add another ${p.model}`)));
    } else if (selected) {
      actions = el('button', {
        type: 'button', class: 'button-select is-selected', 'data-focus': `part:${p.id}`,
        onclick: () => removeCategory(cat),
      }, 'Remove', hidden(` ${p.model}`));
    } else {
      actions = el('button', {
        type: 'button', class: 'button-select', 'data-focus': `part:${p.id}`,
        'aria-disabled': errs.length ? 'true' : null, 'aria-describedby': errs.length ? warnId : null,
        onclick: () => (multi ? addOne(cat, p.id) : selectPart(cat, p.id)),
      }, errs.length ? 'Not compatible' : multi ? 'Add' : 'Select', hidden(` ${p.model}`));
    }

    let warning = null;
    if (errs.length && selected) {
      warning = el('p', { class: 'limit-hint', id: warnId }, 'You cannot add more: ', errs.map((e) => e.message).join(' '));
    } else if (errs.length) {
      warning = el('div', { class: 'part-warning', id: warnId },
        el('span', { 'aria-hidden': 'true' }, '⚠'),
        el('div', null,
          el('strong', null, 'Does not work with your build: '),
          errs.length === 1 ? errs[0].message : el('ul', null, errs.map((e) => el('li', null, e.message))),
          conflictActions(cat, p, errs)));
    }

    return el('li', { class: classes.join(' ') },
      el('div', null,
        el('h3', { class: 'part-title' }, el('span', { class: 'part-vendor' }, p.vendor), p.model),
        el('ul', { class: 'spec-list', 'aria-label': 'Specifications' },
          specs(cat, p).filter(Boolean).map((s) => (typeof s === 'string'
            ? el('li', null, s) : el('li', { class: s.warn ? 'spec-warn' : s.ok ? 'spec-ok' : null }, s.text)))),
        p.notes ? el('p', { class: 'part-notes' }, p.notes) : null),
      el('div', { class: 'part-side' },
        el('p', { class: 'price' }, formatOre(p.purchase_price_ore || 0),
          el('span', { class: 'price-note' }, `${formatOre(withVat(p.purchase_price_ore || 0))} incl. VAT${multi ? ' each' : ''}`)),
        selected && !multi ? el('span', { class: 'selected-flag' }, '✓ In your build') : null,
        actions),
      warning);
  }

  function renderStatus(build, result) {
    const panel = $('status');
    const hasProblems = !result.complete;
    panel.classList.toggle('is-warning', hasProblems);
    panel.classList.toggle('is-ok', !hasProblems);

    const title = result.errors.length ? 'Parts are not compatible'
      : result.missing.length ? 'Your build is not complete' : 'Ready for the sleigh!';
    $('status-title').replaceChildren(
      decorativeIcon(hasProblems ? 'bauble-worried' : 'bauble-happy', 'status-icon'),
      el('span', null, title));
    $('status-title').setAttribute('tabindex', '-1');

    const body = [];
    if (result.errors.length) {
      body.push(el('h3', null, `Problems to fix (${result.errors.length})`),
        el('ul', { class: 'issue-list' }, result.errors.map((e) => el('li', null, e.message))));
    }
    if (result.missing.length) {
      body.push(el('h3', null, `Missing parts (${result.missing.length})`),
        el('ul', { class: 'issue-list' }, result.missing.map((m) => el('li', null,
          el('a', { href: '#catalog-title', onclick: (ev) => { ev.preventDefault(); showCategory(m.key, true); } },
            `Choose ${m.label.toLowerCase()}`),
          m.reason ? ` – ${m.reason}` : ''))));
    }
    if (!hasProblems) {
      body.push(el('p', { class: 'status-ok-text' }, 'All parts work together and nothing is missing. Your computer can be added to the basket.'));
    }
    if (result.notes.length) {
      body.push(el('div', { class: 'notes' }, el('h3', null, 'Good to know'),
        el('ul', null, result.notes.map((n) => el('li', null, n.message)))));
    }
    $('status-body').replaceChildren(...body);

    const total = buildTotalOre(build);
    $('power-need').textContent = build.cpu || build.gpu ? `${requiredPowerW(build)} W` : '–';
    $('power-rec').textContent = build.cpu || build.gpu ? `${recommendedPowerW(build)} W or more` : '–';
    $('total-ex').textContent = total ? formatOre(total) : '–';
    $('total-inc').textContent = total ? formatOre(withVat(total)) : '–';

    // aria-disabled (not disabled) keeps the button focusable so the reason is discoverable.
    $('add-to-basket').setAttribute('aria-disabled', String(!result.complete));
    $('add-hint').textContent = result.complete
      ? ''
      : 'You can add the computer to the basket when all required parts are selected and compatible.';
  }

  function statusSummary(result) {
    if (result.complete) return 'The build is complete and compatible. You can add it to the basket.';
    const parts = [];
    if (result.errors.length) parts.push(plural(result.errors.length, 'compatibility problem', 'compatibility problems'));
    if (result.missing.length) parts.push(plural(result.missing.length, 'missing part', 'missing parts'));
    return `Build status: ${parts.join(' and ')}.`;
  }

  // ---------- actions ----------
  function showCategory(key, moveFocus) {
    state.active = key;
    state.search = '';
    $('search').value = '';
    render();
    if (moveFocus) $('catalog-title').focus();
  }

  // Incompatible parts cannot be chosen; explain why instead.
  function refuse(cat, id) {
    const errs = candidateErrors(cat, state.byId.get(id));
    if (!errs.length) return false;
    announce(`${state.byId.get(id).model} cannot be added: ${errs.map((e) => e.message).join(' ')}`);
    return true;
  }

  function selectPart(cat, id) {
    if (refuse(cat, id)) return;
    state.build[cat] = id;
    const result = render();
    announce(`${state.byId.get(id).model} selected as ${categoryLabel(cat).toLowerCase()}. ${statusSummary(result)}`);
  }

  function addOne(cat, id) {
    if (refuse(cat, id)) return;
    state.build[cat] = [...(state.build[cat] || []), id];
    const result = render();
    const n = countInBuild(cat, id);
    announce(`${state.byId.get(id).model} added${n > 1 ? `, ${n} in build` : ''}. ${slotSummary(cat, currentBuild())}. ${statusSummary(result)}`);
  }

  function removeOne(cat, id) {
    const list = [...(state.build[cat] || [])];
    const i = list.lastIndexOf(id);
    if (i < 0) return;
    list.splice(i, 1);
    if (list.length) state.build[cat] = list;
    else delete state.build[cat];
    const n = countInBuild(cat, id);
    // If the last one was removed, keep focus on the card's "Add" button.
    const result = render(n ? null : `part:${id}`);
    announce(`One ${state.byId.get(id).model} removed${n ? `, ${n} left` : ''}. ${statusSummary(result)}`);
  }

  function removeCategory(cat, focusKey) {
    const value = state.build[cat];
    if (!value) return;
    const name = isMulti(cat) ? categoryLabel(cat).toLowerCase() : state.byId.get(value).model;
    delete state.build[cat];
    const result = render(focusKey || null);
    announce(`${name} removed from your build. ${statusSummary(result)}`);
  }

  function addToBasket() {
    const build = currentBuild();
    const result = checkBuild(build);
    if (!result.complete) {
      announce(`The computer cannot be added yet. ${statusSummary(result)}`);
      $('status-title').focus();
      return;
    }
    const parts = [];
    for (const c of CATEGORIES) {
      const value = build[c.key];
      for (const p of c.multi ? value || [] : value ? [value] : []) {
        parts.push({ key: c.key, category: c.label, id: p.id, name: partLabel(p), price_ore: p.purchase_price_ore || 0 });
      }
    }
    state.basket.push({ id: Date.now().toString(36), parts, total_ore: buildTotalOre(build) });
    state.build = {};
    state.active = 'cpu';
    render();
    openBasket('Computer added to your basket.');
  }

  // ---------- basket & checkout ----------
  // Steps: basket (review) -> checkout (delivery address, place order) -> confirmation.
  function renderBasketCount() {
    const n = state.basket.length;
    $('basket-count').textContent = n;
    $('basket-count-text').textContent = n === 1 ? 'computer' : 'computers';
  }

  const basketTotal = () => state.basket.reduce((s, i) => s + i.total_ore, 0);

  // ["Memory (RAM): 2× G.Skill …", …]
  function groupBasketParts(parts) {
    const groups = new Map();
    for (const p of parts) {
      const k = `${p.category}|${p.id}`;
      const g = groups.get(k) || { ...p, n: 0 };
      g.n += 1;
      groups.set(k, g);
    }
    return [...groups.values()].map((g) => `${g.category}: ${g.n > 1 ? `${g.n}× ` : ''}${g.name}`);
  }

  function totalsList(total) {
    return el('dl', { class: 'totals' },
      el('div', null, el('dt', null, 'Total excl. VAT'), el('dd', null, formatOre(total))),
      el('div', null, el('dt', null, 'VAT (25%)'), el('dd', null, formatOre(withVat(total) - total))),
      el('div', { class: 'grand-total' }, el('dt', null, 'Total incl. VAT'), el('dd', null, formatOre(withVat(total)))));
  }

  function setActions(primaryLabel, primaryHandler, secondaryLabel, secondaryHandler) {
    const primary = $('checkout');
    const secondary = $('continue-shopping');
    primary.hidden = !primaryLabel;
    primary.textContent = primaryLabel || '';
    primary.removeAttribute('aria-disabled');
    primary.onclick = primaryHandler || null;
    secondary.textContent = secondaryLabel;
    secondary.onclick = secondaryHandler;
  }

  const closeBasket = () => $('basket-dialog').close();
  const backToBasket = () => { renderBasket(); focusDialogTop(); };

  function focusDialogTop() {
    $('basket-title').setAttribute('tabindex', '-1');
    $('basket-title').focus();
  }

  function renderBasket(message) {
    $('basket-title').textContent = 'Your basket';
    const nodes = [];
    if (message) nodes.push(el('p', { class: 'confirmation', role: 'status' }, message));

    if (state.basket.length === 0) {
      nodes.push(el('p', { class: 'basket-empty' }, 'Your basket is empty. Finish a computer build to add it here.'));
      $('basket-body').replaceChildren(...nodes);
      setActions(null, null, 'Continue shopping', closeBasket);
      return;
    }

    nodes.push(
      ...state.basket.map((item, idx) => el('section', { class: 'basket-item', 'aria-labelledby': `basket-item-${idx}` },
        el('div', { class: 'basket-item-head' },
          el('h3', { id: `basket-item-${idx}` }, `Custom computer ${idx + 1}`),
          el('div', { class: 'basket-item-actions' },
            el('span', { class: 'price' }, formatOre(withVat(item.total_ore))),
            el('button', {
              type: 'button', class: 'button-secondary button-small',
              onclick: () => {
                state.basket.splice(idx, 1);
                save();
                renderBasketCount();
                renderBasket(`Custom computer ${idx + 1} removed from the basket.`);
                $('close-basket').focus();
              },
            }, 'Remove', hidden(` custom computer ${idx + 1}`)))),
        el('ul', null, groupBasketParts(item.parts).map((t) => el('li', null, t))))),
      totalsList(basketTotal()));
    $('basket-body').replaceChildren(...nodes);
    setActions('Check out', startCheckout, 'Continue shopping', closeBasket);
  }

  function openBasket(message) {
    renderBasket(message);
    const dialog = $('basket-dialog');
    if (!dialog.open) dialog.showModal();
    focusDialogTop();
  }

  // ---------- checkout: assembly, delivery and Christmas Eve time slot ----------
  const checkout = { user: null, assembly: false, method: null, slot: null, offer: null, loading: false };

  async function loadSlots() {
    checkout.loading = true;
    try {
      checkout.offer = await window.Shop.api(`/api/delivery/slots?computers=${state.basket.length}&assembly=${checkout.assembly ? 1 : 0}`);
      // Drop a chosen slot that no longer fits (e.g. after switching to assembled computers, which take more room).
      const chosen = checkout.offer.slots.find((s) => s.id === checkout.slot);
      if (!chosen || !chosen.available) checkout.slot = null;
      if (!checkout.offer.deliverable && checkout.method === 'home') checkout.method = null;
    } finally {
      checkout.loading = false;
    }
  }

  // Logged-in customers choose assembly and delivery; guests are asked to log in or create an account.
  async function startCheckout() {
    if (state.basket.length === 0) return;
    const user = await window.Shop.me(true);
    const next = encodeURIComponent('/#basket');
    $('basket-title').textContent = 'Check out';

    if (!user) {
      $('basket-body').replaceChildren(el('div', { class: 'checkout-login' },
        decorativeIcon('mascot', 'checkout-mascot'),
        el('h3', null, 'Log in to complete your order'),
        el('p', null, 'You need an account so we know where to deliver your computer and so you can collect bonus points. Your basket is saved while you log in.'),
        el('div', { class: 'checkout-login-actions' },
          el('a', { class: 'button-primary', href: `login.html?next=${next}` }, 'Log in'),
          el('a', { class: 'button-secondary', href: `register.html?next=${next}` }, 'Create an account'))));
      setActions(null, null, 'Back to basket', backToBasket);
      focusDialogTop();
      return;
    }

    checkout.user = user;
    $('basket-body').replaceChildren(el('p', { class: 'hint', role: 'status' }, 'Checking when Santa passes your home…'));
    try {
      await loadSlots();
    } catch (err) {
      if (err.status === 401) { window.Shop.me(true); startCheckout(); return; }
      $('basket-body').replaceChildren(el('p', { class: 'form-alert', role: 'alert' }, err.message));
      return;
    }
    renderCheckout();
    setActions('Place order', placeOrder, 'Back to basket', backToBasket);
    focusDialogTop();
  }

  function radio(name, value, checked, label, description, { disabled = false, focusKey } = {}) {
    const id = `${name}-${value}`.replace(/[^a-z0-9-]/gi, '-');
    const descId = description ? `${id}-desc` : null;
    return el('div', { class: `choice${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}` },
      el('input', {
        type: 'radio', name, id, value, checked: checked || null, disabled: disabled || null,
        'aria-describedby': descId, 'data-focus': focusKey || id,
      }),
      el('label', { for: id }, el('span', { class: 'choice-label' }, label),
        description ? el('span', { class: 'choice-desc', id: descId }, description) : null));
  }

  function checkoutTotals() {
    const partsEx = basketTotal();
    const fees = checkout.offer || { assembly_fee_ore: 0, delivery_fee_ore: 0 };
    const assemblyEx = checkout.assembly ? fees.assembly_fee_ore * state.basket.length : 0;
    const deliveryEx = checkout.method === 'home' ? fees.delivery_fee_ore : 0;
    const ex = partsEx + assemblyEx + deliveryEx;
    return { partsEx, assemblyEx, deliveryEx, ex, inc: withVat(ex), points: Math.floor(withVat(ex) / 1000) };
  }

  function renderCheckout() {
    const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focus : null;
    const user = checkout.user;
    const offer = checkout.offer;
    const n = state.basket.length;
    const fee = offer.assembly_fee_ore;
    const totals = checkoutTotals();
    const computersText = n === 1 ? 'your computer' : `your ${n} computers`;

    const assemblySection = el('fieldset', { class: 'checkout-section choice-group' },
      el('legend', null, '1. Assembly'),
      radio('assembly', 'no', !checkout.assembly, 'No thanks – send the parts in their boxes', 'Build it yourself. Free.'),
      radio('assembly', 'yes', checkout.assembly, `Assemble ${computersText} for me (+${formatOre(fee)} per computer excl. VAT)`,
        `Our elves build, cable-manage and test it, so it is ready to use. ${formatOre(withVat(fee))} incl. VAT per computer.`));

    const homeDesc = offer.deliverable
      ? `Free. Santa passes ${offer.zone.name} on 24 December – choose a time below.`
      : offer.zone && checkout.assembly
        ? `${offer.reason} Computers sent as parts in boxes take less room – choose “No thanks” above to check again.`
        : offer.reason;
    const deliverySection = el('fieldset', { class: 'checkout-section choice-group' },
      el('legend', null, '2. Delivery'),
      radio('delivery', 'home', checkout.method === 'home', 'Home delivery by Santa\'s sleigh on Christmas Eve', homeDesc, { disabled: !offer.deliverable }),
      radio('delivery', 'pickup', checkout.method === 'pickup', 'Collect in store', 'Ready for collection before Christmas Eve. Free.'));

    let slotSection = null;
    if (checkout.method === 'home') {
      const zoneSlots = offer.slots;
      slotSection = el('fieldset', { class: 'checkout-section choice-group slot-group', id: 'slot-group' },
        el('legend', null, '3. Delivery time on 24 December'),
        el('address', { class: 'delivery-address' },
          `${user.first_name} ${user.last_name}`, el('br'), user.street, el('br'), `${user.postal_code} ${user.city}`, el('br'), user.country),
        el('p', { class: 'hint' }, 'Wrong address? ', el('a', { href: 'account.html#profile' }, 'Change it on your account page'), ' – your basket is saved.'),
        el('p', { class: 'slot-intro' },
          `The sleigh passes ${offer.zone.name} during these times. Your order needs ${offer.units_needed} of ${zoneSlots[0].capacity_units} spaces in the sleigh`,
          checkout.assembly ? ' (assembled computers take more room).' : '.'),
        el('div', { class: 'time-slots' }, zoneSlots.map((s) => radio('slot', s.id, checkout.slot === s.id, s.label,
          s.available ? `${s.remaining_units} of ${s.capacity_units} spaces left in the sleigh` : `Unavailable – ${s.reason.toLowerCase()}`,
          { disabled: !s.available, focusKey: `slot-${s.id}` }))));
    }

    const summary = el('section', { class: 'checkout-section', 'aria-labelledby': 'summary-heading' },
      el('h3', { id: 'summary-heading' }, `${slotSection ? '4' : '3'}. Order summary`),
      el('dl', { class: 'totals' },
        el('div', null, el('dt', null, `${plural(n, 'computer', 'computers')} (parts)`), el('dd', null, formatOre(totals.partsEx))),
        checkout.assembly ? el('div', null, el('dt', null, 'Assembly'), el('dd', null, formatOre(totals.assemblyEx))) : null,
        el('div', null, el('dt', null, 'Delivery'), el('dd', null, checkout.method === 'home' && totals.deliveryEx ? formatOre(totals.deliveryEx) : 'Free')),
        el('div', null, el('dt', null, 'VAT (25%)'), el('dd', null, formatOre(totals.inc - totals.ex))),
        el('div', { class: 'grand-total' }, el('dt', null, 'Total incl. VAT'), el('dd', null, formatOre(totals.inc)))),
      el('p', { class: 'points-preview' }, decorativeIcon('sparkle', 'inline-sparkle'), `You will earn ${totals.points} bonus points with this order.`));

    $('basket-body').replaceChildren(...[assemblySection, deliverySection, slotSection, summary,
      el('div', { id: 'checkout-error', class: 'form-alert', role: 'alert', tabindex: '-1', hidden: true })].filter(Boolean));

    for (const input of $('basket-body').querySelectorAll('input[type="radio"]')) {
      input.addEventListener('change', onCheckoutChange);
    }
    if (focused) {
      const target = $('basket-body').querySelector(`[data-focus="${CSS.escape(focused)}"]`);
      if (target) target.focus();
    }
  }

  async function onCheckoutChange(e) {
    const { name, value } = e.target;
    if (name === 'assembly') {
      checkout.assembly = value === 'yes';
      try { await loadSlots(); } catch { /* keep the previous offer */ }
    } else if (name === 'delivery') {
      checkout.method = value;
      if (value === 'home') {
        try { await loadSlots(); } catch { /* keep the previous offer */ }
      }
    } else if (name === 'slot') {
      checkout.slot = value;
    }
    renderCheckout();
    if (name === 'delivery' && value === 'home') announce(`Choose a delivery time. ${checkout.offer.slots.filter((s) => s.available).length} times available.`);
  }

  function checkoutError(message, focusSelector) {
    const box = $('checkout-error');
    box.textContent = message;
    box.hidden = false;
    const target = focusSelector && $('basket-body').querySelector(focusSelector);
    (target || box).focus();
    if (target) announce(message);
  }

  async function placeOrder() {
    const btn = $('checkout');
    if (btn.getAttribute('aria-disabled') === 'true') return;
    if (!checkout.method) {
      checkoutError('Choose home delivery or collection in store.', 'input[name="delivery"]:not([disabled])');
      return;
    }
    if (checkout.method === 'home' && !checkout.slot) {
      checkoutError('Choose a delivery time on 24 December.', 'input[name="slot"]:not([disabled])');
      return;
    }
    window.Shop.setBusy(btn, true, 'Placing order…');
    const labelToKey = Object.fromEntries(CATEGORIES.map((c) => [c.label, c.key]));
    // { cpu: 'id', ram: ['id', 'id'], storage: ['id'], ... } – prices are recalculated by the server.
    const computers = state.basket.map((item) => {
      const parts = {};
      for (const p of item.parts) {
        const key = p.key || labelToKey[p.category];
        if (isMulti(key)) (parts[key] = parts[key] || []).push(p.id);
        else parts[key] = p.id;
      }
      return { parts };
    });
    const delivery = checkout.method === 'home' ? { method: 'home', slot: checkout.slot } : { method: 'pickup' };
    try {
      const order = await window.Shop.api('/api/orders', { method: 'POST', body: { computers, assembly: checkout.assembly, delivery } });
      state.basket = [];
      save();
      renderBasketCount();
      window.Shop.me(true).then(() => window.Shop.renderAccountLink());
      $('basket-title').textContent = 'Thank you!';
      const home = order.delivery && order.delivery.method === 'home';
      $('basket-body').replaceChildren(el('div', { class: 'confirmation', role: 'status' },
        el('h3', null, 'Your order is confirmed!'),
        el('p', null, `Order number ${order.order_number}. Total ${formatOre(order.total_inc_vat_ore)} incl. VAT.`),
        el('p', null, home
          ? `Santa will deliver it to your home on 24 December between ${order.delivery.slot_label.replace('–', ' and ')}.`
          : 'Collect it in store before Christmas Eve.'),
        checkout.assembly ? el('p', null, 'Our elves will assemble and test your computer first.') : null,
        el('p', null, `You earned ${order.points_earned} bonus points and now have ${order.bonus_points} points.`),
        el('p', { class: 'confirmation-links' },
          home ? el('a', { class: 'button-primary', href: `track.html?order=${encodeURIComponent(order.order_number)}` }, 'Track your delivery') : null,
          el('a', { href: 'account.html#orders' }, 'View your orders'))));
      checkout.method = null;
      checkout.slot = null;
      checkout.assembly = false;
      setActions(null, null, 'Continue shopping', closeBasket);
      focusDialogTop();
    } catch (err) {
      window.Shop.setBusy(btn, false);
      if (err.status === 401) {
        startCheckout(); // session expired – show the log-in step again
        return;
      }
      if (err.status === 409) {
        // The slot filled up while the customer was choosing: refresh the times.
        try { await loadSlots(); renderCheckout(); } catch { /* ignore */ }
        checkoutError(err.message, 'input[name="slot"]:not([disabled])');
        return;
      }
      checkoutError(err.message);
    }
  }

  // ---------- init ----------
  async function init() {
    let data;
    try {
      const res = await fetch('parts.txt', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = JSON.parse(await res.text());
    } catch (err) {
      $('main').replaceChildren(el('div', { class: 'error-page', role: 'alert' },
        el('h2', null, 'The product list could not be loaded'),
        el('p', null, `Start the site with "node server.js" and open http://localhost:8080. (${err.message})`)));
      return;
    }

    for (const c of CATEGORIES) {
      state.parts[c.key] = Array.isArray(data[c.key]) ? data[c.key] : [];
      for (const p of state.parts[c.key]) state.byId.set(p.id, p);
    }
    catalogMax.ramSlots = Math.max(0, ...state.parts.motherboard.map((m) => m.ram_slots || 0));
    catalogMax.m2 = Math.max(0, ...state.parts.motherboard.map((m) => m.m2_slots || 0));
    catalogMax.bays25 = Math.max(0, ...state.parts.case.map(caseBays25));
    load();

    $('only-compatible').addEventListener('change', (e) => { state.onlyCompatible = e.target.checked; render(); });
    let searchTimer;
    $('search').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.search = e.target.value; render(); }, 250);
    });
    $('sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
    $('reset-build').addEventListener('click', () => {
      state.build = {};
      state.active = 'cpu';
      render();
      announce('Build cleared.');
    });
    $('add-to-basket').addEventListener('click', addToBasket);
    $('basket-button').addEventListener('click', () => openBasket());
    $('close-basket').addEventListener('click', () => $('basket-dialog').close());
    // Return focus to the basket button when the dialog closes (also on Escape).
    $('basket-dialog').addEventListener('close', () => $('basket-button').focus());

    render();
    // Coming back from log in / register during checkout (?next=/#basket): reopen the basket.
    if (location.hash === '#basket' && state.basket.length) {
      history.replaceState(null, '', location.pathname);
      openBasket();
    }
  }

  init();
})();
