// Kretsverket local web server. No dependencies: requires Node.js >= 22.13 (built-in node:sqlite).
//   npm start            start the shop on http://localhost:8080
//   npm run demo         same, but replays Christmas Eve at 60x speed so delivery tracking can be watched live
//   npm run seed         create the database with test accounts
//
// Environment variables:
//   PORT            port to listen on (default 8080)
//   HOST            interface to bind (default 127.0.0.1 – only this computer can connect)
//   DB_FILE         SQLite database file (default data/kretsverket.db)
//   ALLOWED_HOSTS   comma-separated host names the server answers to (default localhost,127.0.0.1,[::1])
//   SECURE_COOKIES  set to "true" when the shop is served over HTTPS (adds Secure + __Host- cookie prefix)
//   DEMO_SPEED      speed of the simulated Christmas Eve in demo mode (default 60)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('./server/db');
const { createApp } = require('./server/app');
const { demoClock } = require('./server/delivery');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'kretsverket.db');
const DEMO = process.argv.includes('--demo');
const DEMO_SPEED = Number(process.env.DEMO_SPEED) || 60;

const db = openDatabase(DB_FILE);
const parts = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'parts.txt'), 'utf8'));
const app = createApp({
  db,
  parts,
  allowedHosts: (process.env.ALLOWED_HOSTS || 'localhost,127.0.0.1,[::1]').split(',').map((h) => h.trim().toLowerCase()),
  secureCookies: process.env.SECURE_COOKIES === 'true',
  // In demo mode only the delivery tracking uses the simulated clock; bookings and sessions use real time.
  trackingNow: DEMO ? demoClock(DEMO_SPEED) : undefined,
  demo: DEMO ? { speed: DEMO_SPEED, loop_minutes: Math.round((15 * 60) / DEMO_SPEED) } : null,
});

const server = http.createServer(app);
server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.listen(PORT, HOST, () => {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  console.log(`Kretsverket running at http://localhost:${PORT}`);
  if (DEMO) console.log(`Demo mode: Christmas Eve is replayed at ${DEMO_SPEED}x speed for delivery tracking.`);
  if (users === 0) console.log('The database has no accounts yet. Run "npm run seed" to add test accounts.');
});
