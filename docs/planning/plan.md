# Implementation Plan

## 1. Teknisk lösning

Java 21 med inbyggd HTTP-server. Frontend består av HTML, CSS och JavaScript. Ingen extern dependency krävs.

## 2. Arkitektur

Servern levererar både webbplatsen och `GET /api/catalog`. Frontend hämtar katalogen från API:t och skickar produktobjekt till en fristående kompatibilitetsmotor.

## 3. Katalog-API, datakälla och dynamiska uppdateringar

API:t läser `docs/data/catalog.json` vid varje kataloghämtning. Det returnerar kategoriarrayer utan hårdkodade produktlistor i frontend. Knappen "Hämta katalog igen" läser aktuella data.

## 4. Datamodell för datorbygget

Ett bygge innehåller högst en produkt i varje kategori: cpu, gpu, motherboard, ram, storage, psu och case. Valet lagras i webbläsaren under sessionen.

## 5. Kompatibilitetsmotor

Motorn använder produktfält och kontrollerar socket, chipset, RAM, PSU, chassi och lagring. Formfaktorer och chipset normaliseras. Okänd lagringsdata ger en tydlig varning men blockerar inte slutförande.

## 6. Användargränssnitt

Katalogen visas per kategori. Kunden kan välja, byta och ta bort delar. Bygget visar saknade delar, kontroller, varningar och en knapp för slutförande.

## 7. Valt designspråk

80-tal: CRT-inspirerad panel, mörk skärm, grön terminaltext och medföljande VT323-typsnitt.

## 8. Responsivitet

Fluid rutnätslayout. Smala skärmar visar en kolumn utan horisontell skrollning.

## 9. Teststrategi (API, enhet, acceptans)

Enhetstester täcker affärsregler och normalisering. Manuella kontrollfall täcker API-fel, kataloguppdatering, mobil layout och slutförande.

## 10. Risker och antaganden

Seedfilen innehåller inte alltid detaljer om SATA och M.2. Detta visas som ej verifierat för lagring och blockerar inte slutförande enligt godkänt beslut.

## 11. Kravspårbarhet

FR-01, FR-02 och FR-07–08: API och dynamisk katalog. FR-03–06 samt BR-01–12: bygge och kompatibilitetsmotor. NFR-01, NFR-04 och NFR-05: responsiv, felhantering och tillgänglig status.

## 12. Lokal start och deployment

Kompilera med `javac` och starta med `java`. Exakta kommandon dokumenteras i README efter verifiering.
