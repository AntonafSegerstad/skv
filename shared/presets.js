// D-13: färdiga byggen. Innehållet kommer från API:t (data/presets.json), aldrig från frontendkod.
import { sanitizeSelection } from './build.js';

const isStr = (v) => typeof v === 'string' && v.trim() !== '';

/** Validerar presets-svar. Ogiltiga poster hoppas över. Returnerar { ok, presets } eller { ok:false, error }. */
export function parsePresets(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.presets)) {
    return { ok: false, error: 'Svaret för färdiga byggen har fel format.' };
  }
  const seen = new Set();
  const presets = [];
  for (const p of data.presets) {
    if (!p || typeof p !== 'object' || !isStr(p.id) || !isStr(p.name) || !p.selection || typeof p.selection !== 'object' || seen.has(p.id)) continue;
    seen.add(p.id);
    presets.push({ id: p.id, name: p.name, description: isStr(p.description) ? p.description : '', selection: sanitizeSelection(p.selection) });
  }
  return { ok: true, presets };
}
