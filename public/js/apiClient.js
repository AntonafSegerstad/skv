// Klient för katalog-API:t. Bas-URL konfigureras vid körning (window.KRETS_CONFIG via /config.js).
import { parseCatalog } from '../../shared/catalog.js';
import { parsePresets } from '../../shared/presets.js';

export function createApiClient({ baseUrl = '', fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = 10000 } = {}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');

  async function request(path, opts = {}) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetchImpl(`${base}${path}`, { cache: 'no-store', ...opts, signal: ctrl?.signal });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchCatalog() {
    let res;
    try {
      res = await request('/api/catalog', { headers: { Accept: 'application/json' } });
    } catch {
      return { ok: false, error: { kind: 'network', message: 'Det gick inte att nå katalogen. Kontrollera anslutningen och försök igen.' } };
    }
    if (!res.ok) {
      return { ok: false, error: { kind: 'http', message: `Katalogen kunde inte hämtas (felkod ${res.status}). Försök igen om en stund.` } };
    }
    let data;
    try { data = await res.json(); } catch {
      return { ok: false, error: { kind: 'invalid', message: 'Katalogen svarade med ogiltiga data. Försök igen om en stund.' } };
    }
    const parsed = parseCatalog(data);
    if (!parsed.ok) return { ok: false, error: { kind: 'invalid', message: `Katalogen svarade med ogiltiga data: ${parsed.error}` } };
    return parsed;
  }

  async function validateBuild(selection) {
    let res;
    try {
      res = await request('/api/build/validate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selection }) });
    } catch {
      return { ok: false, error: 'Det gick inte att kontrollera bygget mot servern. Försök igen.' };
    }
    if (res.status !== 200 && res.status !== 422) return { ok: false, error: `Bygget kunde inte kontrolleras (felkod ${res.status}). Försök igen.` };
    try {
      const summary = await res.json();
      if (typeof summary?.canAddToCart !== 'boolean') throw new Error('format');
      return { ok: true, summary };
    } catch {
      return { ok: false, error: 'Servern svarade med ogiltiga data. Försök igen.' };
    }
  }

  async function fetchPresets() {
    try {
      const res = await request('/api/presets', { headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, error: `Färdiga byggen kunde inte hämtas (felkod ${res.status}).` };
      const parsed = parsePresets(await res.json());
      return parsed.ok ? parsed : { ok: false, error: parsed.error };
    } catch {
      return { ok: false, error: 'Färdiga byggen kunde inte hämtas. Försök igen.' };
    }
  }

  /** Steg 2: kontoanrop. Returnerar { ok, status, data, error?, errors? }. Kraschar aldrig. */
  async function call(method, path, body) {
    let res;
    try {
      res = await request(path, {
        method, credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      return { ok: false, status: 0, data: null, error: 'Det gick inte att nå servern. Kontrollera anslutningen och försök igen.' };
    }
    let data = null;
    try { data = res.status === 204 ? null : await res.json(); } catch { data = null; }
    if (res.ok) return { ok: true, status: res.status, data };
    return { ok: false, status: res.status, data, error: data?.error ?? `Något gick fel (felkod ${res.status}). Försök igen.`, ...(data?.errors ? { errors: data.errors } : {}) };
  }

  const account = {
    me: () => call('GET', '/api/account/me'),
    register: (v) => call('POST', '/api/account/register', v),
    login: (email, password) => call('POST', '/api/account/login', { email, password }),
    logout: () => call('POST', '/api/account/logout', {}),
    update: (v) => call('PUT', '/api/account/me', v),
    setBonus: (member) => call('POST', '/api/account/bonus', { member }),
    orders: () => call('GET', '/api/account/orders'),
    placeOrder: (requestId, builds, delivery, guest) => call('POST', '/api/orders', { requestId, builds, delivery, ...(guest ? { guest } : {}) }),
    trackOrder: (orderNumber, email) => call('POST', '/api/orders/track', { orderNumber, email }),
    deliverySlots: (computers) => call('GET', `/api/delivery/slots?computers=${encodeURIComponent(computers)}`),
  };

  return { fetchCatalog, fetchPresets, validateBuild, account };
}
