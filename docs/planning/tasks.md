# Implementation Tasks

| ID | Beskrivning | Krav | Beroende | Tester | DoD | Status |
|---|---|---|---|---|---|---|
| T01 | Skapa katalog-API och statisk server. | FR-07 | – | API-svar | API läser seedfilen. | DONE |
| T02 | Skapa kompatibilitetsmotor. | BR-01–12 | T01 | Enhetstester | Regler använder produktfält. | DONE |
| T03 | Skapa 80-talsgränssnitt och bygge. | FR-01–06, NFR-01, NFR-05 | T01–02 | Manuella acceptansfall | Val, borttagning och status fungerar. | IN_PROGRESS |
| T04 | Hantera API-fel och ny hämtning. | NFR-04, FR-08 | T01, T03 | Manuella feltest | Inget reservdata används. | IN_PROGRESS |
| T05 | Verifiera och dokumentera start. | DoD | T01–T04 | Enhet och manuell kontroll | README är korrekt. | TODO |
