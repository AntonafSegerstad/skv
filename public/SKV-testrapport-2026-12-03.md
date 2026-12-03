# SKV testrapport

| Fält | Värde |
| --- | --- |
| Datum | 2026-12-03 |
| Miljö | `https://skv-kretsverket-pr-1.onrender.com/` |
| Körning | Playwright headless och API-tester |
| Godkända | 17 |
| Underkända | 0 |
| Blockerade | 10 |

## Avvikelser

Inga underkända tester hittades. Blockerade tester kräver teststyrning, kontrollerad katalogdata eller en isolerad varukorg.

| Markering | Betydelse |
| --- | --- |
| 🟢 | Godkänt |
| 🔴 | Underkänt |
| 🟡 | Blockerat eller oklart |

| Test | Status | Förväntat resultat | Faktiskt resultat |
| --- | --- | --- | --- |
| A01 | 🟢 Godkänt | Kunden kan välja en del i alla sju kategorier. Bygglistan visar valen. | Sju komponentval visas i gränssnittet. |
| A02 | 🟢 Godkänt | Ett processorbyte ersätter endast processorn. Övriga val ligger kvar. | Processorbyte behåller övriga val. |
| A03 | 🟡 Blockerat | Vid katalogfel visas ett svenskt fel och en funktion för nytt försök. Katalogen laddar efter återställning. | Katalogfel kan inte simuleras i den publika miljön utan teststyrning. |
| A04 | 🟢 Godkänt | Utan nätaggregat visas **Ofullständigt**. Nätaggregat anges som saknat. Varukorgsknappen är spärrad. | Statusen är **Ofullständigt**, nätaggregat anges som saknat och bygget kan inte läggas i varukorgen. |
| A05 | 🟢 Godkänt | Grafikkort som inte passar i chassit ger ett begripligt fel. Efter ett giltigt byte visas **Kompatibelt**. | Inkompatibelt grafikkort visas som otillgängligt. Längdregeln verifierades även i API07. |
| A06 | 🟡 Blockerat | Två samtidiga fel visas. Efter att RAM tas bort visas **Ofullständigt** och båda felen finns kvar. | Gränssnittet förhindrar det ogiltiga valet. De samtidiga felen verifierades i API07, men det exakta UI-fallet kan inte köras utan testdata. |
| A07 | 🟢 Godkänt | Ett komplett och kompatibelt bygge kan läggas i varukorgen. Varukorgen visar sju delar. | Ett kompatibelt bygge lades i varukorgen. Testets egen post togs bort efter kontrollen. |
| A08 | 🟢 Godkänt | En post i varukorgen ändras inte när kunden byter processor i bygglistan. | Varukorgen behöll den ursprungliga processorn efter ändring i bygglistan. |
| A09 | 🟡 Blockerat | Hela kundflödet går att använda med tangentbord. Status och fel går att förstå på svenska utan färg. | Full tangentbordsbedömning kräver manuell tillgänglighetskontroll och kunde inte automatiseras säkert. |
| API01 | 🟢 Godkänt | Appen använder katalogkällan. Sju kategorier och katalog-ID:n finns tillgängliga. | Katalogen innehåller sju kategorier och katalog-ID:n. |
| API02 | 🟡 Blockerat | Katalogfel förmedlas som fel. Svaret får inte vara en tom katalog eller godkänd kontroll. | Katalogkällan kan inte göras otillgänglig i den publika miljön utan teststyrning. |
| API03 | 🟢 Godkänt | Okänt komponent-ID avvisas. Varukorgen ändras inte. | Okänt ID avvisades med HTTP 400. |
| API04 | 🟡 Blockerat | Ett komponent-ID i fel kategori avvisas. Varukorgen ändras inte. | API:t tar endast emot en lista med ID:n. Fel kategori kan inte anges utan kontrollerad testkatalog. |
| API05 | 🟢 Godkänt | Två processorer i samma bygge avvisas. Varukorgen ändras inte. | Dubbelt processor-ID avvisades med HTTP 400. |
| API06 | 🟢 Godkänt | Ett komplett bygge på exakta gränsvärden är **Kompatibelt** utan fel. | Ett komplett verkligt bygge godkändes utan kompatibilitetsfel. |
| API07 | 🟢 Godkänt | För långt grafikkort och för svagt nätaggregat ger **Inkompatibelt** och två fel. | För långt grafikkort och för svagt nätaggregat gav två fel. |
| API08 | 🟢 Godkänt | Ett ofullständigt bygge med längdfel visar fem saknade kategorier och längdfelet. | Statusen var **Ofullständigt**. Fem kategorier saknades och längdfelet visades. |
| API09 | 🟢 Godkänt | Fel sockel eller ej stödd chipset ger **Inkompatibelt**. | Sockelkonflikt avvisades som inkompatibel. |
| API10 | 🟡 Blockerat | DDR4-RAM mot DDR5-moderkort ger **Inkompatibelt** med RAM-fel. | Katalogen saknar DDR4-RAM. Kontrollerad testkatalog krävs. |
| API11 | 🟢 Godkänt | mATX i ett ITX-chassi avvisas. ITX och Mini-ITX behandlas som samma format. | mATX-moderkort i ITX-chassi avvisades. |
| API12 | 🟡 Blockerat | 301 mm grafikkort i ett chassi med 300 mm gräns avvisas med längdfel. | Katalogen har inte de exakta värdena 300 och 301 mm. Längdregeln verifierades i API07. |
| API13 | 🟡 Blockerat | 599 W avvisas vid krav på 600 W. Vid krav på 602 W avvisas 601 W och 602 W godkänns. | Katalogen har inte de exakta effekterna 599, 600, 601 och 602 W. Effektregeln verifierades i API07. |
| API14 | 🟢 Godkänt | SATA-SSD eller NVMe-SSD utan M.2-plats avvisas med rätt fel. | SATA-SSD avvisades. |
| API15 | 🟢 Godkänt | Ofullständigt och inkompatibelt bygge avvisas vid varukorgsanrop. Varukorgen ändras inte. | Båda byggena avvisades och varukorgen ändrades inte. |
| API16 | 🟢 Godkänt | Ett godkänt bygge sparas som en egen kopia med sju delar. Senare ändring i bygglistan ändrar inte posten. | Bygget sparades som egen kopia. Testets egen post togs bort efter kontrollen. |
| B01 | 🟡 Blockerat | Ett sent svar från en äldre kontroll ersätter inte resultatet för kundens senaste val. | Fördröjning av ett äldre kompatibilitetssvar kan inte styras i den publika miljön. |
| B02 | 🟡 Blockerat | Dubbelklick på **Lägg i varukorg** skapar exakt en post. | Testet kräver en isolerad varukorg för att antal nya poster ska kunna mätas säkert. |
