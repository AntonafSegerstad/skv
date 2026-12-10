'use strict';
// Laddar Katalog.txt (JSON) och erbjuder uppslag per kategori och ID (KR-001, KR-002, KR-051).
const fs = require('fs');
const path = require('path');

const CATEGORIES = [
  { key: 'cpu', label: 'Processor' },
  { key: 'gpu', label: 'Grafikkort' },
  { key: 'motherboard', label: 'Moderkort' },
  { key: 'ram', label: 'Minne' },
  { key: 'storage', label: 'Lagring' },
  { key: 'psu', label: 'Nätaggregat' },
  { key: 'case', label: 'Chassi' },
];
const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

function loadCatalog(file = process.env.CATALOG_FILE || path.join(__dirname, '..', 'Katalog.txt')) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byId = new Map();
  const components = {};
  for (const key of CATEGORY_KEYS) {
    const list = Array.isArray(raw[key]) ? raw[key] : [];
    components[key] = list.map((c) => ({ ...c, category: key }));
    for (const c of components[key]) byId.set(c.id, c);
  }
  return {
    meta: {
      version: raw._meta && raw._meta.version,
      attribution: raw._meta && raw._meta.attribution_required,
      compatibility_rules: (raw._meta && raw._meta.compatibility_rules) || [],
      pricing: raw._meta && raw._meta.vibe_lab && raw._meta.vibe_lab.pricing,
    },
    performance_tiers: raw.performance_tiers || {},
    components,
    byId,
  };
}

module.exports = { loadCatalog, CATEGORIES, CATEGORY_KEYS };
