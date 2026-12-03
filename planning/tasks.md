# Implementation Tasks

Statusvärden: TODO, IN_PROGRESS, DONE, BLOCKED. DONE används först efter
godkända tester.

| Task ID | Beskrivning | Krav | Beroende | Tester | DoD | Status |
|---|---|---|---|---|---|---|
| T-01 | Skapa Node.js-projekt och testmiljö. | Constitution 2, 4 | - | Testkommando | Start dokumenterad | DONE |
| T-02 | Skapa runtime-katalog från seeddata utan att ändra seedfilen. | FR-07, data-contract | T-01 | Seedintegritet | Seeddata bevarad | DONE |
| T-03 | Skriv tester för kompatibilitet och status. | BR-01–12 | T-01 | Enhetstester | Tester skrivna före kod | DONE |
| T-04 | Implementera ren kompatibilitetsmotor. | FR-04–05, BR-01–12 | T-03 | Enhetstester | Alla regler passerar | DONE |
| T-05 | Skriv API-tester för katalog, fel och uppdatering. | FR-07–08, NFR-04 | T-02 | API-tester | Tester skrivna före kod | DONE |
| T-06 | Implementera `GET /api/catalog` med dynamisk runtime-katalog. | FR-07–08 | T-05 | API-tester | Ny och ändrad produkt fungerar | DONE |
| T-07 | Skriv gränssnittstester för katalog, val och slutförande. | FR-01–06 | T-04, T-06 | Acceptanstester | Tester skrivna före kod | IN_PROGRESS |
| T-08 | Implementera 90-talsgränssnitt och API-hämtning. | FR-01–06, NFR-02, NFR-05 | T-07 | Acceptanstester | Alla sju kategorier fungerar | IN_PROGRESS |
| T-09 | Implementera mobil- och tangentbordsstöd. | NFR-01, NFR-05 | T-08 | Mobil- och tillgänglighetstest | Mobil verifierad | IN_PROGRESS |
| T-10 | Verifiera dynamisk katalog och API-fel. | FR-08, NFR-04 | T-06, T-08 | API- och acceptanstest | Ingen falsk godkänning | DONE |
| T-11 | Dokumentera start, API och testkörning i README. | DoD, FR-07 | T-01–T-10 | Dokumentationskontroll | Instruktioner verifierade | DONE |
| T-12 | Kör full verifiering och dokumentera resultat. | DoD | T-01–T-11 | Full testsvit | Utvecklaren granskar | BLOCKED |
