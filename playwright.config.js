import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Testerna kör mot en egen datakälla (kopia av seed) så att data/catalog-store.json inte påverkas.
export const ACCEPTANCE_STORE = join(tmpdir(), 'kretsverket-acceptance', 'catalog-store.json');
// Egen databas per körning (raderas inte medan servern har den öppen)
const ACCEPTANCE_DB = join(tmpdir(), 'kretsverket-acceptance', `kunder-${process.pid}.db`);
const PORT = 3123;
const channel = process.env.PW_CHANNEL ?? 'msedge'; // installerad Edge; sätt PW_CHANNEL="" för Playwrights Chromium

export default defineConfig({
  testDir: 'tests/acceptance',
  workers: 1, // dynamiska katalogtester ändrar den delade datakällan
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  globalSetup: './tests/acceptance/global-setup.js',
  use: { baseURL: `http://localhost:${PORT}`, channel: channel || undefined, locale: 'sv-SE' },
  projects: [
    { name: 'dator', use: { viewport: { width: 1366, height: 900 } } },
    { name: 'mobil', use: { ...devices['Pixel 7'], channel: channel || undefined } },
  ],
  webServer: {
    command: 'node server/index.js',
    url: `http://localhost:${PORT}/api/catalog`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), CATALOG_FILE: ACCEPTANCE_STORE, DB_FILE: ACCEPTANCE_DB, RATE_LIMIT_REGISTER: '100000', RATE_LIMIT_LOGIN_IP: '100000', RATE_LIMIT_TRACK: '100000' },
  },
});
