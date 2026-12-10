# Kretsverket

Webbplats där kunden bygger sin dator ur katalogen, skapar konto och beställer montering och hemleverans med tomtens släde.
Byggd utifrån *Kretsverket Affärsberättelse.docx* (steg 1–3) och *Kretsverket_krav.xlsx* (KR-001 – KR-065).

## Kör lokalt

Kräver **Node.js 22.13 eller senare** (använder inbyggda `node:sqlite`). Inga npm-paket behöver installeras.

```bash
npm start          # eller: node server.js
```

Öppna sedan <http://localhost:3000>.

| Miljövariabel | Standard | Beskrivning |
|---|---|---|
| `PORT` | `3000` | Port |
| `DB_FILE` | `data/kretsverket.db` | SQLite-fil för kunddatabasen (skapas automatiskt) |
| `CATALOG_FILE` | `Katalog.txt` | Katalogens JSON |
| `TLS_CERT`, `TLS_KEY` | – | Sökvägar till certifikat och nyckel. Då körs HTTPS och cookies markeras `Secure`. |
| `SECURE_COOKIES` | – | Sätt `1` bakom en TLS-terminerande proxy (t.ex. Render) |

Tester: `npm test` (enhetstester för regler och leveransplanering samt API-tester mot en databas i minnet).

## Struktur

```
server.js          HTTP-server, API och statiska filer
lib/catalog.js     Läser Katalog.txt
lib/compat.js      Fullständighet och kompatibilitet (används av både bygglista och beställning)
lib/delivery.js    Leveransplanering: arbetstid, släde, last, rutt, orderstatus
lib/db.js          SQLite-schema, lösenordshashning, transaktioner
public/            Klient (HTML, CSS, JavaScript utan ramverk)
test/              node:test
```

## API

| Metod | Sökväg | Beskrivning |
|---|---|---|
| GET | `/api/catalog` | Hela katalogen, kategorier och metadata |
| GET | `/api/catalog/:kategori` | `cpu`, `gpu`, `motherboard`, `ram`, `storage`, `psu`, `case` |
| GET | `/api/components/:id` | En komponent (404 om okänd) |
| GET | `/api/compatibility-rules` | Katalogens regeltexter |
| POST | `/api/build/check` | `{ build: { cpu, gpu, motherboard, ram, storage: [], psu, case } }` → status, saknade delar, konflikter, ”kan inte bedömas” |
| POST | `/api/auth/register` · `/login` · `/logout` | Konto och session (HttpOnly-cookie, SameSite=Strict) |
| GET/PUT | `/api/me` | Kunduppgifter |
| POST/PUT/DELETE | `/api/me/addresses[/:id]` | Adresser |
| PUT | `/api/me/bonus` | `{ member: true/false }` |
| GET | `/api/delivery/slots?assembly=1` | Leveranstider med tillgänglighet |
| POST | `/api/orders` | Beställning, kräver `idempotency_key` |
| GET | `/api/orders` · `/api/orders/:ordernummer` | Egna beställningar med aktuell status |

## Beslut för de öppna frågorna (B01–B11)

Beslutsbladet i kravdokumentet listar alla frågor som öppna. Implementationen använder följande. Värdena finns samlade i `lib/compat.js` och `lib/delivery.js` och kan ändras där.

