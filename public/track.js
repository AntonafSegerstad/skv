(function () {
  'use strict';
  const { api, formatDate } = window.Shop;
  const $ = (id) => document.getElementById(id);

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') node.className = v;
      else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  // Decorative <svg><use href="sprite.svg#id"></svg>.
  function svgUse(id, className) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', `sprite.svg#${id}`);
    svg.append(use);
    return svg;
  }

  const orderNumber = new URLSearchParams(location.search).get('order') || '';
  const time = (iso) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }).format(new Date(iso));
  const clock = () => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());

  let lastHeadline = null;
  let source = null;
  let pollTimer = null;

  function showError(message) {
    $('loading').hidden = true;
    $('track-error').textContent = message;
    $('track-error').hidden = false;
  }

  function render(t) {
    $('loading').hidden = true;
    $('tracking').hidden = false;
    $('order-line').textContent = `Order ${t.order_number}`;
    document.title = `${t.headline} – Track order ${t.order_number} – Kretsverket`;

    if (t.demo) {
      $('demo-banner').textContent = `Demo mode: Christmas Eve is replayed at ${t.demo.speed}× speed and starts over every ${t.demo.loop_minutes} minutes. The sleigh time shown is ${time(t.now)}.`;
      $('demo-banner').hidden = false;
    }

    // Status card
    $('status-headline').textContent = t.headline;
    $('status-eta').textContent = t.eta || t.detail || '';
    $('status-location').textContent = t.location ? `Santa right now: ${t.location}` : '';
    $('status-icon').querySelector('use').setAttribute('href', `sprite.svg#${t.status === 'delivered' ? 'bauble-happy' : t.method === 'home' ? 'sleigh' : 'mascot'}`);
    document.querySelector('.track-status').classList.toggle('is-delivered', t.status === 'delivered' || t.status === 'ready');

    // Only announce real changes, so screen-reader users are not interrupted every few seconds.
    if (lastHeadline !== null && t.headline !== lastHeadline) {
      $('track-announcer').textContent = `${t.headline}. ${t.eta || ''}`;
    }
    lastHeadline = t.headline;

    renderRoute(t);
    renderSteps(t);
    renderDetails(t);
  }

  function renderRoute(t) {
    const section = $('route-heading').closest('section');
    if (t.method !== 'home') { section.hidden = true; return; }
    section.hidden = false;

    const stops = [{ name: 'North Pole', detail: 'Santa leaves at 08:30', progress: 0, passed: t.sleigh.progress > 0, here: false, start: true },
      ...t.route.map((r, i) => ({
        name: r.name,
        detail: `${r.from}–${r.to}`,
        progress: r.progress,
        passed: r.passed,
        here: r.here,
        home: i === t.customer.zone_index,
      }))];

    $('route-list').replaceChildren(...stops.map((s) => {
      const tags = [];
      if (s.home) tags.push(el('span', { class: 'route-tag is-home' }, `Your home · ${t.slot_label}`));
      if (s.here) tags.push(el('span', { class: 'route-tag is-here' }, 'Santa is here'));
      else if (s.passed && !s.start) tags.push(el('span', { class: 'route-tag' }, 'Passed'));
      return el('li', { class: `route-stop${s.passed ? ' is-passed' : ''}${s.here ? ' is-here' : ''}${s.home ? ' is-home' : ''}`, 'aria-current': s.here ? 'location' : null },
        el('span', { class: 'route-dot', 'aria-hidden': 'true' }),
        s.home ? svgUse('house', 'route-house') : null,
        el('span', { class: 'route-name' }, s.name),
        el('span', { class: 'route-time' }, s.detail),
        tags);
    }));

    // Position the sleigh between the stops it is travelling between (stops are evenly spaced on screen).
    const p = t.sleigh.progress;
    let idx = stops.length - 1;
    for (let i = 0; i < stops.length - 1; i++) {
      if (p <= stops[i + 1].progress) {
        const span = stops[i + 1].progress - stops[i].progress || 1;
        idx = i + Math.max(0, Math.min(1, (p - stops[i].progress) / span));
        break;
      }
    }
    const pct = (idx / (stops.length - 1)) * 100;
    $('route-sleigh').style.top = `${pct}%`;
    $('route-done').style.height = `${pct}%`;
  }

  function renderSteps(t) {
    $('track-steps').replaceChildren(...t.steps.map((s) => {
      const current = !s.done && t.current_step === s.key;
      const stateText = s.done ? 'Done' : current ? 'Next' : 'Upcoming';
      return el('li', { class: `track-step${s.done ? ' is-done' : ''}${current ? ' is-current' : ''}` },
        el('span', { class: 'track-step-icon', 'aria-hidden': 'true' }, s.done ? '✓' : ''),
        el('span', { class: 'track-step-label' }, s.label),
        el('span', { class: 'track-step-time' }, `${stateText}${s.time ? ` · ${s.key === 'confirmed' ? formatDate(s.time) : `${formatDate(s.time)} ${time(s.time)}`}` : ''}`));
    }));
  }

  function renderDetails(t) {
    const rows = [];
    if (t.method === 'home') {
      rows.push(['Delivery', `Santa's sleigh, 24 December ${t.slot_label}`]);
      rows.push(['Address', `${t.shipping.name}, ${t.shipping.street}, ${t.shipping.postal_code} ${t.shipping.city}`]);
    } else {
      rows.push(['Delivery', 'Collect in store before Christmas Eve']);
    }
    rows.push(['Assembly', t.assembly ? 'Assembled and tested by our elves' : 'Parts in their boxes']);
    $('track-details').replaceChildren(...rows.map(([k, v]) => el('div', null, el('dt', null, k), el('dd', null, v))));
  }

  function setLive(text) {
    $('live-text').textContent = text;
  }

  // ---------- live updates ----------
  function onStatus(t) {
    render(t);
    setLive(t.done ? `Delivered – live tracking has ended. Last update ${clock()}.` : `Live – last updated ${clock()}`);
    document.querySelector('.live-line').classList.toggle('is-ended', Boolean(t.done));
    if (t.done && !t.demo) stopLive();
  }

  function stopLive() {
    if (source) source.close();
    source = null;
    clearInterval(pollTimer);
  }

  async function poll() {
    try {
      onStatus(await api(`/api/orders/${encodeURIComponent(orderNumber)}/tracking`));
    } catch (err) {
      if (err.status === 401) { location.replace(`login.html?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
      setLive('Connection lost – trying again…');
    }
  }

  function startLive() {
    if (!('EventSource' in window)) {
      pollTimer = setInterval(poll, 15000);
      return;
    }
    source = new EventSource(`/api/orders/${encodeURIComponent(orderNumber)}/tracking/stream`);
    source.addEventListener('status', (e) => onStatus(JSON.parse(e.data)));
    source.addEventListener('error', () => {
      setLive('Connection lost – reconnecting…');
      if (source && source.readyState === EventSource.CLOSED) {
        // The server ended the stream (e.g. session expired): fall back to polling, which also re-checks the login.
        stopLive();
        pollTimer = setInterval(poll, 15000);
        poll();
      }
    });
  }

  async function init() {
    if (!/^KV-\d{4}-\d{4,6}$/.test(orderNumber)) {
      showError('No valid order number was given. Open tracking from your orders on the account page.');
      return;
    }
    try {
      const t = await api(`/api/orders/${encodeURIComponent(orderNumber)}/tracking`);
      onStatus(t);
      if (!t.done || t.demo) startLive();
    } catch (err) {
      if (err.status === 401) {
        location.replace(`login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
        return;
      }
      showError(err.message);
    }
  }

  window.addEventListener('pagehide', stopLive);
  init();
})();
