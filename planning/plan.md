# Implementation Plan

Teknisk plan för Kretsverkets datorbyggare och leveransbokning. Se [beslut](../specs/open-decisions.md) och [uppgifter](tasks.md).

## 1. Teknisk lösning

Föreslagen stack är Node.js 24 med inbyggd HTTP-server och testkörare, samt HTML, CSS och JavaScript-moduler i webbläsaren. Projektet har ingen befintlig applikationskod eller ramverkskonfiguration. Webbplatstester körs i Playwright med låsta utvecklingsberoenden.

## 2. Arkitektur

Servern levererar webbplatsen och ett katalog-API från samma origin som standard. Kataloginläsning och validering ligger separat från HTTP-lagret. Klienten hämtar och validerar katalogen, håller valen som produkt-ID:n och kör en ren kompatibilitetsfunktion. Gränssnittet återger val, saknade kategorier och kontrollresultat.

## 3. Katalog-API, datakälla och dynamiska uppdateringar

- `GET /api/catalog` returnerar sju kategoriarrayer och katalogens metadata vid lyckad läsning. En giltig katalog med tomma kategoriarrayer ger ett tomt katalogläge. Fel vid läsning eller validering ger ett begripligt fel och ny hämtning kan begäras.
- Servern läser katalogfilen vid varje hämtning. `CATALOG_PATH` pekar på en uppdateringsbar kopia i publicerad miljö och har `data/catalog.json` som lokalt standardvärde. Ersätt katalogfilen atomärt vid uppdatering. API-svaret och klientens hämtning använder `no-store`.
- `Katalog.txt` och seedfilen är semantiskt identiska. Seedfilen har 126 delar i sju kategorier och inga dubblett-ID:n. Bevara seedfilen och katalogens attribuering.
- Validera kategoriarrayer, produktidentiteter och typer på kända fält. Saknade kompatibilitetsuppgifter hanteras av respektive regel. Okända eller borttagna valda ID:n markeras efter lyckad ny hämtning. Vid misslyckad hämtning behålls valen i sessionen och slutförandet spärras tills katalogdata kan verifieras igen.
- Klienten får API-adressen via serverns runtime-konfiguration. Vid separat origin konfigureras CORS för webbplatsens origin.

## 4. Datamodell för datorbygget

Processorn, grafikkortet, moderkortet, nätaggregatet och chassit har ett valt produkt-ID vardera. Lagringsvalet är en lista där samma ID kan förekomma flera gånger. Minnesvalet har ett produkt-ID och ett helt antal exemplar. Vid ny hämtning slås alla ID:n upp i det aktuella API-svaret. Varje kategori behöver minst ett giltigt val.

## 5. Kompatibilitetsmotor

- Kör BR-01–07 efter varje val, byte, borttagning och lyckad kataloguppdatering. Varje kontroll anger regel-ID, berörda delar och en begriplig orsak vid konflikt eller saknade uppgifter.
- Normalisera chipsetprefix samt mATX- och ITX-alias. Använd uttryckligt chassistöd och strikt större gränsvärden för nätaggregat och GPU-utrymme.
- Fördela lagringsenheterna över separata moderkortsanslutningar enligt BR-07. Källbelagd information i den aktiva katalogen avgör portarnas stöd och tillgänglighet. Okänd anslutningsstatus ger ej verifierad kontroll.
- Räkna antal minnesmoduler och total minneskapacitet enligt BR-13–14. Använd produktens kapacitet per kit och dess moduluppgift. Jämför med moderkortets uppgifter.
- Visa saknade kategorier, konflikter och ej verifierade kontroller samtidigt när de förekommer. Tillåt att bygget sparas när de sju kategorierna är ifyllda, valda ID:n är giltiga, katalogen är tillgänglig och inga kontroller visar en bekräftad konflikt. Visa en varning om någon kontroll är ej verifierad.

## 6. Användargränssnitt

Svenskt gränssnitt med komponentväljare per kategori, tekniska uppgifter för valda produkter och en byggöversikt. Status och berörda komponenter visas i text. Kunden kan hämta katalogen igen, spara sitt bygge i varukorgen och öppna det för redigering.

## 7. Valt designspråk

[80s](../design/80s/referenser/) ligger till grund för den grönskimrande statustavlan, VT323 och de ljusa datorhöljena i illustrationen. På utvecklarens begäran har sidan fått ett julfilmstema med en originalillustration av tomtens datorverkstad, vinröd sidtopp, grangrönt och mässingsdetaljer. Verifiera textkontrast, läsbarhet och fokusmarkering.

## 8. Responsivitet

En kolumn på mobil och katalog med intilliggande byggöversikt vid tillräcklig bredd. Verifiera omflöde vid 320 CSS-pixlar, förstoring, tangentbordsflöde, synligt fokus, begripliga kontrollnamn och uppläsning av dynamisk status.

## 9. Teststrategi (API, enhet, acceptans)

