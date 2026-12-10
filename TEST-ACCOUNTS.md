# Kretsverket – test accounts, delivery and security notes

## Run

```
npm run seed        # create data/kretsverket.db with the test accounts below
npm start           # http://localhost:8080 (real time)
npm run demo        # same, but Christmas Eve is replayed at 60x speed so delivery tracking moves
npm test            # compatibility, API/security and delivery tests
npm run seed:reset  # wipe the database and re-create the test data (stop the server first)
```

Requires Node.js 22.13 or newer (uses the built-in `node:sqlite`; no npm packages).

## Test accounts (for testing only – never use in production)

| Username         | Password                   | Address / sleigh zone       | Test data |
|------------------|----------------------------|-----------------------------|-----------|
| `anna.andersson` | `Pepparkaka-Snö-2026`      | Stockholm (15:00–17:00)     | Christmas order KV-2026-1002, assembled, delivery 16:00–17:00 |
| `erik_nilsson`   | `Glögg och lussekatter!`   | Göteborg (18:00–20:00)      | Christmas order KV-2026-1003, 2 computers as parts, 18:00–19:00 |
| `sofia-lind`     | `Renarna-Drar-Släden-9`    | Malmö / Skåne (21:00–22:00) | no orders – try a full checkout with assembly + home delivery |
| `tomten`         | `Nordpolen-Verkstad-24dec` | Kiruna (09:00–11:00)        | Christmas order KV-2026-1006, assembled, 09:00–10:00 (delivered first in the demo) |

Log in with the username or the email address (`<first part of username>@example.com`, see `scripts/seed.js`).

**Sleigh space to try out:** other customers have already booked space, so in Stockholm the 15:00 slot is full
and 16:00 has room for one computer *as parts* but not an assembled one. Kiruna 10:00 is full. Skåne 21:00 has room for one assembled computer.

## Assembly and delivery

- **Assembly:** optional, 799 kr per computer excl. VAT (`ASSEMBLY_FEE_ORE` in `server/app.js`).
- **Delivery:** home delivery by Santa's sleigh on 24 December (free, `DELIVERY_FEE_ORE`) or collection in store.
- **Route and slots** (`server/delivery.js`): the sleigh flies north to south and passes each zone during fixed one-hour slots.
  The zone comes from the first two digits of the Swedish postal code. Only addresses in Sweden can get home delivery.
- **Sleigh space:** 12 units per slot; an assembled computer takes 3 units, parts in boxes take 2. The check runs inside the
  order's database transaction, so two customers cannot book the last space at the same time. Bookings close when the sleigh leaves (08:30 on 24 December).
- **Live tracking:** `track.html?order=…` (linked from the order confirmation and the account page). The server pushes updates
  with Server-Sent Events (fallback: polling) until the order is delivered. Customers can only track their own orders.
- **Demo mode** (`npm run demo`): only the tracking clock is simulated – it replays 24 December 08:00–23:00 at 60× speed and loops
  about every 15 minutes. Bookings, sessions and prices always use the real date.

## What is stored

`users` (username, email, name, phone, delivery address, marketing consent, timestamps, password hash),
`orders` + `order_items` (purchase history with a snapshot of the delivery address, prices, assembly and delivery slot),
`sleigh_reservations` (space booked in the sleigh per slot), `bonus_transactions` (bonus point ledger – 100 welcome points,
then 1 point per 10 kr incl. VAT), `sessions` (hashed session tokens), `auth_throttle` (brute-force counters) and `auth_events` (security audit log).

## Security measures

- **Password storage:** scrypt (N=2^17, r=8, p=1) with a random 16-byte salt per user, self-describing hash format with automatic re-hashing if parameters are raised. Plain passwords are never stored or logged.
- **Password policy (NIST SP 800-63B / OWASP ASVS):** 12–128 characters, any Unicode (NFKC-normalised), no forced composition rules, blocklist of common passwords, must not contain username/email. Paste and password managers are allowed.
- **Brute-force protection:** 5 failed log-ins per account → 15-minute lock; 25 failures per IP → 15-minute lock; account creation limited per IP; re-authentication attempts limited. Counters live in the database, so a restart does not reset them.
- **No user enumeration on log-in:** the same message and similar timing whether or not the account exists (a dummy hash is checked for unknown users).
- **Sessions:** 256-bit random tokens; only SHA-256 hashes are stored. Cookie is `HttpOnly; SameSite=Strict` (plus `Secure` and the `__Host-` prefix with `SECURE_COOKIES=true` behind HTTPS). New token on every log-in (prevents session fixation), 30-minute idle timeout, 12-hour absolute lifetime, server-side logout, “log out on all devices”, and all sessions are revoked when the password changes.
- **Re-authentication:** current password required to change password, change email or delete the account.
- **CSRF:** SameSite=Strict cookies, JSON-only API (`Content-Type: application/json`), Origin and `Sec-Fetch-Site` checks on every state-changing request.
- **Server hardening:** binds to 127.0.0.1 by default, Host-header allow-list (DNS rebinding), 16 KB body limit, request timeouts, path-traversal protection, generic 500 errors (details only in the server log), max 3 live tracking streams per customer.
- **Security headers:** strict Content-Security-Policy (no inline scripts or styles), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, COOP/CORP, `Permissions-Policy`, `Cache-Control: no-store` on the API.
- **SQL injection:** every query is a prepared statement with bound parameters.
- **Order integrity:** the server re-checks compatibility, slot availability and sleigh space, and recalculates all prices, fees, VAT and bonus points; prices sent by the browser are ignored.
- **Privacy:** customers can delete their account, which removes their sessions, orders, sleigh bookings and bonus points. Tracking returns 404 for other customers' orders.

## Before going to production

- Serve over HTTPS (reverse proxy) and start with `SECURE_COOKIES=true`; add HSTS at the proxy.
- Set `ALLOWED_HOSTS` to the real host name.
- Remove the test accounts: stop the server, delete `data/kretsverket.db` and start the server again without running the seed.
- Add email verification and a password-reset flow (needs an email service).
- Consider multi-factor authentication for customer accounts.
