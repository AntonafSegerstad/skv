# Implementation Plan

Status: **Godkänd med beslut D-01–D-08 (se `specs/decisions.md`), 2026-12-10.** Där tabellen nedan skiljer sig från besluten gäller besluten: xlsx styr, endast steg 1, NVMe-regel A, modern webbutik, priser = inköp × 1,10 × 1,25 inkl. moms och en varukorg i sessionen.
Underlag: `specs/*`, `data/Katalog.txt`, `data/Kretsverket Affärsberattelse.docx`, `data/Kretsverket_krav.xlsx` (flikarna Krav och Beslut).

## 0. Analys av underlaget: oklarheter och motsägelser

| ID | Fynd | Förslag (kräver beslut) |
|----|------|-------------------------|
| O-01 | Specs (`data-contract.md`) pekar på `data/catalog.json`, men filen har bytt namn till `data/Katalog.txt`. Innehållet är samma JSON (126 produkter, `_meta.vibe_lab.catalog_version` 1.0.0, källa 2.1.1). | `Katalog.txt` blir seedfil för API:t. Den lämnas oförändrad. Specs uppdateras med det nya filnamnet först efter godkännande. |
| O-02 | **Omfattningen skiljer sig åt.** `specification.md` avgränsar till steg 1 ("Där slutar etappen", konto/varukorg/order utanför). Affärsberättelsen och `Kretsverket_krav.xlsx` (KR-019–KR-036) beskriver även steg 2 (konto, kunddatabas, bonus) och steg 3 (montering, tomtens släde, leveranstider). Beslut B04–B08 för steg 2–3 är öppna och saknar värden (arbetstid, lastgräns, restider m.m.). | Bygg **steg 1** nu: KR-001–KR-018, KR-037, KR-038, KR-041, KR-051, KR-052 samt tillgänglighetskraven KR-053–KR-065 i den mån de gäller steg 1. Steg 2–3 kan inte byggas utan att värden fabriceras. |
| O-03 | Varukorg: specen säger att knappen bara ska bekräftas och att ingen varukorg skapas (FR-06). KR-016 säger att bygget "läggs till i varukorgen med samma komponenter". | Knappen "Lägg i varukorg" visar en bekräftelse med byggets komponent-ID:n. Ingen varukorg sparas. API:t får `POST /api/build/validate` så att servern kan kontrollera bygget på nytt (KR-052). |
| O-04 | **Lagring (BR-07/KR-013/B03).** Moderkorten har `m2_slots` (2–5) men inget fält för NVMe-stöd per plats och inget fält för SATA-portar. Strikt tolkning betyder att inget bygge kan godkännas. | **Förslag A (rekommenderas):** NVMe godkänns om `motherboard.m2_slots ≥ 1`, eftersom alla M.2-platser i katalogen har PCIe/NVMe enligt anteckningarna. SATA kräver det valfria fältet `sata_ports ≥ 1`. Fältet saknas i dag, så SATA ger "Kan inte bedömas" (matchar acceptansscenariot). Saknas `m2_slots` blir kontrollen ej verifierad. Ingen seeddata ändras. **B:** båda gränssnitten ej verifierade tills data kompletteras, vilket betyder att inga byggen kan godkännas. |
| O-05 | Formfaktornamnen skiljer sig: moderkort `Micro-ATX`/`Mini-ITX`, chassi `mATX`/`ITX`. Katalogregeln "ATX > mATX > ITX" antyder att större chassin rymmer mindre kort, medan BR-05 säger "utgå från uttryckligt stöd". | Normalisera namnen och kontrollera endast mot `supports_form_factors` (BR-05). |
| O-06 | Chipset har ibland prefix (`AMD B850`, `Intel Z890`). | Ta bort prefixen AMD/Intel och jämför oberoende av skiftläge (BR-02). |
| O-07 | Katalogens BR-02-text nämner BIOS-uppdatering för B650. Katalogen saknar BIOS-data. | Ingen BIOS-kontroll. Detta dokumenteras som en gräns (B03). |
| O-08 | Priser: `purchase_price_ore` är ett fiktivt inköpspris utan moms, inte ett kundpris (B09). | Visa **inga** priser. |
| O-09 | Antal per kategori (B01): exakt en produkt per kategori, och grafikkort krävs alltid (open-decisions). | Enligt baseline: 7 kategorier × 1. |
| O-10 | Gränsvärden (B02): strikt större för GPU-längd och PSU-effekt. | Enligt BR-04/BR-06 och KR-010/KR-012. |
| O-11 | RAM-kapacitet/kit mot `ram_slots`/`ram_max_gb` och PSU-format mot chassi finns i data men saknar regel. CPU `ram_type` finns också. | Inga extra regler (Simplicity). De visas som specifikationer. |
| O-12 | `_meta` och `performance_tiers` är metadata, inte produkter. | API:t skickar dem i `meta`. Klienten behandlar bara arrayer av objekt med `id` som produkter. |

