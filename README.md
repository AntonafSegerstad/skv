# Kretsverket – bygg din dator, med leverans på julafton

En webbutik där kunden bygger en dator av komponenter ur Kretsverkets katalog (eller väljer ett färdigt bygge), ser direkt vad som passar ihop och beställer. Tomten monterar datorn, slår in den i julklappspapper och levererar den med sin släde på julafton. Betalning sker mot faktura med 14 dagars betalningstid.

- **Steg 1:** datorbygge, kompatibilitetskontroll, färdiga byggen och varukorg.
- **Steg 2:** konto, kunduppgifter, bonusmedlemskap och inköpshistorik.
- **Steg 3:** montering, leveranstid och kapacitet för tomtens släde, orderstatus och faktura. Man kan också beställa som gäst.

Kravkälla: `data/Kretsverket_krav.xlsx` (KR-001–KR-065). **Kravuppfyllnad med bevis per krav, inklusive WCAG och OWASP: [`specs/kravuppfyllnad.md`](specs/kravuppfyllnad.md).** Utvecklarens beslut finns i `specs/decisions.md` (D-01–D-26).

## Snabbstart

Kräver Node.js 22.13 eller senare (testat med 24, inbyggd `node:sqlite`). Servern har inga körberoenden.

```bash
npm install            # endast testverktyg (Playwright, axe)
npm start              # http://localhost:3000
```

## Konfiguration (miljövariabler)

| Variabel | Standard | Beskrivning |
|----------|----------|-------------|
| `PORT` | `3000` | Serverns port |
| `CATALOG_FILE` | `data/catalog-store.json` | Katalog-API:ts datakälla. Skapas från seed vid första start. |
| `SEED_FILE` | `data/Katalog.txt` | Ursprunglig katalog. Läses, men ändras aldrig. |
| `SUPPLEMENT_FILE` | `data/catalog-supplement.json` | Kompletterande fält, t.ex. `integrated_graphics` med källa (D-14). |
| `PRESETS_FILE` | `data/presets.json` | Färdiga byggen (D-13) |
| `DELIVERY_FILE` | `data/delivery.json` | Leveransregler: julafton, tidsfönster, Kalle Anka-paus, släde, faktura (D-20–D-24) |
| `DB_FILE` | `data/kretsverket.db` | Kunddatabas (SQLite) |
| `API_BASE_URL` | *(samma origin)* | Adress till katalog-API:t för klienten (via `/config.js`). Kontofunktionerna kräver samma origin. |
| `CORS_ORIGIN` | *(av)* | Tillåtna origins för katalog-API:t |
| `FORCE_HTTPS` | *(av)* | `1` = omdirigera http till https bakom proxy (KR-050) |
| `COOKIE_SECURE` | *(av)* | `1` = Secure-cookies och HSTS |
| `TRUST_PROXY` | *(av)* | `1` = läs klientens IP från `X-Forwarded-For` (krävs bakom Render för att spärrarna ska fungera per kund) |
| `RATE_LIMIT_REGISTER`, `RATE_LIMIT_LOGIN_IP`, `RATE_LIMIT_TRACK` | 20 / 30 / 30 | Max antal försök per IP och 15 min |

**Drift på Render:** sätt `FORCE_HTTPS=1`, `COOKIE_SECURE=1` och `TRUST_PROXY=1`, och låt `DB_FILE` och `CATALOG_FILE` peka på en persistent disk.

## API

| Metod | Sökväg | Beskrivning |
|-------|--------|-------------|
| `GET` | `/api/catalog` | Katalogen: `{ meta, categories }`, `no-store`. Ogiltig datakälla ger 503. |
| `GET` | `/api/presets` | Färdiga byggen |
| `POST` | `/api/build/validate` | Kontrollerar ett urval (samma regler som klienten). Okänt ID ger 422. |
| `GET` | `/api/delivery/slots?computers=N` | Lediga leveransfönster på julafton med kapacitet |
| `POST` | `/api/account/register` · `/login` · `/logout` | Konto och session (HttpOnly-cookie) |
| `GET`/`PUT` | `/api/account/me` | Egna uppgifter |
| `POST` | `/api/account/bonus` | `{ member: true/false }` |
| `GET` | `/api/account/orders` · `/api/account/orders/:nr` | Egna beställningar med status och faktura |
| `POST` | `/api/orders` | Beställning (inloggad eller gäst): `{ requestId, builds, delivery: { windowId, address }, guest? }` |
| `POST` | `/api/orders/track` | Följ beställning: `{ orderNumber, email }` |

