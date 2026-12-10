import { createApp } from './app.js';

const env = process.env;
const port = Number(env.PORT) || 3000;
const server = createApp({
  catalogFile: env.CATALOG_FILE || new URL('../data/catalog-store.json', import.meta.url),
  seedFile: env.SEED_FILE || new URL('../data/Katalog.txt', import.meta.url),
  supplementFile: env.SUPPLEMENT_FILE || new URL('../data/catalog-supplement.json', import.meta.url),
  dbFile: env.DB_FILE || new URL('../data/kretsverket.db', import.meta.url),
  secureCookies: env.COOKIE_SECURE === '1',
  forceHttps: env.FORCE_HTTPS === '1',
  trustProxy: env.TRUST_PROXY === '1',
  rateLimits: { registerPerIp: Number(env.RATE_LIMIT_REGISTER) || undefined, loginPerIp: Number(env.RATE_LIMIT_LOGIN_IP) || undefined, trackPerIp: Number(env.RATE_LIMIT_TRACK) || undefined },
  deliveryFile: env.DELIVERY_FILE || new URL('../data/delivery.json', import.meta.url),
  presetsFile: env.PRESETS_FILE || new URL('../data/presets.json', import.meta.url),
  corsOrigin: env.CORS_ORIGIN || '',
  apiBaseUrl: env.API_BASE_URL || '',
});

server.listen(port, () => {
  console.log(`Kretsverket körs på http://localhost:${port}  (API: /api/catalog)`);
});
