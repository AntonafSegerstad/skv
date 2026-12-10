'use strict';
/* Kretsverket – klient. Ren JavaScript, inga beroenden. All data visas via textnoder (ingen innerHTML). */
(function () {
  // ---------------------------------------------------------------- hjälpmedel
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'disabled' || k === 'value') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const kr = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
  const price = (ore) => (typeof ore === 'number' ? kr.format(ore / 100) : 'Pris saknas');
  const dateFmt = new Intl.DateTimeFormat('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  const fmtDate = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const s = dateFmt.format(new Date(y, m - 1, d));
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(16).slice(2));

  const store = {
    get(key, fallback) {
      try {
        const v = sessionStorage.getItem(key);
        return v ? JSON.parse(v) : fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        sessionStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* lagring kan vara avstängd; valen finns kvar i minnet */
      }
    },
  };

  const statusEl = document.getElementById('status');
  let announceTimer;
  // KR-061: statusmeddelanden läses upp utan att fokus flyttas.
  function announce(msg) {
    clearTimeout(announceTimer);
    statusEl.textContent = '';
    announceTimer = setTimeout(() => (statusEl.textContent = msg), 60);
  }

  async function api(method, url, body) {
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
      });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = { error: 'Servern svarade med ett oväntat format.' };
      }
      return { ok: res.ok, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: { error: 'Kunde inte nå servern. Kontrollera anslutningen och försök igen.' } };
    }
  }

  // ---------------------------------------------------------------- tillstånd
  const CATS = [
    { key: 'cpu', label: 'Processor', plural: 'processorer' },
    { key: 'motherboard', label: 'Moderkort', plural: 'moderkort' },
    { key: 'ram', label: 'Minne', plural: 'minnen' },
    { key: 'gpu', label: 'Grafikkort', plural: 'grafikkort' },
    { key: 'storage', label: 'Lagring', plural: 'lagringsenheter' },
    { key: 'psu', label: 'Nätaggregat', plural: 'nätaggregat' },
    { key: 'case', label: 'Chassi', plural: 'chassin' },
  ];
  const CAT_LABEL = Object.fromEntries(CATS.map((c) => [c.key, c.label]));
  const MAX_STORAGE = 4;
  const MAX_RAM_KITS = 4;
  const kitModules = (ram) => {
    const m = /^(\d+)\s*x/i.exec((ram && ram.kit) || '');
    return m ? Number(m[1]) : null;
  };
  const emptyBuild = () => ({ storage: [], ram_count: 1 });

  const state = {
    catalog: null,
    catalogError: null,
    catalogLoading: false,
    byId: new Map(),
    build: store.get('kv_build', emptyBuild()),
    check: null,
    checkError: null,
    open: null, // vilken kategori som har vallistan öppen
    filter: {},
    cart: store.get('kv_cart', []),
    me: undefined, // undefined = okänt, null = utloggad
    checkout: null,
    flash: null,
  };
  if (!Array.isArray(state.build.storage)) state.build.storage = [];
  if (!Number.isInteger(state.build.ram_count)) state.build.ram_count = 1;

  function saveBuild() {
    store.set('kv_build', state.build);
  }
  function saveCart() {
    store.set('kv_cart', state.cart);
    document.getElementById('cart-count').textContent = String(state.cart.length);
  }

  // ---------------------------------------------------------------- router
  const main = document.getElementById('main');
  let lastRoute = null;
  let ordersCache = null;
  let orderCache = {};

  function route() {
    const hash = location.hash.replace(/^#\/?/, '') || 'bygg';
    const [name, arg] = hash.split('/');
    return { name, arg: arg ? decodeURIComponent(arg) : null };
  }
  function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function render() {
    const r = route();
    const routeKey = `${r.name}/${r.arg || ''}`;
    const isNewRoute = routeKey !== lastRoute;
    const activeId = document.activeElement && document.activeElement.id;
    lastRoute = routeKey;
    if (isNewRoute) {
      if (r.name !== 'order') state.justOrdered = null; // tomten visas bara direkt efter beställningen
      ordersCache = null; // hämta orderstatus på nytt vid varje sidbyte
      orderCache = {};
      // ett meddelande som redan visats på en tidigare sida tas bort
      if (state.flash && state.flash.shownOn && state.flash.shownOn !== routeKey) state.flash = null;
    }

    for (const a of document.querySelectorAll('[data-nav]')) {
      const current = a.dataset.nav === r.name || (r.name === 'order' && a.dataset.nav === 'bestallningar') || (r.name === 'kassa' && a.dataset.nav === 'varukorg');
      if (current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    renderHero(false);
    const views = { bygg: viewBuild, varukorg: viewCart, kassa: viewCheckout, konto: viewAccount, bestallningar: viewOrders, order: viewOrder };
    const view = views[r.name] || viewNotFound;
    const content = view(r.arg);
    main.replaceChildren(content);
    const h1 = main.querySelector('h1');
    document.title = `${h1 ? h1.textContent : 'Kretsverket'} – Kretsverket`;
    if (isNewRoute) {
      // Flytta fokus till sidans rubrik vid sidbyte så att skärmläsare får sammanhanget (KR-064).
      if (h1) {
        h1.setAttribute('tabindex', '-1');
        h1.focus({ preventScroll: false });
      }
      window.scrollTo(0, 0);
    } else if (activeId) {
      const el = document.getElementById(activeId);
      if (el) el.focus({ preventScroll: true });
    }
  }
  window.addEventListener('hashchange', render);

  function flashBox() {
    if (!state.flash) return null;
    const f = state.flash;
    if (!f.shownOn) f.shownOn = lastRoute;
    return h('div', { class: `status-box ${f.type}` }, h('p', { text: f.text }));
  }

  // ---------------------------------------------------------------- katalog
  async function loadCatalog() {
    state.catalogLoading = true;
    state.catalogError = null;
    render();
    const r = await api('GET', '/api/catalog');
    state.catalogLoading = false;
    if (!r.ok || !r.data || !r.data.components) {
      // KR-037: begripligt fel och möjlighet att försöka igen.
      state.catalogError = (r.data && r.data.error) || 'Katalogen kunde inte hämtas.';
      announce('Katalogen kunde inte hämtas.');
    } else {
      state.catalog = r.data;
      state.byId = new Map();
      for (const key of Object.keys(r.data.components)) for (const c of r.data.components[key]) state.byId.set(c.id, c);
      if (r.data.meta && r.data.meta.attribution) document.getElementById('attribution').textContent = `Komponentdata: ${r.data.meta.attribution}`;
      runCheck(false);
    }
    render();
  }

  function specs(c) {
    const s = [];
    const add = (v) => v != null && v !== '' && s.push(v);
    switch (c.category) {
      case 'cpu':
        add(`${c.cores} kärnor / ${c.threads} trådar`);
        add(`${c.boost_ghz} GHz`);
        add(`${c.tdp_w} W`);
        add(`Sockel ${c.socket}`);
        break;
      case 'gpu':
        add(`${c.vram_gb} GB`);
        add(`${c.tgp_w} W`);
        add(`Längd ${c.length_mm} mm`);
        add(c.pcie);
        break;
      case 'motherboard':
        add(`Sockel ${c.socket}`);
        add(`Chipset ${c.chipset}`);
        add(c.form_factor);
        add(`${c.ram_type}, ${c.ram_slots} platser`);
        add(`${c.m2_slots} M.2`);
        add(`PCIe ${c.pcie_gen}`);
        break;
      case 'ram':
        add(c.kit);
        add(`${c.speed_mtps} MT/s`);
        add(`CL${c.cas_latency}`);
        add(c.ram_type);
        break;
      case 'storage':
        add(c.capacity_gb >= 1000 ? `${c.capacity_gb / 1000} TB` : `${c.capacity_gb} GB`);
        add(c.interface);
        add(c.form_factor);
        break;
      case 'psu':
        add(`${c.wattage_w} W`);
        add(c.efficiency);
        add(c.modular);
        break;
      case 'case':
        add(c.form_factor);
        add(`Moderkort: ${(c.supports_form_factors || []).join(', ')}`);
        add(`Grafikkort upp till ${c.max_gpu_length_mm} mm`);
        break;
    }
    if (c.performance_tier) add(`Prestanda: ${c.performance_tier}`);
    return s.join(' · ');
  }
  const partName = (c) => `${c.vendor ? c.vendor + ' ' : ''}${c.model}`;

  // ---------------------------------------------------------------- bygglista
  function buildPayload() {
    const b = {};
    for (const { key } of CATS) b[key] = key === 'storage' ? state.build.storage.slice() : state.build[key] || null;
    b.ram_count = state.build.ram_count || 1;
    return b;
  }

  let checkSeq = 0;
  async function runCheck(announceResult = true) {
    const seq = ++checkSeq;
    const r = await api('POST', '/api/build/check', { build: buildPayload() });
    if (seq !== checkSeq) return; // ett nyare anrop har gjorts
    if (!r.ok) {
      state.check = null;
      state.checkError = (r.data && r.data.error) || 'Kontrollen kunde inte köras.';
      if (announceResult) announce('Kontrollen av bygget kunde inte köras. Dina val finns kvar.');
    } else {
      state.check = r.data;
      state.checkError = null;
      if (announceResult) announce(checkSummary(r.data));
    }
    if (route().name === 'bygg') render();
  }

  function checkSummary(c) {
    const parts = [];
    if (c.invalid.length) parts.push(`${c.invalid.length} ogiltig${c.invalid.length > 1 ? 'a' : ''} del${c.invalid.length > 1 ? 'ar' : ''}`);
    if (c.conflicts.length) parts.push(`${c.conflicts.length} konflikt${c.conflicts.length > 1 ? 'er' : ''}`);
    if (c.missing.length) parts.push(`${c.missing.length} kategori${c.missing.length > 1 ? 'er' : ''} saknas`);
    if (c.unknown.length) parts.push(`${c.unknown.length} kontroll${c.unknown.length > 1 ? 'er' : ''} kan inte bedömas`);
    if (!parts.length) return 'Bygget är komplett och kompatibelt.';
    return `Bygget kontrollerat: ${parts.join(', ')}.`;
  }

  function choose(cat, id, replaceId) {
    state.flash = null;
    // Katalogens kompatibilitetsregler: utgråade delar kan inte väljas.
    const blockedReason = state.check && state.check.blocked && state.check.blocked[id];
    if (blockedReason && !replaceId) {
      announce(`${partName(state.byId.get(id))} passar inte med ditt bygge. ${blockedReason}`);
      return;
    }
    if (cat === 'storage' && replaceId) {
      const i = state.build.storage.indexOf(replaceId);
      if (i >= 0) state.build.storage[i] = id;
      announce(`${partName(state.byId.get(id))} ersätter ${partName(state.byId.get(replaceId))}.`);
    } else if (cat === 'storage') {
      if (state.build.storage.length >= MAX_STORAGE) {
        announce(`Du kan välja högst ${MAX_STORAGE} lagringsenheter.`);
        return;
      }
      state.build.storage.push(id);
      announce(`${partName(state.byId.get(id))} har lagts till i bygglistan.`);
    } else {
      const old = state.build[cat];
      state.build[cat] = id;
      announce(`${partName(state.byId.get(id))} ${old ? 'ersätter tidigare val' : 'har lagts till'} som ${CAT_LABEL[cat].toLowerCase()}.`);
      state.open = null;
    }
    saveBuild();
    render();
    runCheck();
    if (cat !== 'storage') focusLater(`toggle-${cat}`);
  }
  function removePart(cat, index) {
    state.flash = null;
    if (cat === 'storage') state.build.storage.splice(index, 1);
    else delete state.build[cat];
    if (cat === 'ram') state.build.ram_count = 1;
    saveBuild();
    announce(`${CAT_LABEL[cat]} har tagits bort ur bygglistan.`);
    render();
    runCheck();
    focusLater(`toggle-${cat}`);
  }
  /** Högsta antal minneskit som valt moderkort har plats för. */
  function maxRamKits() {
    const mb = state.byId.get(state.build.motherboard);
    const ram = state.byId.get(state.build.ram);
    const per = kitModules(ram);
    if (!mb || !per || !Number.isInteger(mb.ram_slots)) return 1;
    return Math.max(1, Math.min(MAX_RAM_KITS, Math.floor(mb.ram_slots / per)));
  }
  function setRamCount(n) {
    state.build.ram_count = n;
    saveBuild();
    announce(`Antal minneskit: ${n}.`);
    render();
    runCheck();
  }
  function clearBuild(message) {
    state.build = emptyBuild();
    state.open = null;
    saveBuild();
    if (message) announce(message);
    render();
    runCheck(false);
  }
  async function randomize() {
    state.flash = null;
    const r = await api('POST', '/api/build/random');
    if (!r.ok || !r.data || !r.data.build) {
      state.flash = { type: 'bad', text: (r.data && r.data.error) || 'Det gick inte att slumpa fram ett bygge. Försök igen.' };
      render();
      return;
    }
    state.build = { ...emptyBuild(), ...r.data.build };
    state.open = null;
    saveBuild();
    state.flash = { type: 'ok', text: '🎲 Ett slumpat, kompatibelt bygge har laddats in. Byt gärna delar eller slumpa igen.' };
    announce('Ett slumpat bygge har laddats in i bygglistan.');
    render();
    runCheck(false);
    focusLater('random-build');
  }
  function focusLater(id) {
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el) el.focus();
    });
  }

  function problemPartsSet() {
    const s = new Set();
    if (state.check) {
      for (const c of state.check.conflicts) c.parts.forEach((p) => s.add(p));
      for (const i of state.check.invalid) s.add(i.id);
    }
    return s;
  }

  // Cyberpunk-animation överst på startsidan. Stillbild vid minskad rörelse eller paus (WCAG 2.2.2).
  function heroBanner() {
    const paused = !!store.get('kv_hero_paused', false);
    const img = h('img', {
      src: paused ? '/hero-build-static.svg' : '/hero-build.svg',
      alt: 'Cyberpunk-animation: en dator byggs ihop del för del i neonljus och startar med texten System online.',
      width: '800',
      height: '300',
      class: 'hero-img',
    });
    const picture = h(
      'picture',
      {},
      paused ? null : h('source', { srcset: '/hero-build-static.svg', media: '(prefers-reduced-motion: reduce)' }),
      img
    );
    return h(
      'div',
      { class: 'hero' },
      picture,
      h(
        'button',
        {
          type: 'button',
          class: 'hero-toggle',
          id: 'hero-toggle',
          'aria-pressed': paused ? 'true' : 'false',
          onclick: () => {
            store.set('kv_hero_paused', !paused);
            announce(paused ? 'Animationen spelas.' : 'Animationen är pausad.');
            renderHero(true);
            focusLater('hero-toggle');
          },
        },
        paused ? '▶ Spela animation' : '❚❚ Pausa animation'
      )
    );
  }

  // Animationen ligger i det gröna sidhuvudet och visas bara på startsidan. Den byggs bara om när
  // sidan byts eller pausläget ändras, så att den inte startar om vid varje klick i bygglistan.
  let heroShown = false;
  function renderHero(force) {
    const slot = document.getElementById('header-hero');
    if (!slot) return;
    const show = route().name === 'bygg';
    if (!show) {
      if (heroShown) slot.replaceChildren();
      heroShown = false;
      return;
    }
    if (heroShown && !force) return;
    slot.replaceChildren(heroBanner());
    heroShown = true;
  }

  function viewBuild() {
    const content = [h('h1', { text: 'Bygg din dator' })];
    content.push(
      h('p', {}, 'Välj en del i varje kategori. Vi kontrollerar direkt att delarna passar ihop och visar vad som saknas. När bygget är komplett och kompatibelt kan du lägga det i varukorgen.')
    );
    const flash = flashBox();
    if (flash) content.push(flash);

    if (state.catalogError) {
      content.push(
        h(
          'div',
          { class: 'status-box bad', role: 'alert' },
          h('h2', { text: 'Katalogen kunde inte hämtas' }),
          h('p', { text: state.catalogError }),
          h('p', { text: 'Dina valda delar finns kvar.' }),
          h('button', { id: 'retry-catalog', type: 'button', onclick: loadCatalog }, 'Försök igen')
        )
      );
      return h('div', {}, content);
    }
    if (!state.catalog) {
      content.push(h('p', { class: 'loading', text: 'Hämtar katalogen …' }));
      return h('div', {}, content);
    }

    const hasAny = CATS.some((c) => (c.key === 'storage' ? state.build.storage.length : state.build[c.key]));
    content.push(
      h(
        'div',
        { class: 'build-toolbar' },
        h('button', { type: 'button', id: 'random-build', class: 'fun', onclick: randomize }, h('span', { 'aria-hidden': 'true' }, '🎲'), ' Slumpa ett bygge'),
        h(
          'button',
          { type: 'button', id: 'clear-build', class: 'secondary', disabled: !hasAny, onclick: () => clearBuild('Bygglistan har tömts.') },
          'Töm bygglistan'
        )
      )
    );
    const problems = problemPartsSet();
    const sections = CATS.map((cat) => categorySection(cat, problems));
    content.push(h('div', { class: 'layout-build' }, h('div', {}, sections), summaryPanel()));
    return h('div', {}, content);
  }

  function categorySection(cat, problems) {
    const items = state.catalog.components[cat.key] || [];
    const selectedIds = cat.key === 'storage' ? state.build.storage : state.build[cat.key] ? [state.build[cat.key]] : [];
    const headId = `cat-${cat.key}`;
    const open = state.open === cat.key;
    const pickerId = `picker-${cat.key}`;

    const selected = selectedIds.length
      ? selectedIds.map((id, i) => {
          const c = state.byId.get(id);
          const bad = problems.has(id) || !c;
          return h(
            'div',
            { class: `selected-part${bad ? ' has-problem' : ''}` },
            h('div', { class: 'part-name' }, c ? partName(c) : `Okänd del (${id})`),
            c ? h('p', { class: 'part-specs', text: `${specs(c)} · ${price(c.purchase_price_ore)}` }) : h('p', { class: 'part-specs', text: 'Delen finns inte i katalogen. Ta bort den och välj en giltig del.' }),
            bad && c ? h('p', { class: 'part-specs' }, h('strong', { text: 'Har en konflikt – se förslag i bygglistan.' })) : null,
            cat.key === 'ram' && c ? ramStepper() : null,
            h(
              'div',
              { class: 'actions' },
              h(
                'button',
                { type: 'button', class: 'danger', id: `remove-${cat.key}-${i}`, onclick: () => removePart(cat.key, i), 'aria-label': `Ta bort ${c ? partName(c) : id}` },
                'Ta bort'
              )
            )
          );
        })
      : [h('p', { class: 'none-selected', text: `Ingen ${cat.label.toLowerCase()} vald.` })];

    const toggleLabel =
      cat.key === 'storage'
        ? `${open ? 'Dölj' : 'Visa'} ${cat.plural} (${items.length})`
        : selectedIds.length
          ? `${open ? 'Dölj' : 'Byt'} ${cat.label.toLowerCase()} – ${items.length} alternativ`
          : `${open ? 'Dölj' : 'Välj'} ${cat.label.toLowerCase()} – ${items.length} alternativ`;

    return h(
      'section',
      { class: 'card', 'aria-labelledby': headId },
      h(
        'div',
        { class: 'category-head' },
        h('h2', { id: headId, text: cat.key === 'storage' ? `${cat.label} (1–${MAX_STORAGE} st)` : cat.label }),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            id: `toggle-${cat.key}`,
            'aria-expanded': open ? 'true' : 'false',
            'aria-controls': pickerId,
            onclick: () => {
              state.open = open ? null : cat.key;
              render();
              if (!open) focusLater(`filter-${cat.key}`);
            },
          },
          toggleLabel
        )
      ),
      cat.key === 'storage' ? storageHint() : null,
      selected,
      open ? picker(cat, items, selectedIds, pickerId) : h('div', { id: pickerId, hidden: true })
    );
  }

  function storageHint() {
    const mb = state.byId.get(state.build.motherboard);
    const used = state.build.storage.length;
    const text = mb
      ? `${used} av högst ${MAX_STORAGE} valda. Moderkortet har ${mb.m2_slots} M.2-platser för NVMe-enheter.`
      : `${used} av högst ${MAX_STORAGE} valda. Välj moderkort för att se hur många M.2-platser som finns.`;
    return h('p', { class: 'hint', text });
  }

  function ramStepper() {
    const n = state.build.ram_count || 1;
    const max = maxRamKits();
    const hint = state.build.motherboard ? `Moderkortet har plats för högst ${max} kit.` : 'Välj moderkort för att kunna lägga till fler kit.';
    return h(
      'div',
      { class: 'qty', role: 'group', 'aria-labelledby': 'ram-qty-label' },
      h('span', { id: 'ram-qty-label', class: 'qty-label', text: 'Antal kit' }),
      h('button', { type: 'button', class: 'secondary qty-btn', id: 'ram-minus', disabled: n <= 1, 'aria-label': 'Ett kit färre', onclick: () => setRamCount(n - 1) }, '−'),
      h('output', { class: 'qty-value', 'aria-live': 'polite', text: String(n) }),
      h('button', { type: 'button', class: 'secondary qty-btn', id: 'ram-plus', disabled: n >= max, 'aria-label': 'Ett kit till', onclick: () => setRamCount(n + 1) }, '+'),
      h('span', { class: 'hint', text: hint })
    );
  }

  function picker(cat, items, selectedIds, pickerId) {
    const listEl = h('ul', { class: 'part-list', 'aria-label': `Alla ${cat.plural}` });
    const countEl = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
    const filterValue = state.filter[cat.key] || '';
    function fillList() {
      const q = (state.filter[cat.key] || '').trim().toLowerCase();
      const shown = items.filter((c) => !q || `${c.vendor} ${c.model} ${specs(c)}`.toLowerCase().includes(q));
      const nBlocked = shown.filter((c) => state.check && state.check.blocked && state.check.blocked[c.id] && !selectedIds.includes(c.id)).length;
      countEl.textContent =
        items.length === 0
          ? 'Inga delar finns i den här kategorin.'
          : `Visar ${shown.length} av ${items.length} ${cat.plural}.${nBlocked ? ` ${nBlocked} passar inte med det du redan valt och är utgråade.` : ''}`;
      listEl.replaceChildren(
        ...shown.map((c) => {
          const isSel = selectedIds.includes(c.id);
          const storageFull = cat.key === 'storage' && state.build.storage.length >= MAX_STORAGE;
          const blockedReason = state.check && state.check.blocked ? state.check.blocked[c.id] : null;
          let btn;
          if (blockedReason && !(isSel && cat.key !== 'storage')) {
            btn = h('button', { type: 'button', id: `pick-${c.id}`, disabled: true, 'aria-describedby': `why-${c.id}` }, 'Passar inte');
          } else if (cat.key === 'storage') {
            btn = h(
              'button',
              { type: 'button', id: `pick-${c.id}`, disabled: storageFull, onclick: () => choose(cat.key, c.id), 'aria-label': `Lägg till ${partName(c)}` },
              'Lägg till'
            );
          } else if (isSel) {
            btn = h('span', { class: 'part-price' }, '✓ Vald');
          } else {
            btn = h(
              'button',
              { type: 'button', id: `pick-${c.id}`, onclick: () => choose(cat.key, c.id), 'aria-label': `${selectedIds.length ? 'Byt till' : 'Välj'} ${partName(c)}` },
              selectedIds.length ? 'Byt till' : 'Välj'
            );
          }
          const blockedShown = blockedReason && !(isSel && cat.key !== 'storage');
          return h(
            'li',
            { class: `part${isSel ? ' is-selected' : ''}${blockedShown ? ' is-blocked' : ''}` },
            h(
              'div',
              {},
              h('div', { class: 'part-name' }, partName(c)),
              h('p', { class: 'part-specs', text: specs(c) }),
              blockedShown ? h('p', { class: 'blocked-reason', id: `why-${c.id}`, text: `Passar inte med ditt bygge: ${blockedReason}` }) : null,
              c.notes && !blockedShown ? h('p', { class: 'part-specs', text: c.notes }) : null
            ),
            h('div', { class: 'part-actions' }, h('span', { class: 'part-price', text: price(c.purchase_price_ore) }), btn)
          );
        })
      );
    }
    const filter = h('input', {
      type: 'search',
      id: `filter-${cat.key}`,
      value: filterValue,
      autocomplete: 'off',
      oninput: (e) => {
        state.filter[cat.key] = e.target.value;
        fillList();
      },
    });
    fillList();
    return h(
      'div',
      { class: 'picker', id: pickerId },
      h('div', { class: 'picker-tools' }, h('div', {}, h('label', { for: `filter-${cat.key}`, text: `Sök bland ${cat.plural}` }), filter)),
      countEl,
      listEl
    );
  }

  function summaryPanel() {
    const c = state.check;
    const lines = [];
    for (const cat of CATS) {
      const ids = cat.key === 'storage' ? state.build.storage : state.build[cat.key] ? [state.build[cat.key]] : [];
      if (!ids.length) lines.push(h('li', {}, h('span', {}, h('span', { class: 'cat', text: cat.label }), h('em', { text: 'Saknas' })), h('span', { text: '–' })));
      for (const id of ids) {
        const p = state.byId.get(id);
        const qty = cat.key === 'ram' ? state.build.ram_count || 1 : 1;
        lines.push(
          h(
            'li',
            {},
            h('span', {}, h('span', { class: 'cat', text: cat.label }), p ? `${qty > 1 ? qty + ' × ' : ''}${p.model}` : `Okänd del (${id})`),
            h('span', { text: p ? price(p.purchase_price_ore * qty) : '–' })
          )
        );
      }
    }
    const boxes = [];
    if (state.checkError) {
      boxes.push(
        h(
          'div',
          { class: 'status-box bad' },
          h('h3', { text: 'Kontrollen kunde inte köras' }),
          h('p', { text: state.checkError }),
          h('button', { type: 'button', id: 'retry-check', onclick: () => runCheck() }, 'Försök igen')
        )
      );
    } else if (!c) {
      boxes.push(h('p', { class: 'loading', text: 'Kontrollerar bygget …' }));
    } else {
      if (c.approved) boxes.push(h('div', { class: 'status-box ok' }, h('h3', { text: '✓ Komplett och kompatibelt' }), h('p', { text: 'Alla kategorier är valda och inga konflikter hittades.' })));
      if (c.invalid.length)
        boxes.push(h('div', { class: 'status-box bad' }, h('h3', { text: '✗ Ogiltiga delar' }), h('ul', {}, c.invalid.map((i) => h('li', { text: i.reason })))));
      if (c.errors.length) boxes.push(h('div', { class: 'status-box bad' }, h('h3', { text: '✗ Fel i bygglistan' }), h('ul', {}, c.errors.map((e) => h('li', { text: e })))));
      if (c.conflicts.length)
        boxes.push(
          h(
            'div',
            { class: 'status-box bad' },
            h('h3', { text: `✗ Konflikter (${c.conflicts.length})` }),
            h(
              'ul',
              {},
              c.conflicts.map((k) => h('li', {}, h('strong', { text: k.parts.map((id) => (state.byId.get(id) || { model: id }).model).join(' + ') + ': ' }), k.reason))
            ),
            suggestionList(c.suggestions || [])
          )
        );
      if (c.missing.length)
        boxes.push(h('div', { class: 'status-box warn' }, h('h3', { text: `! Saknas (${c.missing.length})` }), h('ul', {}, c.missing.map((m) => h('li', { text: m.label })))));
      if (c.unknown.length)
        boxes.push(
          h(
            'div',
            { class: 'status-box warn' },
            h('h3', { text: '? Kan inte bedömas' }),
            h('p', { text: 'Katalogen saknar uppgifter för att kontrollera följande. Bygget kan inte godkännas förrän du väljer andra delar.' }),
            h('ul', {}, c.unknown.map((u) => h('li', { text: u.reason })))
          )
        );
    }
    const total = c ? c.total_ore : null;
    return h(
      'aside',
      { class: 'card summary', 'aria-labelledby': 'summary-title' },
      h('h2', { id: 'summary-title', text: 'Din bygglista' }),
      h('ul', { class: 'build-lines' }, lines),
      h('div', { class: 'total' }, h('span', { text: 'Summa' }), h('span', { text: total != null ? price(total) : '–' })),
      h('div', { 'aria-live': 'off' }, boxes),
      h('button', { type: 'button', id: 'add-to-cart', onclick: addToCart }, 'Lägg i varukorgen'),
      h('p', { class: 'muted', text: 'Priser exkl. moms. Kompatibiliteten bygger på katalogens uppgifter; katalogen saknar kylare och fullständig BIOS-information.' })
    );
  }

  function suggestionList(list) {
    const items = list
      .map((sg, i) => {
        const from = state.byId.get(sg.replace);
        const to = state.byId.get(sg.with);
        if (!from || !to) return null;
        const diff = (to.purchase_price_ore || 0) - (from.purchase_price_ore || 0);
        return h(
          'li',
          { class: 'suggestion' },
          h(
            'p',
            {},
            `Byt ${CAT_LABEL[sg.category].toLowerCase()} `,
            h('strong', { text: from.model }),
            ' mot ',
            h('strong', { text: partName(to) }),
            ` (${diff === 0 ? 'samma pris' : (diff > 0 ? '+' : '−') + price(Math.abs(diff))})`,
            sg.resolves_all ? ' – löser alla konflikter.' : ' – löser en del av konflikterna.'
          ),
          h(
            'button',
            { type: 'button', class: 'secondary', id: `apply-suggestion-${i}`, onclick: () => choose(sg.category, sg.with, sg.category === 'storage' ? sg.replace : null) },
            `Byt till ${to.model}`
          )
        );
      })
      .filter(Boolean);
    if (!items.length) return h('p', { text: 'Vi hittade inget enskilt byte som löser konflikten. Ta bort en av delarna och välj en som inte är utgråad.' });
    return h('div', { class: 'suggestions' }, h('h4', { text: '💡 Förslag' }), h('ul', {}, items));
  }

  async function addToCart() {
    // Kontrollera på servern på nytt innan bygget läggs i varukorgen (KR-016 – KR-018).
    const r = await api('POST', '/api/build/check', { build: buildPayload() });
    if (!r.ok) {
      announce('Bygget kunde inte kontrolleras och har inte lagts i varukorgen. Försök igen.');
      state.checkError = r.data.error;
      render();
      return;
    }
    state.check = r.data;
    if (!r.data.approved) {
      const reasons = [];
      if (r.data.missing.length) reasons.push(`saknas: ${r.data.missing.map((m) => m.label.toLowerCase()).join(', ')}`);
      if (r.data.conflicts.length) reasons.push(`${r.data.conflicts.length} konflikt${r.data.conflicts.length > 1 ? 'er' : ''}`);
      if (r.data.unknown.length) reasons.push(`${r.data.unknown.length} kontroll${r.data.unknown.length > 1 ? 'er' : ''} kan inte bedömas`);
      if (r.data.invalid.length || r.data.errors.length) reasons.push('ogiltiga delar');
      announce(`Bygget lades inte i varukorgen: ${reasons.join('; ')}.`);
      state.flash = { type: 'bad', text: `Bygget lades inte i varukorgen: ${reasons.join('; ')}. Se kontrollen i bygglistan.` };
      render();
      return;
    }
    state.cart.push({ id: uid(), build: r.data.build, total_ore: r.data.total_ore, added_at: new Date().toISOString() });
    saveCart();
    // Komponentvalen töms så att nästa bygge börjar från början.
    state.build = emptyBuild();
    state.open = null;
    saveBuild();
    state.flash = { type: 'ok', text: '🎁 Bygget ligger nu i varukorgen och bygglistan är tömd. Bygg en dator till eller gå till varukorgen.' };
    announce('Bygget har lagts i varukorgen. Bygglistan är tömd.');
    render();
    runCheck(false);
    focusLater('random-build');
  }

  // ---------------------------------------------------------------- varukorg
  function buildPartsList(build) {
    const lis = [];
    for (const cat of CATS) {
      const ids = cat.key === 'storage' ? build.storage || [] : build[cat.key] ? [build[cat.key]] : [];
      for (const id of ids) {
        const p = state.byId.get(id);
        const qty = cat.key === 'ram' ? build.ram_count || 1 : 1;
        lis.push(
          h(
            'li',
            {},
            h('span', {}, h('span', { class: 'cat', text: cat.label }), `${qty > 1 ? qty + ' × ' : ''}${p ? partName(p) : id}`),
            h('span', { text: p ? price(p.purchase_price_ore * qty) : '' })
          )
        );
      }
    }
    return h('ul', { class: 'build-lines' }, lis);
  }

  function viewCart() {
    const content = [h('h1', { text: 'Varukorg' })];
    const flash = flashBox();
    if (flash) content.push(flash);
    if (!state.cart.length) {
      content.push(h('p', { text: 'Varukorgen är tom.' }), h('a', { class: 'button', href: '#/bygg' }, 'Bygg en dator'));
      return h('div', {}, content);
    }
    if (!state.catalog) content.push(h('p', { class: 'loading', text: 'Hämtar katalogen …' }));
    state.cart.forEach((item, i) => {
      const headId = `cart-item-${i}`;
      content.push(
        h(
          'section',
          { class: 'card', 'aria-labelledby': headId },
          h('h2', { id: headId, text: `Datorbygge ${i + 1}` }),
          buildPartsList(item.build),
          h('div', { class: 'total' }, h('span', { text: 'Summa delar' }), h('span', { text: price(item.total_ore) })),
          h(
            'div',
            { class: 'row' },
            h('a', { class: 'button', href: `#/kassa/${encodeURIComponent(item.id)}` }, `Beställ bygge ${i + 1}`),
            h(
              'button',
              {
                type: 'button',
                class: 'secondary',
                id: `edit-cart-${i}`,
                onclick: () => {
                  state.build = { ...emptyBuild(), ...JSON.parse(JSON.stringify(item.build)) };
                  saveBuild();
                  state.flash = { type: 'info', text: `Datorbygge ${i + 1} har laddats in i bygglistan. Det ligger kvar i varukorgen tills du tar bort det.` };
                  runCheck(false);
                  navigate('#/bygg');
                },
              },
              'Öppna i bygglistan'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'danger',
                id: `remove-cart-${i}`,
                onclick: () => {
                  state.cart.splice(i, 1);
                  saveCart();
                  announce(`Datorbygge ${i + 1} har tagits bort ur varukorgen.`);
                  render();
                  focusLater('main');
                },
              },
              `Ta bort bygge ${i + 1}`
            )
          )
        )
      );
    });
    return h('div', {}, content);
  }

  // ---------------------------------------------------------------- formulär
  function field({ id, label, type = 'text', value = '', autocomplete, hint, required = true }) {
    const hintId = hint ? `${id}-hint` : null;
    return h(
      'div',
      { class: 'field' },
      h('label', { for: id }, label, required ? '' : ' (frivilligt)'),
      hint ? h('p', { class: 'hint', id: hintId, text: hint }) : null,
      h('input', { id, name: id.split('-').pop(), type, value: value || '', autocomplete: autocomplete || 'off', required: required || false, 'aria-describedby': hintId || false })
    );
  }
  function clearErrors(form) {
    form.querySelectorAll('.field-error, .error-summary').forEach((e) => e.remove());
    form.querySelectorAll('[aria-invalid]').forEach((e) => {
      e.removeAttribute('aria-invalid');
      const hint = e.getAttribute('aria-describedby');
      if (hint) {
        const kept = hint.split(' ').filter((x) => !x.endsWith('-error')).join(' ');
        if (kept) e.setAttribute('aria-describedby', kept);
        else e.removeAttribute('aria-describedby');
      }
    });
  }
  /** Visar fel i text, per fält och i en sammanfattning som får fokus (KR-039, KR-060). */
  function showErrors(form, message, fields, prefix) {
    clearErrors(form);
    const items = [];
    for (const [name, msg] of Object.entries(fields || {})) {
      const input = form.querySelector(`#${prefix}-${name}`);
      if (input) {
        const errId = `${input.id}-error`;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), errId].filter(Boolean).join(' '));
        input.closest('.field').append(h('p', { class: 'field-error', id: errId, text: msg }));
        items.push(h('li', {}, h('a', { href: `#${input.id}`, onclick: (e) => (e.preventDefault(), input.focus()) }, msg)));
      } else items.push(h('li', { text: msg }));
    }
    const summary = h('div', { class: 'status-box bad error-summary', tabindex: '-1' }, h('h3', { text: message || 'Något gick fel.' }), items.length ? h('ul', {}, items) : null);
    form.prepend(summary);
    summary.focus();
  }
  function formValues(form, prefix) {
    const out = {};
    for (const el of form.querySelectorAll('input')) if (el.id.startsWith(prefix + '-')) out[el.id.slice(prefix.length + 1)] = el.type === 'checkbox' ? el.checked : el.value;
    return out;
  }
  function busy(btn, on, text) {
    btn.disabled = on;
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
    if (text) btn.textContent = text;
  }

  // ---------------------------------------------------------------- konto
  async function loadMe() {
    const r = await api('GET', '/api/me');
    state.me = r.ok ? r.data : null;
    updateAccountLink();
  }
  function updateAccountLink() {
    document.getElementById('account-link').textContent = state.me ? 'Mitt konto' : 'Logga in';
  }

  function viewAccount() {
    if (state.me === undefined) return h('div', {}, h('h1', { text: 'Konto' }), h('p', { class: 'loading', text: 'Laddar …' }));
    if (!state.me) return viewLoggedOut();
    const me = state.me;
    const content = [h('h1', { text: 'Mitt konto' })];
    const flash = flashBox();
    if (flash) content.push(flash);

    // Kunduppgifter
    const profileForm = h(
      'form',
      { novalidate: true, 'aria-labelledby': 'profile-h' },
      field({ id: 'pr-name', label: 'Namn', value: me.name, autocomplete: 'name' }),
      field({ id: 'pr-email', label: 'E-postadress', type: 'email', value: me.email, autocomplete: 'email', hint: 'Används för inloggning.' }),
      field({ id: 'pr-phone', label: 'Telefon', type: 'tel', value: me.phone, autocomplete: 'tel', required: false }),
      h('button', { type: 'submit', id: 'pr-save' }, 'Spara uppgifter')
    );
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = profileForm.querySelector('#pr-save');
      busy(btn, true);
      const r = await api('PUT', '/api/me', formValues(profileForm, 'pr'));
      busy(btn, false);
      if (!r.ok) return handleFormError(r, profileForm, 'pr', 'Uppgifterna sparades inte.');
      state.me = r.data;
      state.flash = { type: 'ok', text: 'Dina uppgifter har sparats.' };
      announce('Dina uppgifter har sparats.');
      render();
    });

    // Adresser
    const addrSection = h('section', { class: 'card', 'aria-labelledby': 'addr-h' }, h('h2', { id: 'addr-h', text: 'Leveransadresser' }));
    if (!me.addresses.length) addrSection.append(h('p', { text: 'Du har inga sparade adresser ännu.' }));
    me.addresses.forEach((a) => addrSection.append(addressCard(a)));
    addrSection.append(h('h3', { text: 'Lägg till adress' }), addressForm(null));

    // Bonus
    const bonus = h(
      'section',
      { class: 'card', 'aria-labelledby': 'bonus-h' },
      h('h2', { id: 'bonus-h', text: 'Bonusmedlemskap' }),
      h('p', {}, h('strong', { text: 'Status: ' }), me.bonus.member ? `Medlem sedan ${new Date(me.bonus.since).toLocaleDateString('sv-SE')}` : 'Inte medlem'),
      h('p', { class: 'muted', text: 'Som medlem får du erbjudanden från Kretsverket. Poäng och rabatter är inte beslutade ännu.' }),
      h(
        'button',
        {
          type: 'button',
          id: 'bonus-toggle',
          class: me.bonus.member ? 'danger' : false,
          onclick: async (e) => {
            busy(e.currentTarget, true);
            const r = await api('PUT', '/api/me/bonus', { member: !me.bonus.member });
            if (!r.ok) {
              busy(e.currentTarget, false);
              state.flash = { type: 'bad', text: `Ändringen sparades inte. ${r.data.error}` };
              announce('Ändringen av bonusmedlemskapet sparades inte.');
              return handleAuthLoss(r) || render();
            }
            state.me = r.data;
            const msg = r.data.bonus.member ? 'Du är nu bonusmedlem.' : 'Ditt bonusmedlemskap är avslutat.';
            state.flash = { type: 'ok', text: msg };
            announce(msg);
            render();
            focusLater('bonus-toggle');
          },
        },
        me.bonus.member ? 'Avsluta bonusmedlemskap' : 'Bli bonusmedlem'
      )
    );

    content.push(
      h('section', { class: 'card', 'aria-labelledby': 'profile-h' }, h('h2', { id: 'profile-h', text: 'Kunduppgifter' }), profileForm),
      addrSection,
      bonus,
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'logout-h' },
        h('h2', { id: 'logout-h', text: 'Logga ut' }),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            id: 'logout',
            onclick: async () => {
              await api('POST', '/api/auth/logout');
              state.me = null;
              updateAccountLink();
              state.flash = { type: 'info', text: 'Du är utloggad.' };
              announce('Du är utloggad.');
              render();
            },
          },
          'Logga ut'
        )
      )
    );
    return h('div', {}, content);
  }

  function addressCard(a) {
    const box = h('div', { class: 'selected-part' });
    const show = () =>
      box.replaceChildren(
        h('div', { class: 'part-name' }, a.label || 'Adress'),
        h('p', { class: 'part-specs', text: `${a.recipient}, ${a.street}, ${a.postal_code} ${a.city}` }),
        h(
          'div',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              id: `addr-edit-${a.id}`,
              'aria-label': `Ändra adress ${a.street}`,
              onclick: () => {
                box.replaceChildren(h('h3', { text: `Ändra adress` }), addressForm(a, () => (show(), focusLater(`addr-edit-${a.id}`))));
                focusLater(`ad${a.id}-recipient`);
              },
            },
            'Ändra'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'danger',
              id: `addr-del-${a.id}`,
              'aria-label': `Ta bort adress ${a.street}`,
              onclick: async () => {
                const r = await api('DELETE', `/api/me/addresses/${a.id}`);
                if (!r.ok) {
                  state.flash = { type: 'bad', text: `Adressen togs inte bort. ${r.data.error}` };
                  announce('Adressen togs inte bort.');
                  return handleAuthLoss(r) || render();
                }
                state.me = r.data;
                announce('Adressen har tagits bort.');
                state.flash = { type: 'ok', text: 'Adressen har tagits bort.' };
                render();
              },
            },
            'Ta bort'
          )
        )
      );
    show();
    return box;
  }

  function addressForm(a, onCancel, onSaved) {
    const p = a ? `ad${a.id}` : 'adnew';
    const form = h(
      'form',
      { novalidate: true },
      field({ id: `${p}-label`, label: 'Namn på adressen', value: a && a.label, required: false, hint: 'Till exempel Hemma eller Jobbet.' }),
      field({ id: `${p}-recipient`, label: 'Mottagare', value: a ? a.recipient : state.me && state.me.name, autocomplete: 'shipping name' }),
      field({ id: `${p}-street`, label: 'Gatuadress', value: a && a.street, autocomplete: 'shipping street-address' }),
      field({ id: `${p}-postal_code`, label: 'Postnummer', value: a && a.postal_code, autocomplete: 'shipping postal-code', hint: 'Fem siffror, till exempel 123 45.' }),
      field({ id: `${p}-city`, label: 'Ort', value: a && a.city, autocomplete: 'shipping address-level2' }),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'submit', id: `${p}-save` }, a ? 'Spara adress' : 'Lägg till adress'),
        onCancel ? h('button', { type: 'button', class: 'secondary', onclick: onCancel }, 'Avbryt') : null
      )
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector(`#${p}-save`);
      busy(btn, true);
      const r = await api(a ? 'PUT' : 'POST', a ? `/api/me/addresses/${a.id}` : '/api/me/addresses', formValues(form, p));
      busy(btn, false);
      if (!r.ok) return handleFormError(r, form, p, 'Adressen sparades inte.');
      state.me = r.data;
      announce('Adressen har sparats.');
      if (onSaved) return onSaved(r.data);
      state.flash = { type: 'ok', text: 'Adressen har sparats.' };
      render();
    });
    return form;
  }

  function handleAuthLoss(r) {
    if (r.status === 401) {
      state.me = null;
      updateAccountLink();
      state.flash = { type: 'bad', text: 'Du har blivit utloggad. Logga in igen för att fortsätta.' };
      render();
      return true;
    }
    return false;
  }
  function handleFormError(r, form, prefix, fallback) {
    if (handleAuthLoss(r)) return;
    const msg = r.status === 0 || r.status >= 500 ? `${fallback} ${r.data.error}` : r.data.error || fallback;
    showErrors(form, msg, r.data.fields, prefix);
    announce(msg);
  }

  function viewLoggedOut(intro) {
    const content = [h('h1', { text: 'Logga in eller skapa konto' })];
    const flash = flashBox();
    if (flash) content.push(flash);
    if (intro) content.push(h('p', { text: intro }));

    const login = h(
      'form',
      { novalidate: true },
      field({ id: 'li-email', label: 'E-postadress', type: 'email', autocomplete: 'username' }),
      field({ id: 'li-password', label: 'Lösenord', type: 'password', autocomplete: 'current-password' }),
      h('button', { type: 'submit', id: 'li-submit' }, 'Logga in')
    );
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(login, 'li');
      const fields = {};
      if (!v.email.trim()) fields.email = 'Ange din e-postadress.';
      if (!v.password) fields.password = 'Ange ditt lösenord.';
      if (Object.keys(fields).length) return showErrors(login, 'Fyll i de markerade fälten.', fields, 'li');
      const btn = login.querySelector('#li-submit');
      busy(btn, true);
      const r = await api('POST', '/api/auth/login', v);
      busy(btn, false);
      if (!r.ok) {
        login.querySelector('#li-password').value = ''; // lösenord behålls inte efter fel (KR-041)
        return handleFormError(r, login, 'li', 'Inloggningen misslyckades.');
      }
      afterLogin(r.data, 'Du är inloggad.');
    });

    const reg = h(
      'form',
      { novalidate: true },
      field({ id: 'rg-name', label: 'Namn', autocomplete: 'name' }),
      field({ id: 'rg-email', label: 'E-postadress', type: 'email', autocomplete: 'email', hint: 'Du loggar in med din e-postadress.' }),
      field({ id: 'rg-phone', label: 'Telefon', type: 'tel', autocomplete: 'tel', required: false }),
      field({ id: 'rg-password', label: 'Lösenord', type: 'password', autocomplete: 'new-password', hint: 'Minst 10 tecken. Du kan använda en lösenordshanterare.' }),
      h('button', { type: 'submit', id: 'rg-submit' }, 'Skapa konto')
    );
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = reg.querySelector('#rg-submit');
      busy(btn, true);
      const r = await api('POST', '/api/auth/register', formValues(reg, 'rg'));
      busy(btn, false);
      if (!r.ok) {
        reg.querySelector('#rg-password').value = '';
        return handleFormError(r, reg, 'rg', 'Kontot skapades inte.');
      }
      afterLogin(r.data, 'Ditt konto är skapat och du är inloggad.');
    });

    content.push(
      h(
        'div',
        { class: 'grid-2' },
        h('section', { class: 'card', 'aria-labelledby': 'login-h' }, h('h2', { id: 'login-h', text: 'Logga in' }), login),
        h('section', { class: 'card', 'aria-labelledby': 'reg-h' }, h('h2', { id: 'reg-h', text: 'Skapa konto' }), reg)
      )
    );
    return h('div', {}, content);
  }

  function afterLogin(me, msg) {
    state.me = me;
    updateAccountLink();
    announce(msg);
    state.flash = { type: 'ok', text: msg };
    const back = store.get('kv_return', null);
    if (back) {
      store.set('kv_return', null);
      navigate(back);
    } else render();
  }

  // ---------------------------------------------------------------- kassa
  function viewCheckout(cartId) {
    const item = state.cart.find((c) => c.id === cartId);
    if (!item) return h('div', {}, h('h1', { text: 'Beställ' }), h('p', { text: 'Bygget finns inte i varukorgen.' }), h('a', { href: '#/varukorg' }, 'Till varukorgen'));
    if (state.me === undefined) return h('div', {}, h('h1', { text: 'Beställ' }), h('p', { class: 'loading', text: 'Laddar …' }));
    if (!state.me) {
      store.set('kv_return', `#/kassa/${encodeURIComponent(cartId)}`);
      return viewLoggedOut('Du behöver logga in eller skapa ett konto för att beställa. Bygget ligger kvar i varukorgen.');
    }
    if (!state.checkout || state.checkout.cartId !== cartId) {
      state.checkout = { cartId, assembly: true, addressId: null, slot: null, slots: null, slotsError: null, key: uid(), sending: false, error: null };
      loadSlots();
    }
    const co = state.checkout;
    if (co.addressId && !state.me.addresses.some((a) => a.id === co.addressId)) co.addressId = null;
    if (!co.addressId && state.me.addresses.length === 1) co.addressId = state.me.addresses[0].id;

    const content = [h('h1', { text: 'Beställ montering och leverans' })];
    const flash = flashBox();
    if (flash) content.push(flash);
    if (co.error) content.push(co.error);

    // 1. Bygge
    content.push(h('section', { class: 'card', 'aria-labelledby': 'co-build' }, h('h2', { id: 'co-build', text: '1. Ditt bygge' }), buildPartsList(item.build)));

    // 2. Montering (KR-027)
    const fee = co.slotsConfig ? co.slotsConfig.assembly_fee_ore : null;
    content.push(
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'co-asm' },
        h('h2', { id: 'co-asm', text: '2. Montering' }),
        h(
          'label',
          { class: 'check', for: 'co-assembly' },
          h('input', {
            type: 'checkbox',
            id: 'co-assembly',
            checked: co.assembly,
            onchange: (e) => {
              co.assembly = e.target.checked;
              co.slot = null;
              loadSlots();
              announce(co.assembly ? 'Montering vald. Leveranstiderna uppdateras.' : 'Montering bortvald. Leveranstiderna uppdateras.');
            },
          }),
          h('span', {}, `Ja, montera datorn åt mig${fee != null ? ` (${price(fee)})` : ''}. Montering tar två arbetsdagar.`)
        )
      )
    );

    // 3. Adress (KR-028)
    const addrSection = h('section', { class: 'card', 'aria-labelledby': 'co-addr' }, h('h2', { id: 'co-addr', text: '3. Leveransadress' }));
    if (state.me.addresses.length) {
      addrSection.append(
        h(
          'fieldset',
          {},
          h('legend', { text: 'Välj adress' }),
          state.me.addresses.map((a) =>
            h(
              'label',
              { class: 'check', for: `co-addr-${a.id}` },
              h('input', {
                type: 'radio',
                name: 'co-address',
                id: `co-addr-${a.id}`,
                checked: co.addressId === a.id,
                onchange: () => {
                  co.addressId = a.id;
                  if (co.review) render();
                },
              }),
              h('span', {}, `${a.label ? a.label + ': ' : ''}${a.recipient}, ${a.street}, ${a.postal_code} ${a.city}`)
            )
          )
        )
      );
    } else addrSection.append(h('p', { text: 'Du har ingen sparad adress. Lägg till en för att kunna beställa.' }));
    const addOpen = co.addAddress || !state.me.addresses.length;
    if (addOpen) {
      addrSection.append(
        h('h3', { text: 'Ny adress' }),
        addressForm(null, state.me.addresses.length ? () => ((co.addAddress = false), render()) : null, (me) => {
          co.addAddress = false;
          co.addressId = me.addresses[me.addresses.length - 1].id;
          render();
          focusLater(`co-addr-${co.addressId}`);
        })
      );
    } else
      addrSection.append(
        h('button', { type: 'button', class: 'secondary', id: 'co-add-address', onclick: () => ((co.addAddress = true), render(), focusLater('adnew-label')) }, 'Lägg till en ny adress')
      );
    content.push(addrSection);

    // 4. Leveranstid (KR-029 – KR-033)
    const slotSection = h(
      'section',
      { class: 'card', 'aria-labelledby': 'co-slot' },
      h('h2', { id: 'co-slot', text: '4. Leveranstid' }),
      h('p', {
        class: 'muted',
        text: 'Tomten levererar bara på julafton, den 24 december, i halvtimmesluckor mellan 08.00 och 20.00. Tiderna nedan tar hänsyn till monteringstid, slädens last och hur många stopp som hinns med per lucka.',
      }),
      h(
        'div',
        { class: 'status-box info kalle-notice' },
        h('p', {}, h('strong', { text: 'Inga leveranser 15.00–16.00. ' }), 'Då visas Kalle Anka på SVT och tomten tar paus för att titta.')
      )
    );
    if (co.slotsError)
      slotSection.append(
        h('div', { class: 'status-box bad' }, h('p', { text: co.slotsError }), h('button', { type: 'button', id: 'co-retry-slots', onclick: loadSlots }, 'Försök igen'))
      );
    else if (!co.slots) slotSection.append(h('p', { class: 'loading', text: 'Hämtar lediga tider …' }));
    else {
      const byDate = new Map();
      for (const s of co.slots) {
        if (!byDate.has(s.date)) byDate.set(s.date, []);
        byDate.get(s.date).push(s);
      }
      const fs = h('fieldset', {}, h('legend', { text: 'Välj leveranstid' }));
      for (const [date, slots] of byDate) {
        const dayId = `day-${date}`;
        fs.append(
          h(
            'div',
            { class: 'slot-day', role: 'group', 'aria-labelledby': dayId },
            h('h3', { id: dayId, text: fmtDate(date) }),
            h(
              'ul',
              {},
              slots.map((s) => {
                const id = `slot-${s.date}-${s.route_id}`;
                return h(
                  'li',
                  { class: `slot${s.available ? '' : ' full'}${s.closed ? ' closed' : ''}` },
                  h(
                    'label',
                    { class: 'check', for: id },
                    h('input', {
                      type: 'radio',
                      name: 'co-slot',
                      id,
                      disabled: !s.available,
                      checked: co.slot && co.slot.date === s.date && co.slot.route_id === s.route_id,
                      onchange: () => {
                        co.slot = { date: s.date, route_id: s.route_id, start: s.start, end: s.end };
                        if (co.review) render();
                      },
                    }),
                    h('span', {}, `${s.start}–${s.end}`, s.closed ? ' – Kalle Anka på SVT' : s.available ? '' : ' – Fullbokad')
                  )
                );
              })
            )
          )
        );
      }
      slotSection.append(fs);
    }
    content.push(slotSection);

    // 5. Granska (KR-034)
    content.push(
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'co-review' },
        h('h2', { id: 'co-review', text: '5. Granska och bekräfta' }),
        h('p', { text: 'Kontrollera beställningen innan du bekräftar. Du kan ändra valen ovan.' }),
        h('button', { type: 'button', class: 'secondary', id: 'co-show-review', onclick: () => ((co.review = true), render(), focusLater('co-review-box')) }, 'Visa sammanställning'),
        co.review ? reviewBox(item) : null
      )
    );
    return h('div', {}, content);
  }

  function reviewBox(item) {
    const co = state.checkout;
    const addr = state.me.addresses.find((a) => a.id === co.addressId);
    const problems = [];
    if (!addr) problems.push(h('li', {}, h('a', { href: '#co-addr', onclick: (e) => (e.preventDefault(), focusFirst('co-addr')) }, 'Välj en leveransadress.')));
    if (!co.slot) problems.push(h('li', {}, h('a', { href: '#co-slot', onclick: (e) => (e.preventDefault(), focusFirst('co-slot')) }, 'Välj en leveranstid.')));
    const fee = co.assembly && co.slotsConfig ? co.slotsConfig.assembly_fee_ore : 0;
    return h(
      'div',
      { id: 'co-review-box', tabindex: '-1', class: 'status-box info' },
      h(
        'dl',
        { class: 'facts' },
        h('dt', { text: 'Bygge' }),
        h('dd', { text: `${item.build.cpu ? (state.byId.get(item.build.cpu) || {}).model : ''} m.fl. – ${price(item.total_ore)}` }),
        h('dt', { text: 'Montering' }),
        h('dd', { text: co.assembly ? `Ja (${price(fee)})` : 'Nej, delarna levereras omonterade' }),
        h('dt', { text: 'Leveransadress' }),
        h('dd', { text: addr ? `${addr.recipient}, ${addr.street}, ${addr.postal_code} ${addr.city}` : 'Inte vald' }),
        h('dt', { text: 'Leveranstid' }),
        h('dd', { text: co.slot ? `${fmtDate(co.slot.date)} ${co.slot.start}–${co.slot.end}` : 'Inte vald' }),
        h('dt', { text: 'Totalt' }),
        h('dd', { text: `${price(item.total_ore + fee)} exkl. moms (ingen betalning sker)` })
      ),
      problems.length
        ? h('div', { class: 'status-box bad' }, h('h3', { text: 'Innan du kan bekräfta' }), h('ul', {}, problems))
        : h('button', { type: 'button', id: 'co-confirm', disabled: co.sending, 'aria-busy': co.sending ? 'true' : 'false', onclick: () => confirmOrder(item) }, co.sending ? 'Skickar …' : 'Bekräfta beställning')
    );
  }
  function focusFirst(sectionHeadingId) {
    const section = document.getElementById(sectionHeadingId).closest('section');
    const el = section.querySelector('input:not([disabled]), button');
    if (el) el.focus();
  }

  async function loadSlots() {
    const co = state.checkout;
    co.slots = null;
    co.slotsError = null;
    if (route().name === 'kassa') render();
    const r = await api('GET', `/api/delivery/slots?assembly=${co.assembly ? 1 : 0}`);
    if (state.checkout !== co) return;
    if (!r.ok) co.slotsError = `Leveranstiderna kunde inte hämtas. ${r.data.error || ''}`;
    else {
      co.slots = r.data.slots;
      co.slotsConfig = r.data.config;
      if (co.slot && !co.slots.some((s) => s.available && s.date === co.slot.date && s.route_id === co.slot.route_id)) co.slot = null;
    }
    if (route().name === 'kassa') render();
  }

  async function confirmOrder(item) {
    const co = state.checkout;
    if (co.sending) return; // KR-045: dubbelklick skickar inte två gånger
    co.sending = true;
    co.error = null;
    render();
    const r = await api('POST', '/api/orders', {
      idempotency_key: co.key,
      build: item.build,
      assembly: co.assembly,
      address_id: co.addressId,
      delivery_date: co.slot.date,
      route_id: co.slot.route_id,
    });
    co.sending = false;
    if (r.ok) {
      state.cart = state.cart.filter((c) => c.id !== item.id);
      saveCart();
      state.checkout = null;
      state.justOrdered = r.data.order_number; // visar tomten överst på ordersidan
      state.flash = { type: 'ok', text: `Tack! Din beställning är bekräftad. Ordernummer: ${r.data.order_number}.` };
      announce(`Beställningen är bekräftad med ordernummer ${r.data.order_number}.`);
      navigate(`#/order/${encodeURIComponent(r.data.order_number)}`);
      return;
    }
    if (handleAuthLoss(r)) return;
    let msg = r.data.error || 'Beställningen kunde inte sparas.';
    if (r.status === 409) {
      co.slot = null;
      loadSlots();
    }
    if (r.status === 0 || r.status >= 500) msg = `Beställningen är inte bekräftad. ${msg}`;
    co.error = h('div', { class: 'status-box bad', role: 'alert' }, h('h2', { text: 'Beställningen är inte bekräftad' }), h('p', { text: msg }));
    if (r.data.check) {
      const c = r.data.check;
      co.error.append(h('ul', {}, [...c.conflicts.map((k) => k.reason), ...c.missing.map((m) => `Saknas: ${m.label}`), ...c.unknown.map((u) => u.reason), ...c.invalid.map((i) => i.reason)].map((t) => h('li', { text: t }))));
    }
    render();
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- beställningar
  function requireLogin(title, returnHash) {
    if (state.me === undefined) return h('div', {}, h('h1', { text: title }), h('p', { class: 'loading', text: 'Laddar …' }));
    if (!state.me) {
      store.set('kv_return', returnHash);
      return viewLoggedOut(`Logga in för att se ${title.toLowerCase()}.`);
    }
    return null;
  }

  function viewOrders() {
    const gate = requireLogin('Mina beställningar', '#/bestallningar');
    if (gate) return gate;
    const content = [h('h1', { text: 'Mina beställningar' })];
    const flash = flashBox();
    if (flash) content.push(flash);
    if (!ordersCache || ordersCache.forEmail !== state.me.email) {
      ordersCache = { forEmail: state.me.email, loading: true };
      api('GET', '/api/orders').then((r) => {
        if (handleAuthLoss(r)) return;
        ordersCache = { forEmail: state.me && state.me.email, orders: r.ok ? r.data.orders : null, error: r.ok ? null : r.data.error };
        if (route().name === 'bestallningar') render();
      });
    }
    if (ordersCache.loading) content.push(h('p', { class: 'loading', text: 'Hämtar beställningar …' }));
    else if (ordersCache.error)
      content.push(h('div', { class: 'status-box bad' }, h('p', { text: `Beställningarna kunde inte hämtas. ${ordersCache.error}` }), h('button', { type: 'button', id: 'orders-retry', onclick: () => ((ordersCache = null), render()) }, 'Försök igen')));
    else {
      const active = ordersCache.orders.filter((o) => o.status !== 'Levererad');
      const past = ordersCache.orders.filter((o) => o.status === 'Levererad');
      content.push(
        h('section', { class: 'card', 'aria-labelledby': 'active-h' }, h('h2', { id: 'active-h', text: 'Pågående beställningar' }), active.length ? orderList(active) : h('p', { text: 'Du har inga pågående beställningar.' })),
        h(
          'section',
          { class: 'card', 'aria-labelledby': 'past-h' },
          h('h2', { id: 'past-h', text: 'Tidigare inköp' }),
          h('p', { class: 'muted', text: 'En beställning blir ett tidigare inköp när den har levererats.' }),
          past.length ? orderList(past) : h('p', { text: 'Du har inga tidigare inköp.' })
        )
      );
    }
    return h('div', {}, content);
  }
  function orderList(orders) {
    return h(
      'ul',
      { class: 'build-lines' },
      orders.map((o) =>
        h(
          'li',
          {},
          h('span', {}, h('a', { href: `#/order/${encodeURIComponent(o.order_number)}` }, `Order ${o.order_number}`), h('span', { class: 'cat', text: `Leverans ${fmtDate(o.delivery.date)} ${o.delivery.start}–${o.delivery.end}` })),
          h('span', {}, h('strong', { text: o.status }), h('span', { class: 'cat', text: price(o.total_ore) }))
        )
      )
    );
  }

  const STATUSES = ['Beställd', 'Under montering', 'Klar för leverans', 'På väg', 'Levererad'];
  function creepySanta() {
    return h(
      'div',
      { class: 'creepy-santa' },
      h(
        'div',
        { class: 'speech-bubble', 'aria-hidden': 'true' },
        h('span', { class: 'ho' }, 'Ho'),
        ' ',
        h('span', { class: 'ho' }, 'ho'),
        ' ',
        h('span', { class: 'ho' }, 'ho…'),
        h('small', { class: 'aside' }, 'Tack för affären.')
      ),
      h('img', {
        src: '/smug-santa.svg',
        alt: 'En självbelåten tomte blinkar, flinar snett och håller en säck pengar. Han säger ”Ho ho ho… tack för affären.”',
        width: '230',
        height: '261',
        class: 'santa-img',
      }),
      h('p', { class: 'santa-note' }, 'Din ”nya” dator är på väg. Pengar har dragits från ditt bankkonto.')
    );
  }

  function viewOrder(number) {
    const gate = requireLogin('Beställning', `#/order/${encodeURIComponent(number || '')}`);
    if (gate) return gate;
    const content = [];
    if (state.justOrdered === number) content.push(creepySanta());
    content.push(h('h1', { text: `Beställning ${number}` }));
    const flash = flashBox();
    if (flash) content.push(flash);
    if (!orderCache[number]) {
      orderCache[number] = { loading: true };
      api('GET', `/api/orders/${encodeURIComponent(number)}`).then((r) => {
        if (handleAuthLoss(r)) return;
        orderCache[number] = { order: r.ok ? r.data : null, error: r.ok ? null : r.data.error };
        if (route().name === 'order') render();
      });
    }
    const e = orderCache[number];
    if (e.loading) content.push(h('p', { class: 'loading', text: 'Hämtar beställningen …' }));
    else if (e.error) content.push(h('div', { class: 'status-box bad' }, h('p', { text: e.error }), h('a', { href: '#/bestallningar' }, 'Till mina beställningar')));
    else {
      const o = e.order;
      const steps = STATUSES.filter((s) => o.assembly || s !== 'Under montering');
      const idx = steps.indexOf(o.status);
      content.push(
        h(
          'section',
          { class: 'card', 'aria-labelledby': 'st-h' },
          h('h2', { id: 'st-h', text: `Status: ${o.status}` }),
          h(
            'ol',
            { class: 'progress', 'aria-label': 'Beställningens förlopp' },
            steps.map((s, i) => h('li', { class: i < idx ? 'done' : i === idx ? 'done' : false, 'aria-current': i === idx ? 'step' : false }, i < idx ? `✓ ${s}` : i === idx ? `● ${s} (nu)` : s))
          )
        ),
        h(
          'section',
          { class: 'card', 'aria-labelledby': 'od-h' },
          h('h2', { id: 'od-h', text: 'Uppgifter' }),
          h(
            'dl',
            { class: 'facts' },
            h('dt', { text: 'Ordernummer' }),
            h('dd', { text: o.order_number }),
            h('dt', { text: 'Beställd' }),
            h('dd', { text: new Date(o.created_at).toLocaleString('sv-SE') }),
            h('dt', { text: 'Montering' }),
            h('dd', { text: o.assembly ? `Ja (${price(o.assembly_fee_ore)})` : 'Nej' }),
            h('dt', { text: 'Leveransadress' }),
            h('dd', { text: `${o.address.recipient}, ${o.address.street}, ${o.address.postal_code} ${o.address.city}` }),
            h('dt', { text: 'Leveranstid' }),
            h('dd', { text: `${fmtDate(o.delivery.date)} ${o.delivery.start}–${o.delivery.end}` }),
            h('dt', { text: 'Totalt' }),
            h('dd', { text: `${price(o.total_ore)} exkl. moms` })
          ),
          h('h3', { text: 'Delar' }),
          h('ul', { class: 'build-lines' }, o.parts.map((p) => h('li', {}, h('span', {}, h('span', { class: 'cat', text: p.category_label }), `${p.quantity > 1 ? p.quantity + ' × ' : ''}${p.vendor ? p.vendor + ' ' : ''}${p.model}`))))
        ),
        h('a', { href: '#/bestallningar' }, 'Till mina beställningar')
      );
    }
    return h('div', {}, content);
  }

  function viewNotFound() {
    return h('div', {}, h('h1', { text: 'Sidan finns inte' }), h('a', { href: '#/bygg' }, 'Till startsidan'));
  }

  // ---------------------------------------------------------------- start
  saveCart();
  render();
  loadCatalog();
  loadMe().then(() => {
    if (['konto', 'kassa', 'bestallningar', 'order'].includes(route().name)) render();
  });
})();