### Uppdatera katalog, färdiga byggen och leveransregler (utan kodändring)

Redigera respektive JSON-fil och spara. API:t läser om filen vid nästa anrop, och kunden ser ändringen när sidan laddas om. Nya produkter använder samma fält som befintliga. Kontrollerna använder egenskaperna, aldrig ID:n, och saknade uppgifter ger *Kan inte bedömas*.

## Affärsregler i korthet

| Kontroll | Regel |
|----------|-------|
| Sockel, chipset, minnestyp | Ska matcha (chipset normaliseras utan AMD/Intel-prefix) |
| Strömförsörjning | `wattage_w` > 1,20 × (`tdp_w` + `tgp_w` + 150). Utan grafikkort räknas 0 W. |
| Format och grafikkortslängd | Formatet stöds av chassit, och chassit har strikt mer plats än kortets längd |
| Minne (D-12) | Antal stickor ≤ `ram_slots`, total mängd ≤ `ram_max_gb` |
| Lagring (D-04, D-12) | NVMe-diskar ≤ `m2_slots`. SATA kräver `sata_ports` (saknas i katalogen, så *Kan inte bedömas*). |
| Bildutgång (D-14) | Grafikkort, eller processor med inbyggd grafik |

- **Krockande delar kan inte väljas** (D-09) och visas sist i listan (D-25).
- **Kundpris** = inköp × 1,10 × 1,25, avrundat till närmaste belopp som slutar på 99 kr (D-06, D-11).
- **Leverans:** bara julafton, fönstren 08–10, 10–12, 12–14, 14–15, 16–18 och 18–20, aldrig 15–16 (Kalle Anka). En släde, högst 6 datorer och 4 stopp per tur (D-20, D-21).

## Tester

```bash
npm test                  # enhets-, API- och säkerhetstester (node:test): 122 st
npm run test:acceptance   # Playwright i Edge, dator + mobil: 96 st (inkl. WCAG-granskning)
```

Acceptanstesterna startar en egen server (port 3123) med temporär datakälla och databas. Med `PW_CHANNEL=""` används Playwrights Chromium (`npx playwright install chromium`).

| Svit | Innehåll |
|------|----------|
| `tests/unit` | Regler, bygge, priser, varukorg, konto, leverans, status, faktura |
| `tests/api` | Katalog, konto, beställning, kapacitet och samtidighet, HTTPS, OWASP (`security.test.js`) |
| `tests/acceptance/builder.spec.js` | Steg 1 |
| `tests/acceptance/account.spec.js` | Steg 2–3 och gästbeställning |
| `tests/acceptance/krav.spec.js` | Tangentbordsköp, lagringsfel, sista platsen, XSS |
| `tests/acceptance/wcag.spec.js` | WCAG 2.2 AA: axe, omflöde 320 px, textavstånd, målstorlek, fokus, titlar, språk |

## Struktur

```
server/   app.js (HTTP), accountApi.js (konto/beställning), catalogStore.js (datakällor), db.js (SQLite),
          auth.js (lösenord/token), security.js (säkerhetshuvuden, spärrar, säkerhetslogg), index.js
shared/   catalog, rules, build, pricing, cart, presets, account, delivery – affärslogik för server och webbläsare
public/   index.html, styles.css, js/app.js, js/account.js, js/checkout.js, js/apiClient.js
data/     Katalog.txt (seed, oförändrad), catalog-supplement.json, presets.json, delivery.json
tests/    unit/, api/, acceptance/
```

## Kända begränsningar

Se avsnittet "Kända begränsningar" i [`specs/kravuppfyllnad.md`](specs/kravuppfyllnad.md):
- Manuell skärmläsartest återstår.
- SATA-lagring kräver datakomplettering.
- Fakturan skickas inte via e-post, eftersom ingen e-posttjänst är vald.
- Antagandena om arbetstid och sista beställningsdag behöver bekräftas.

## Licens för data

Komponentdata: TechFuelHQ PC Builder Parts Dataset (CC BY 4.0), https://techfuelhq.com/tools/pc-builder/. Katalogen har kompletterats med fiktiva inköpspriser för övningen.