| ID | Beslut i implementationen |
|---|---|
| B01 | En del per kategori. Undantagen är lagring, där 1–4 enheter tillåts (NVMe begränsas av moderkortets M.2-platser), och minne, där flera likadana kit kan väljas så länge antal kit × moduler per kit ryms i moderkortets RAM-platser (högst 4 kit). Delar som inte passar med det som redan är valt gråas ut, konflikter får förslag på ersättare och ett komplett bygge kan slumpas fram. |
| B02 | Strikt större: ett grafikkort med samma längd som chassits gräns ger konflikt. |
| B03 | Katalogens sju regler i `_meta.compatibility_rules` följs och delar som bryter mot dem gråas ut redan när man väljer. Vi gissar inte. **SATA-lagring** gråas ut och ger ”Kan inte bedömas”, eftersom katalogen saknar uppgift om SATA-portar och regeln om ledig plats därför inte kan kontrolleras. En **Gen5 NVMe på ett moderkort som anges som Gen4** ger konflikt, eftersom gränssnittet ska matcha en plats. Chassin följer ordningen ATX > mATX > ITX: ett chassi rymmer kort som är lika stora eller mindre än chassits format, även om de inte står i `supports_form_factors`. NVMe räknas mot `m2_slots`, och fler enheter än platser ger konflikt. Moderkortets `pcie_gen` antas gälla M.2-platserna. BIOS kontrolleras inte. ”Kan inte bedömas” stoppar tillägg i varukorgen (KR-018). Formaten normaliseras (`Micro-ATX` = `mATX`, `Mini-ITX` = `ITX`) och likaså chipset (`AMD A620A` = `A620A`), eftersom katalogen skriver dem olika i olika kategorier. |
| B04 | Inloggning med e-post och lösenord (minst 10 tecken). Namn krävs, telefon är frivilligt. Adressen kräver mottagare, gatuadress, femsiffrigt postnummer och ort. Högst 10 adresser. |
| B05 | En beställning blir ett *tidigare inköp* när status är **Levererad**. Pågående beställningar visas separat. |
| B06 | Åtgärderna är *Bli medlem* och *Avsluta medlemskap*, och medlemsdatum sparas. Inga poäng eller rabatter. |
| B07 | Tomten levererar bara på julafton (24/12), i halvtimmesluckor 08:00–20:00. Luckorna 15:00–15:30 och 15:30–16:00 är stängda eftersom Kalle Anka visas på SVT, och det står i kassan när man väljer tid. Varje lucka är en egen rutt och luckorna överlappar inte, så släden kör en rutt i taget. Lastgränsen är 4 enheter per lucka: en monterad dator tar 2, omonterade delar tar 1. Släden är snabb: 5 min från depån, 5 min tillbaka, 5 min mellan stopp och 5 min per stopp, vilket ger högst 2 stopp per lucka. Montering kräver 2 arbetsdagars ledtid och omonterat 1 (verkstaden arbetar mån–fre, inte 24–26/12, 31/12 eller 1/1). Om ledtiden inte hinns före årets julafton erbjuds nästa års. Kapaciteten kontrolleras igen i en låst transaktion vid bokning (KR-044). |
| B08 | Statusarna är Beställd → Under montering → Klar för leverans → På väg → Levererad. De beräknas från klockan och den bokade rutten, så ingen personal behöver uppdatera dem. Utan montering hoppas ”Under montering” över. |
| B09 | Katalogens fiktiva `purchase_price_ore` visas som pris exkl. moms. Monteringen kostar fiktiva 499 kr. Ingen betalning sker. |
| B10 | Inga mätvärden satta. |
| B11 | Målet är WCAG 2.2 AA. Bland annat finns skip-länk, fokus på sidrubrik vid sidbyte, synligt fokus, en live-region för statusmeddelanden, felsammanfattning med länkar till fälten, status i text och symbol (inte bara färg), `autocomplete` på alla fält och 44 px stora klickytor. Sidan fungerar vid 320 px bredd. En manuell granskning med skärmläsare återstår. |

## Säkerhet

- Lösenord lagras som scrypt-hash med unikt salt (KR-048).
- Sessionstoken lagras hashad. Cookien är HttpOnly och SameSite=Strict.
- All åtkomst till kund- och orderdata filtreras på inloggad kund. Andra kunders order-ID ger 404 (KR-046, KR-047).
- Byggkontroll, adressägarskap och leveranskapacitet kontrolleras på servern vid varje beställning (KR-052).
- Felmeddelanden innehåller inga interna detaljer, och loggen innehåller bara metod, sökväg och feltyp (KR-049).
- Lokalt körs HTTP. För KR-050 körs HTTPS med `TLS_CERT`/`TLS_KEY` eller bakom Renders TLS med `SECURE_COOKIES=1`.

## Datakälla

Komponentdata: TechFuelHQ PC Builder Parts Dataset (CC BY 4.0). <https://techfuelhq.com/tools/pc-builder/>
