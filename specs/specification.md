# Kretsverket – Product Specification
Version: 1.1 | Status: föreslagen baseline

## Affärsbeskrivning
Vi på Kretsverket bygger datorer åt våra kunder. Kunden ska själv kunna välja komponenter ur vår katalog och förstå vilka som fungerar tillsammans. När kunden ändrar ett val kontrolleras kompatibiliteten automatiskt. Kunden ska se vilka delar som saknas och kunna åtgärda konflikter. När bygget är komplett och kompatibelt kan kunden trycka på Köp eller Lägg i varukorg. Där slutar etappen.

## Användare
En kund som vill sätta samman en dator utan fullständig teknisk kunskap om kompatibilitet.

## Funktionella krav
- **FR-01 – Produktkatalog:** kunden ska kunna hitta och välja samtliga produkter i kategorierna processor, grafikkort, moderkort, RAM, lagring, nätaggregat och chassi.
- **FR-02 – Produktinformation:** visa namn, tillverkare och relevanta tekniska specifikationer.
- **FR-03 – Datorbygge:** välj, byt och ta bort komponenter; visa aktuella val och saknade kategorier.
- **FR-04 – Kompatibilitet:** kontrollera automatiskt enligt business-rules.md vid varje ändring.
- **FR-05 – Återkoppling:** skilj på ofullständigt, inkompatibelt, ej verifierbart och komplett kompatibelt bygge enligt reglerna. Förklara konflikter begripligt.
- **FR-06 – Slutförande:** aktivera Köp eller Lägg i varukorg endast för komplett och kompatibelt bygge; bekräfta knapptryckning utan faktisk order eller varukorg.
- **FR-07 – Katalog-API:** skapa ett API under utvecklingsprocessen och initiera dess datakälla med den bifogade katalogen. Webbplatsen ska hämta katalogen via API:t vid körning.
- **FR-08 – Dynamisk katalog:** när produkter läggs till eller uppdateras i API:ts datakälla ska de visas och kunna väljas efter ny kataloghämtning utan ändring av frontendkod eller ny frontenddeployment. Kompatibilitetskontroller ska fungera även för nya produkt-ID:n. Ingen hårdkodad produktmängd.

## Icke-funktionella krav
- **NFR-01:** samtliga kärnfunktioner fungerar på dator och mobil.
- **NFR-02:** kunden förstår val, ändringar och konflikter.
- **NFR-03:** välj ett av 70s, 80s eller 90s; följ dess referensbilder.
- **NFR-04:** hantera saknade, felaktiga eller otillgängliga API-data utan krasch eller falskt godkännande. Visa begripligt fel och möjlighet till ny hämtning.
- **NFR-05:** tangentbordsanvändning; status kommuniceras inte enbart genom färg.

## Utanför omfattningen
Varukorg, checkout, betalning, order, kundkonton, lager, frakt, katalogadministrationsgränssnitt och fysisk prestanda- eller temperatursimulering. Uppdateringsmöjlighet i API:ts datakälla ingår, men inget administrativt UI krävs.
