// OWASP: gemensamma säkerhetsfunktioner – säkerhetshuvuden, klient-IP, begränsning av försök och säkerhetslogg.
import { createHash } from 'node:crypto';

/** A05: strikt Content-Security-Policy och övriga säkerhetshuvuden. Sidan har inga inline-skript eller inline-stilar. */
export function securityHeaders(res, { https = false, apiBaseUrl = '' } = {}) {
  let apiOrigin = '';
  try { apiOrigin = apiBaseUrl ? new URL(apiBaseUrl).origin : ''; } catch { apiOrigin = ''; }
  const csp = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
    `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}`, "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

/** Klientens IP. X-Forwarded-For används bara om servern uttryckligen står bakom en betrodd proxy (TRUST_PROXY=1). */
export function clientIp(req, trustProxy = false) {
  if (trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress ?? 'okänd';
}

/** A07: enkel begränsning av försök per nyckel inom ett tidsfönster. */
export function createLimiter(max, windowMs) {
  const entries = new Map();
  const live = (e) => e && Date.now() - e.first < windowMs;
  return {
    blocked: (key) => { const e = entries.get(key); return live(e) && e.count >= max; },
    hit(key) {
      if (entries.size > 10000) for (const [k, e] of entries) if (!live(e)) entries.delete(k);
      let e = entries.get(key);
      if (!live(e)) { e = { count: 0, first: Date.now() }; entries.set(key, e); }
      e.count += 1;
      return e.count;
    },
    reset: (key) => entries.delete(key),
    max,
  };
}

/** A09: säkerhetshändelse i loggen. Identiteter loggas bara som korta hashar – aldrig e-post, lösenord eller token (KR-049). */
export const pseudonym = (v) => createHash('sha256').update(`krets:${String(v)}`).digest('hex').slice(0, 10);
export function securityLog(event, details = {}) {
  const parts = Object.entries(details).map(([k, v]) => `${k}=${v}`).join(' ');
  console.warn(`[säkerhet] ${new Date().toISOString()} ${event}${parts ? ` ${parts}` : ''}`);
}
