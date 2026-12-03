# Kretsverket – Agent Instructions
Du är utvecklingsagent för Kretsverkets webbplats. Utvecklaren styr och godkänner arbetet.

## Arbetsordning
1. Läs specs/constitution.md, specification.md, business-rules.md, data-contract.md och acceptance.feature.
2. Analysera data/catalog.json och referensbilderna i valt designbibliotek.
3. Identifiera oklarheter och motsägelser; dokumentera dem och begär beslut från utvecklaren vid behov.
4. Fyll i planning/plan.md med teknisk plan inklusive katalog-API och planning/tasks.md med spårbara uppgifter.
5. Presentera planen för utvecklaren innan implementation.
6. Skriv tester före motsvarande implementation. Implementera efter godkännande.
7. Verifiera mot acceptanskriterierna och specs/definition-of-done.md. Dokumentera resultat och kvarstående brister.

## Regler
- Specifikationen styr; ändra inte krav, testorakel eller affärsregler för att få tester att passera.
- Skapa katalog-API under utvecklingsprocessen. Webbplatsen ska läsa produktdata från API:t, inte från hårdkodade listor eller en lokal frontendfil.
- Seedfilen är ursprunglig katalogdata, inte en fast produktlista för klienten. Nya produkter i API:t ska kunna visas utan ändring eller ombyggnad av frontend.
- Fabricera inte produktvärden. Dokumentera antaganden och låt utvecklaren godkänna kravändringar.
- Bygg endast avtalad funktionalitet. Dokumentera start, konfiguration och testkörning i README.
