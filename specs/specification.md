# Kretsverket – Product Specification
Version: 1.2 | Status: godkänt tillägg för varukorg, kundkonto och julbokning

## Affärsbeskrivning
Vi på Kretsverket bygger datorer åt våra kunder. Kunden väljer komponenter ur katalogen och ser hur de fungerar tillsammans. Ett komplett bygge utan bekräftade konflikter kan sparas och redigeras i varukorgen. Inloggade kunder kan registrera en svensk leveransadress och boka ett ledigt intervall på julafton.

## Användare
En kund som vill sätta samman en dator utan fullständig teknisk kunskap om kompatibilitet.

## Funktionella krav
- **FR-01 – Produktkatalog:** kunden ska kunna hitta och välja samtliga produkter i kategorierna processor, grafikkort, moderkort, RAM, lagring, nätaggregat och chassi.
- **FR-02 – Produktinformation:** visa namn, tillverkare och relevanta tekniska specifikationer.
- **FR-03 – Datorbygge:** välj, byt och ta bort komponenter; visa aktuella val och saknade kategorier.
- **FR-04 – Kompatibilitet:** kontrollera automatiskt enligt business-rules.md vid varje ändring.
- **FR-05 – Återkoppling:** skilj på ofullständigt, inkompatibelt, ej verifierbart och komplett kompatibelt bygge enligt reglerna. Förklara konflikter begripligt.
- **FR-06 – Lägg i varukorg:** aktivera knappen enligt BR-10. Spara hela bygget i kundens eller gästens varukorg. Visa eventuella ej verifierade kontroller även när kunden går vidare.
- **FR-07 – Katalog-API:** skapa ett API under utvecklingsprocessen och initiera dess datakälla med den bifogade katalogen. Webbplatsen ska hämta katalogen via API:t vid körning.
- **FR-08 – Dynamisk katalog:** när produkter läggs till eller uppdateras i API:ts datakälla ska de visas och kunna väljas efter ny kataloghämtning utan ändring av frontendkod eller ny frontenddeployment. Kompatibilitetskontroller ska fungera även för nya produkt-ID:n. Ingen hårdkodad produktmängd.
- **FR-09 – Spärra inkompatibla alternativ:** visa produkter som skulle skapa en bekräftad konflikt med aktuella val som grå, ej valbara och märkta Inkompatibel. Utvärdera varje alternativ som ett byte i sin kategori. Uppdatera efter val, byte, borttagning och lyckad kataloghämtning. Ej verifierbara alternativ förblir valbara. Befintliga val som blir inkompatibla vid kataloguppdatering finns kvar så att kunden kan åtgärda konflikten.
- **FR-10 – Flera lagringsenheter:** kunden kan lägga till, byta och ta bort flera SATA- och NVMe-enheter och se alla val i bygget. Samma katalogprodukt kan väljas flera gånger. Tillämpa BR-07 på hela lagringsvalet.
- **FR-11 – Flera identiska minneskit:** kunden kan ändra antal exemplar av valt minneskit och se platsbehov och total minneskapacitet. Tillämpa BR-03, BR-13 och BR-14.
- **FR-12 – Redigerbar varukorg:** kunden kan se byggen och valda delar, öppna ett bygge i datorbyggaren, spara ändringar på samma rad och ta bort byggen. Gästvarukorgen följer med vid inloggning.
- **FR-13 – Kundkonto och adress:** kunden kan registrera sig med e-post och lösenord, logga in och logga ut. Inloggade kunder kan spara, ändra och återanvända en svensk adress. Kunddata är privata.
- **FR-14 – Julbokning:** en inloggad kund väljer ett konfigurerat ledigt intervall den 24 december, granskar varukorg, adress och leveranstid och bekräftar. Servern bokar platsen och lämnar ett unikt bokningsnummer. Kapacitet kontrolleras på nytt vid bekräftelse.

## Icke-funktionella krav
- **NFR-01:** samtliga kärnfunktioner fungerar på dator och mobil.
- **NFR-02:** kunden förstår val, ändringar och konflikter.
- **NFR-03:** välj ett av 70s, 80s eller 90s; följ dess referensbilder.
- **NFR-04:** hantera saknade, felaktiga eller otillgängliga API-data utan krasch eller falskt godkännande. Visa begripligt fel och möjlighet till ny hämtning.
- **NFR-05:** tangentbordsanvändning; status kommuniceras inte enbart genom färg.

## Utanför omfattningen
Betalning, kundpriser, bonusprogram, orderhistorik, lager, montering, transportplanering, leveransspårning, katalogadministrationsgränssnitt och fysisk prestanda- eller temperatursimulering. Katalogen och leveranstiderna kan uppdateras via konfiguration.
