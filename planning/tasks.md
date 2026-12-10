# Implementation Tasks
Status: TODO, IN_PROGRESS, DONE, BLOCKED. DONE först efter godkända tester. Uppgifterna är i beroendeordning. Planen godkändes med beslut D-01–D-08 (specs/decisions.md).

| ID | Beskrivning | Krav | Beror på | Tester | DoD | Status |
|----|-------------|------|----------|--------|-----|--------|
| T-01 | Projektskelett: package.json, mappstruktur, npm-skript, .gitignore (catalog-store.json) | Const. 4, 8 | – | `npm test` körs | Skript fungerar | DONE |
| T-02 | Katalogschema + normalisering (chipset-prefix, formfaktor) | BR-02, BR-05, NFR-04, KR-038 | T-01 | unit/catalogSchema, unit/normalize | Tester gröna | DONE |
| T-03 | Regelmotor BR-01–BR-07 (egenskapsbaserad, ej_verifierad vid saknade fält) | FR-04, BR-01–07, BR-11, BR-12, KR-007–013 | T-02 | unit/rules (gränsvärden, 1170 W-exempel, nya ID:n) | Tester gröna | DONE |
| T-04 | Byggmodell: fullständighet, status, konfliktdelar, canCheckout, okända ID:n | FR-03, FR-05, BR-08–10, KR-003–006, KR-014–018, KR-051 | T-03 | unit/build (valordning, konflikt löses) | Tester gröna | DONE |
| T-05 | Katalog-API: datakälla seedas från Katalog.txt, mtime-omläsning, GET /api/catalog, 503 vid fel, no-store, CORS, /config.js | FR-07, FR-08, KR-001, KR-052 | T-02 | api/catalog (126 produkter, ny/ändrad produkt utan omstart, trasig fil) | Tester gröna, seed orörd | DONE |
| T-06 | POST /api/build/validate med delad regelmotor | KR-052, KR-051 | T-04, T-05 | api/validate | Tester gröna | DONE |
| T-07 | apiClient: hämtning, schemavalidering, felhantering, omförsök | NFR-04, KR-037, KR-038, KR-041 | T-02 | unit/apiClient (mockad fetch) | Tester gröna | DONE |
| T-08 | UI: katalog per kategori, produktinfo, bygglista, saknade delar, kontrollpanel, slutförande + bekräftelse | FR-01–06, NFR-02, NFR-05, KR-053–065 | T-04, T-07 | acceptance/*.spec (dator) | Scenarier gröna | DONE |
| T-09 | Design: modern webbutik (D-05), kontrast | NFR-03, KR-059 | T-08 | Visuell granskning + kontrastkontroll | Utvecklaren godkänner | DONE – väntar på utvecklarens granskning |
| T-10 | Responsiv layout + mobil acceptans | NFR-01, KR-058, KR-063 | T-08 | acceptance (390 px, 320 px) | Scenarier gröna | DONE |
| T-11 | Acceptans för dynamisk katalog: ny/uppdaterad produkt i datakälla → ny hämtning → kan väljas och valideras | FR-08, BR-12 | T-05, T-08 | acceptance/dynamic-catalog | Grönt utan frontendändring | DONE |
| T-12 | README: start, konfiguration, API, uppdatering av katalog, testkörning, spårbarhetsmatris, kända begränsningar | DoD | alla | – | Granskad | DONE |
| T-13 | Verifiering mot acceptance.feature och definition-of-done, dokumentera resultat och brister | DoD | alla | hela sviten | Utvecklaren godkänner | IN_PROGRESS – väntar på utvecklarens godkännande |

## Steg 2–3, gäst, WCAG och OWASP (efter beslut D-12–D-26)

| ID | Beskrivning | Krav | Tester | Status |
|----|-------------|------|--------|--------|
| T-14 | Flera RAM och diskar, färdiga byggen, valfritt grafikkort, sortering | D-12–D-14, D-25 | multi.test, optional-gpu.test, builder.spec | DONE |
| T-15 | Konto, kunddatabas, bonus, inköpshistorik | KR-019–026, 039–043, 046–048 | account.test, account.spec | DONE |
| T-16 | Kassa: adress, julaftonsfönster, släde, kapacitet, status, faktura | KR-027–036, 044, 045, D-20–D-24 | delivery.test, account.spec, krav.spec | DONE |
| T-17 | Gästbeställning och uppföljning | D-26, KR-036, KR-046 | delivery.test, account.spec | DONE |
| T-18 | WCAG 2.2 AA-granskning av alla vyer | KR-053–065 | wcag.spec, krav.spec KR-054 | DONE (manuell skärmläsartest återstår) |
| T-19 | OWASP Top 10-granskning och åtgärder, HTTPS | KR-049, KR-050, KR-052 | security.test, https.test, krav.spec | DONE |
| T-20 | Kravuppfyllnad och dokumentation | Alla | specs/kravuppfyllnad.md, README | DONE – väntar på utvecklarens godkännande |
