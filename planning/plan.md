# Implementation Plan

Status: föreslagen för granskning, 2026-12-03.

## 1. Teknisk lösning

Node.js kör ett litet katalog-API och serverar webbplatsen. Klienten hämtar
`GET /api/catalog` vid start och vid användarens begäran om ny hämtning.

## 2. Arkitektur

- `server.mjs`: HTTP-server och API.
- `data/catalog.json`: oförändrad seedfil.
- `data/runtime-catalog.json`: API:ts ändringsbara datakälla, skapad från seedfilen.
- `src/`: validering och kompatibilitetslogik utan gränssnittskod.
- `public/`: HTML, CSS och JavaScript som hämtar data från API:t.
- `test/`: automatiska tester för API och affärsregler.

## 3. Katalog-API, datakälla och dynamiska uppdateringar

API:t returnerar de sju kategoriarrayerna från `runtime-catalog.json`.
Servern läser filen för varje API-anrop. En ändrad produkt eller ny produkt
visas därför vid nästa kataloghämtning utan ändrad eller ombyggd klient.
API:t validerar grundstrukturen och returnerar ett begripligt fel vid ogiltig
data. Seedfilen används bara för att skapa den första runtime-filen och ändras
inte.

## 4. Datamodell för datorbygget

Bygget innehåller högst en vald produkt per kategori: CPU, GPU, moderkort,
RAM, lagring, nätaggregat och chassi. Alla sju krävs för ett komplett bygge.
GPU är därför obligatorisk för slutförande, även om en CPU har inbyggd grafik.

## 5. Kompatibilitetsmotor

Motorn använder produktfält, inte produkt-ID:n. Den kontrollerar socket,
chipset, RAM-typ, PSU-effekt, chassiformat, GPU-längd och lagringsanslutning.
Den skiljer på godkänd, konflikt, saknad kontroll och ej verifierad kontroll.
SATA eller NVMe utan fullständig anslutningsdata visas som ej verifierad och
blockerar slutförande.

## 6. Användargränssnitt

Kunden kan hitta produkter per kategori, läsa produktinformation, välja,
byta och ta bort val. Bygget visar saknade delar och en textbaserad status.
Slutförandeknappen är aktiv endast för ett komplett kompatibelt bygge. Ett
tryck visar en bekräftelse utan order eller varukorg. Ett API-fel visar en
feltext och en knapp för ny hämtning.

## 7. Valt designspråk

90-tal. Gränssnittet använder de bifogade 90-talsreferenserna: beige datorer,
CRT-former, tydliga paneler och enkel systemtypografi. Arimo och IBM Plex Mono
används från projektets fontfiler.

## 8. Responsivitet

Samma funktioner ska fungera på dator och mobil. Smala skärmar får en kolumn,
stora tryckytor och ingen sidledsrullning. Tangentbord kan nå alla val och
status förklaras med text, inte bara färg.

## 9. Teststrategi (API, enhet, acceptans)

Tester skrivs före motsvarande kod. Enhetstester täcker BR-01 till BR-12,
inklusive gränserna "strikt större än". API-tester täcker giltig, ändrad, ny,
otillgänglig och ogiltig katalog. Acceptanstester täcker scenarierna i
`specs/acceptance.feature`, samt mobilflöde och tangentbord.

## 10. Risker och antaganden

- Det finns ingen fullständig SATA- eller M.2-data. Resultatet blir ej
  verifierat, enligt utvecklarens beslut.
- Katalogens inköpspris visas inte som kundpris.
- Ingen driftmiljö eller publicering är beslutad. Första leveransen verifieras
  lokalt.
- API-kontraktet är `GET /api/catalog`.

## 11. Kravspårbarhet

Varje uppgift i `planning/tasks.md` har krav-ID och testtyp. Tester namnges
med samma krav-ID där det är möjligt. README dokumenterar slutliga kommandon,
API-adress och testresultat.

## 12. Lokal start och deployment

Lokal start, API-konfiguration och testkommandon dokumenteras i README när
de finns och har verifierats. Ingen deployment ingår före ett nytt beslut.