## 1. Teknisk lösning
- **Node.js 24 utan ramverk och utan körberoenden.** Server: `node:http`. Tester: `node:test`. Node finns redan i miljön och fungerar på Render. Det enda dev-beroendet är Playwright för UI-acceptanstester på dator och mobil.
- Frontend: statisk HTML/CSS och vanilla JS (ES-moduler). Inget byggsteg, alltså ingen frontendombyggnad (FR-08).

## 2. Arkitektur
```
server/            API + statisk filserver
  catalogStore.js  läser datakällan, validerar, normaliserar
  api.js           routes: GET /api/catalog, POST /api/build/validate, GET /config.js
shared/            ren affärslogik, körs i både webbläsare och server
  rules.js         BR-01..BR-07 (egenskapsbaserat)
  build.js         bygglista, fullständighet, status (BR-08..BR-11)
  catalogSchema.js validering av API-svar
public/            presentation (index.html, css, js/ui.js, js/apiClient.js, fonts)
tests/             unit/, api/, acceptance/ (Playwright)
```
Lagren hålls isär (Constitution 4): presentationen anropar `shared/` och `apiClient`, och affärslogiken känner inte till DOM.

## 3. Katalog-API, datakälla och dynamiska uppdateringar
- **Datakälla:** `CATALOG_FILE` (standard `data/catalog-store.json`). Om filen saknas vid start skapas den som en kopia av `data/Katalog.txt`, så att seedfilen förblir orörd. Nya eller ändrade produkter läggs in genom att redigera datakällan. Inget admin-UI och ingen skrivendpoint (enligt spec).
- Filen läses om när dess mtime ändras, så ändringar syns vid nästa hämtning utan omstart och utan frontendändring (FR-08).
- `GET /api/catalog` → 200 `{ meta, categories: { cpu:[], gpu:[], motherboard:[], ram:[], storage:[], psu:[], case:[] } }`. Kategoriarrayerna skickas som de är i datakällan. `Cache-Control: no-store`.
- Ogiltig datakälla (JSON-fel, kategori saknas, dubblett-ID) → 503 med begripligt fel och utan interna spår (KR-049).
- `POST /api/build/validate` `{ selection: {cpu:"id",...} }` → samma regelmotor (`shared/`). Okänt ID ger ett fel (KR-051/KR-052).
- `GET /config.js` sätter `window.KRETS_CONFIG = { apiBaseUrl }` från env `API_BASE_URL` (tom = samma origin). CORS styrs via env `CORS_ORIGIN`.
- Klienten validerar svaret (`catalogSchema`). Fel visas med en "Försök igen"-knapp (NVR-04, KR-037). Ett giltigt tomt svar visas som "Inga delar" (KR-038). Vid ny hämtning behålls val i sessionen. Val vars ID inte längre finns markeras som "okänd del" och blockerar slutförande (KR-041/KR-051).

## 4. Datamodell för datorbygget
`selection = { cpu: id|null, gpu, motherboard, ram, storage, psu, case }` sparas i `sessionStorage`. Statusen beräknas alltid ur selection + aktuell katalog och lagras aldrig.