- Skriv automatiserade tester före respektive implementation. Testa API-kontraktet med en temporär katalogkopia, inklusive ändrat och tillagt produkt-ID, tom katalog, dubblett-ID och oläsbar fil.
- Testa BR-01–12 med tabellfall samt exakt gränsvärde för effekt och längd, saknade fält, valordning, lösta konflikter och verifierat respektive okänt lagringsstöd. Använd separata testdata för de olika lagringsutfallen.
- Kör scenarierna i `specs/acceptance.feature` via webbläsartester. Verifiera godkänt bygge mot en aktiv katalog med godkänd lagringsdata, samt kataloguppdatering, borttaget valt ID, fel och återhämtning under samma session.
- Granska dator och mobil, tangentbord och skärmläsare manuellt. Lägg till automatisk tillgänglighetskontroll och dokumentera utfallet mot eventuellt godkänd nivå.

## 10. Risker och antaganden

Ofullständiga lagringsdata kan ge en varning vid slutförandet. Slutförandets omfattning skiljer sig mellan repo och bilagor. Prissättning, BIOS-kontroller och senare kundflöden kräver egna beslut. Se [öppna beslut](../specs/open-decisions.md).

## 11. Kravspårbarhet

Uppgiftslistan kopplar FR-, BR- och NFR-ID till tester och berörda KR-ID i kalkylbladet. Accepterade ändringar dokumenteras av utvecklaren innan de används som testorakel.

## 12. Lokal start och deployment

Planerad lokal start med `npm start` och testkörning med `npm test`. Dokumentera port, API-adress, katalogfil, uppdatering och webbläsartester i README när kommandona finns. Föreslagen publicering är en Node-tjänst på Render enligt affärsberättelsen, med separat uppdateringsbar kataloglagring. Publicering sker efter granskning och enligt beställarens process.

## 13. Varukorg, kundkonto och julbokning

Datorbyggaren har en varukorg och ett flöde för att boka leverans.

### Kundflöde

1. Kunden lägger sitt bygge i en varukorg som går att öppna från datorbyggaren. Varukorgen visar byggen och valda delar. Kunden kan ta bort ett bygge och öppna ett befintligt bygge för att ändra komponenter, antal minneskit och lagring. När kunden sparar ersätts den redigerade raden.
2. Kunden kan börja som gäst och sedan skapa ett konto eller logga in med e-post och lösenord för att boka. Vid inloggning följer gästvarukorgen med. En återkommande kund kan öppna sin sparade varukorg och logga ut från sitt konto.
3. Kunden fyller i mottagarnamn, gatuadress, postnummer och ort. Förslaget utgår från svenska adresser. Kunden kan välja att spara adressen på kontot och kan återanvända eller ändra den nästa gång.
4. Kunden väljer ett ledigt intervall den 24 december och granskar byggen, adress och leveranstid före bekräftelse. Lyckad bokning ger ett unikt bokningsnummer. Priser, betalning, montering och leveransspårning ligger utanför den föreslagna utökningen.

### Bokning och lagring

- Föreslagen leveransdag är 24 december 2026 i tidszonen `Europe/Stockholm`. Leveransintervall och maxantal bokningar per intervall anges i konfigurationen. Utan konfigurerade tider visas att inga tider är tillgängliga. Lediga tider hämtas från servern. Ett val reserverar tid först när bokningen bekräftas.
- Befintligt katalog-API och komponentgränssnitt återanvänds. Nya API-delar för konto och session, varukorg, adresser, leveranstider och bokningar körs från samma origin. Föreslagen datalagring är SQLite med `node:sqlite` i en konfigurerad databasfil på varaktig lagring för en driftinstans. Använd en separat temporär databas per test.
- Servern validerar produkt-ID:n och kör befintliga byggkontroller när kunden sparar eller bokar. Kompletta byggen med okända uppgifter får gå vidare med varning enligt BR-10. Bekräftade konflikter och ogiltiga val spärrar bokningen.
- Bekräftelsen sparar varukorgens innehåll, adressen och leveranstiden i samma transaktion som kapaciteten kontrolleras. Upprepade bekräftelser av samma försök återger samma bokningsresultat. Om den sista platsen hinner tas behålls kundens uppgifter och kunden får välja ett nytt intervall.

### Säkerhet och verifiering

- Använd saltade lösenordshashar, skyddade sessionscookies med utgångstid, återkallad session vid utloggning, skydd för skrivande anrop och begränsning av inloggningsförsök. Varje läsning och ändring av kunddata kontrolleras på servern mot sessionens kund-ID.
- Följ upp ASVS-fynden som berör skydd av kunddata. Verifiera särskilt säkerhetsheaders, felhantering, dataminimering och HTTPS i drift före användning med verkliga kunduppgifter.
- Skriv API- och webbläsartester först. Verifiera aktuell katalog vid bokning, sparad varukorg och adress efter ny inloggning, redigering utan dubbla varukorgsrader, valideringsfel, två försök på sista platsen, upprepade bekräftelser och avgränsning mellan kunder. Kontrollera formulär och återkoppling med tangentbord på dator och mobil.