## 5. Kompatibilitetsmotor
`evaluate(selection, catalog)` → `{ status: 'ofullständigt'|'inkompatibelt'|'ej_verifierbart'|'komplett', missing:[kategori], checks:[{rule, result:'ok'|'konflikt'|'ej_verifierad'|'ej_tillämplig', parts:[id], message}] }`.
- En regel körs när båda dess delar är valda, oavsett valordning (BR-09). Saknas ett nödvändigt fält eller är det ogiltigt blir resultatet `ej_verifierad` (BR-11).
- Prioritet: inkompatibelt > ej verifierbart > ofullständigt > komplett. Konflikter visas även i ett ofullständigt bygge.
- `canCheckout = komplett` (BR-10). Endast egenskaper används, inga ID:n (BR-12).
- BR-04: krav = (tdp + tgp + 150) × 1,2. Kravet uppfylls om wattage > krav. Exempel: 250 + 575 → 1170 W.

## 6. Användargränssnitt
En sida:
1. Kategoriflikar med antal produkter per kategori.
2. Produktlista med namn (vendor + model) och relevanta specifikationer. Knapparna "Välj"/"Vald". Produkter som skulle ge konflikt med nuvarande val märks med en textetikett, men kan ändå väljas.
3. Bygglista med vald del, "Byt" och "Ta bort", samt saknade kategorier.
4. Kontrollpanel med varje regel och dess status i text och ikon (inte bara färg).
5. Knappen "Lägg i varukorg", som är inaktiverad med en förklaring tills bygget är komplett. Efter tryck visas en bekräftelse.

Statusändringar meddelas via `aria-live`. Skip-link, `lang="sv"`, synligt fokus och mål på minst 24 px (KR-053–065).

## 7. Valt designspråk
**Beslutat (D-05):** modern webbutik med vit och ljusgrå bakgrund, en accentfärg, produktkort i rutnät, en fast byggpanel till höger på dator och en bottenpanel på mobil. Typsnitt: systemtypsnitt (design/ har tagits bort av utvecklaren). Ursprungliga alternativ (inaktuellt): 70s, 80s eller 90s. Referenserna är, i tur och ordning: rött/orange stordatorrum med vita konsoler (70s), beige terminal med grön/svart skärm och VT323-typsnitt (80s), samt beige PC-torn och CRT med Arimo-typsnitt (90s). Paletten och komponenterna tas från referensbilderna, och de bifogade OFL-typsnitten används. Inga varumärken återskapas.

## 8. Responsivitet
Mobile first. Under 768 px visas kategorier, lista och bygglista staplade, och en fast statusrad visar byggstatus och slutförandeknapp. Testas vid 320 px bredd och 200 % zoom (KR-058).

## 9. Teststrategi
- **Enhet** (`node:test`): varje regel BR-01–BR-12 med gränsvärden (lika = konflikt), normalisering, saknade fält, oberoende av valordning, nya produkt-ID:n.
- **API** (`node:test` mot en server med temporär datakälla): 200 + sju kategorier + 126 produkter från seed; ny och ändrad produkt syns utan omstart; trasig datakälla ger 503; no-store; CORS; validate-endpoint med okänt ID.
- **Acceptans** (Playwright, dator 1280 px + mobil 390 px): ett test per scenario i `acceptance.feature`, taggat med krav-ID. API-fel simuleras med route-mock.
- Tester skrivs före implementationen av varje uppgift.

## 10. Risker och antaganden
- Lagringsregeln (O-04) avgör om något bygge kan godkännas.
- Render: filsystemet är flyktigt, så ändringar i datakällan på servern försvinner vid omdeploy. Det är acceptabelt eftersom ingen databas krävs. Alternativt pekar `CATALOG_FILE` på en persistent disk.
- Godkänd kontroll är ingen garanti för fysisk kompatibilitet (kylare, BIOS och PSU-format kontrolleras inte).

## 11. Kravspårbarhet
Se `planning/tasks.md`, där varje uppgift har krav-ID och tester. Testnamn börjar med krav-ID (t.ex. `BR-04: ...`), och en matris skrivs i README vid leverans.

## 12. Lokal start och deployment
`npm install` (endast dev för Playwright) → `npm start` (port `PORT`, standard 3000) → http://localhost:3000. `npm test` (enhet + API), `npm run test:acceptance`. Render: Web Service, `npm start`, env `PORT`, `API_BASE_URL`, `CORS_ORIGIN`, `CATALOG_FILE`.
