# Verifiering av steg 1

## Resultat

| Krav | Underlag | Resultat |
|---|---|---|
| FR-01–03, FR-06–07 | Playwrights byggflöde på dator och mobil samt katalog-API-testet | Alla sju kategorier och 126 produkter kan väljas. Val kan bytas och tas bort. Ett komplett godkänt bygge kan sparas i varukorgen. |
| FR-04–05, BR-01–12 | Enhetstester och Playwrights byggflöde och lagringstest | Kontrollerna körs om vid ändring. Effekt och längd har testade strikta gränsvärden. Saknade uppgifter flaggas som ej verifierade. |
| FR-08, NFR-04 | API-test och Playwrights flöde mot en uppdateringsbar katalogfil | Tillägg och ändrade specifikationer används utan frontendändring. Val finns kvar vid hämtfel. Borttaget ID, tom katalog och fel ger skilda resultat. |
| NFR-01–03, NFR-05 | Playwright i Chromium, axe och visuell genomgång av skärmbilder | Byggflödet passerar på dator och i mobilvyn vid 320 CSS-pixlar. Tangentbordsfokus och textstatus har kontrollerats. Axe rapporterar inga överträdelser i undersökta lägen. |

`npm test` gav 16 godkända API- och regeltester. `npm run test:browser -- --workers=2` gav åtta godkända webbläsartester. Testerna motsvarar scenarierna i [acceptansspecifikationen](../specs/acceptance.feature) tillsammans med kontroller för gränsvärden, okända ID:n och tom katalog.

## Kvarstående granskning

- Startdata är bevarad. Standard-API:t kompletterar [ASRock B860 Pro RS](https://www.asrock.com/MB/Intel/B860%20Pro%20RS/index.asp#Specification) med källbelagd lagringsinformation. För övriga 15 startmoderkort behöver uppgifterna kompletteras för att lagringen ska kunna verifieras.
- Manuella kontroller med skärmläsare, 200 % förstoring och anpassat textavstånd återstår för en fullständig bedömning mot [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/).
- Utvecklarens leveransgranskning och publicering på Render återstår.

## Spärr av inkompatibla val

FR-09 verifierades på dator och mobil. Inkompatibla alternativ spärras oavsett valordning och blir valbara när konflikten försvinner. Okänt lagringsstöd lämnas valbart. Bygglistan behåller befintliga val vid kataloguppdatering och visar nya konflikter där. Efter ändringen passerade 16 API- och regeltester samt tio webbläsartester.

## Varukorg vid ej verifierad kompatibilitet

Playwright verifierade att ett komplett bygge med MSI B850 Edge WiFi och Samsung 870 EVO 2TB kan sparas trots okänt SATA-stöd. Varningen visas före klicket och bekräftelsen återger statusen. Bekräftade konflikter, ofullständiga byggen och katalognedtid spärrar slutförandet.

## Flera lagringsenheter och minneskit

Enhetstester verifierade unik porttilldelning även när enheter kan passa i olika antal portar, samma lagringsprodukt flera gånger, okända anslutningar och separata gränser för minnesplatser och kapacitet. I Chromium på dator och mobil verifierades två identiska kit med totalt fyra moduler och 64 GB, fyra samtidiga SATA-val med en spärrad femte SATA-enhet samt ett valbart NVMe-alternativ. En borttagen extra disk i API:t spärrade slutförandet tills valet togs bort. Standardkatalogens portdata för [ASRock B860 Pro RS](https://www.asrock.com/MB/Intel/B860%20Pro%20RS/index.asp#Specification) har fyra separata SATA-poster.

Efter ändringen passerade 20 API- och regeltester samt 18 webbläsartester. För moderkort där portdata saknas visas en varning om ej verifierad kompatibilitet.

## Juldesign

Efter designändringen passerade samtliga 24 tester. Bildladdning och byggflöde verifierades i Chromium på dator och mobil. Skärmbilderna granskades visuellt.

Illustrationen i `public/julverkstad.jpg` skapades med det inbyggda bildverktyget ImageGen och exporterades som JPEG för webbplatsen.

> Create an original landscape illustration for the Swedish PC-building website Kretsverket, aspect ratio about 3:2, an inviting cinematic animated Christmas family-film mood. Santa Claus, an original round friendly elderly craftsman in burgundy red velvet with cream fur and small brass spectacles, is carefully assembling a custom desktop PC on a honey-colored wooden workbench, holding a small circuit board in a gloved hand. The open cream retro computer tower and a small 1980s CRT with green glow are clearly visible near him. Snowy pines outside an arched window, a short pine garland, warm amber workshop lights. Tactile hand-painted 3D storybook animation look, soft depth, restrained composition, gorgeous contrast of warm gold indoor light and cool snowy blue window. Center the important subjects together so the scene survives a 2:1 crop. Palette burgundy, pine green, cream, warm brass. Full-bleed illustration, no border, no typography, no watermark, no logos, original character design.

## Ljudhälsning

En kort syntetiserad version av Jingle Bells spelas högst en gång automatiskt per flik. Webbläsartesterna täcker både tillåten och blockerad autostart, manuell uppspelning och paus. HTTP-testet verifierar delhämtning av ljudfilen.

## Riktad WCAG-granskning

Granskningen omfattade Chromium med 1280 och 320 CSS-pixlars bredd. Axe gav noll överträdelser i sex lägen, från tom bygglista och öppen väljare till ej verifierbart bygge, komplett bygge, bekräftelse och API-fel. Axe lämnade vissa kontrastkontroller för manuell bedömning. Uppmätt kontrast mot sidtoppens ljusaste färgstopp var minst 6,5:1 för de berörda texterna. Byggstatusens text hade 11,8:1 mot den mörkgröna bakgrunden. Vanliga kontroller hade synligt tangentbordsfokus. Sidan fick ingen horisontell överrullning vid 320 CSS-pixlar, även med en öppen väljare och anpassat textavstånd enligt 1.4.12.

| Prioritet | Iakttagelse | Rekommenderad åtgärd |
|---|---|---|
| Hög | Rullistan markerar spärrade alternativ med text, men den konkreta orsaken finns endast i alternativets `title`. I Chromium hoppar pilnavigering över de spärrade alternativen. Orsaken finns i tillgänglighetsträdet, men tangentbords- och pekanvändare får ingen pålitlig synlig väg till den. Se [2.1.1 Tangentbord](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) och [HTML-standarden för title](https://html.spec.whatwg.org/multipage/dom.html#the-title-attribute). | Ge förklaringen en synlig plats nära väljaren, tillgänglig med tangentbord och pekskärm. |
| Medel | Huvudrubrikens `5.5vw` motverkar förstoring. Vid 1280 CSS-pixlar är rubriken 70,4 px. I en simulering av 200 procents sidzoom blir den 78,4 visuella pixlar, cirka 111 procent av ursprunget. Fördubblad bastextstorlek gav samma 78,4 px. Det här är en risk enligt [1.4.4 Textförstoring](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html). | Utgå från `rem` för textstorlekar och testa sedan faktisk webbläsarzoom och textförstoring. |
| Låg | Julmelodin startar automatiskt i webbläsare som tillåter det. Pausknappen är en av sidans första fokuspunkter, men ljudet kan ändå överrösta skärmläsaren innan användaren når knappen. Se [1.4.2 Ljudkontroll](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html). | Överväg uppspelning på begäran eller en automatisk hälsning på högst tre sekunder. |

Granskningen omfattar webbläsarens tillgänglighetsträd och tangentbordsflöde i Chromium. Faktisk uppläsning i skärmläsare, webbläsarzoom och plattformarnas egna väljare behöver fortsatt manuell verifiering för en fullständig bedömning.

### Åtgärder och omtest

- Varje berörd komponentväljare har en utfällbar lista med spärrade alternativ och deras konkreta orsaker. Playwright verifierar att listan kan öppnas med tangentbordet på dator och mobil.
- Rubriker och introduktion använder `rem` utan en viewportstyrd textstorlek. Webbläsartesterna verifierar samma grundstorlek vid olika bredder, exakt fördubbling vid 200 procents bastextstorlek och reflow utan horisontell överrullning i testet.
- Den automatiska julhälsningen är 2,95 sekunder. Pausknappen finns kvar och den manuella spelknappen spelar det längre klippet. Webbläsartesterna kontrollerar längd, paus och autostart endast vid första besöket i fliken.

Efter åtgärderna passerade 17 API- och regeltester samt 16 webbläsartester.

## Riktad OWASP ASVS-granskning

Källkoden och normala HTTP-svar på den lokala utvecklingsservern granskades mot tillämpliga krav i [OWASP ASVS 5.0.0](https://asvs.owasp.org/). Tabellen beskriver fynden vid granskningstillfället. En publicerad miljö ingick inte.

| Prioritet | Fynd | Föreslagen åtgärd |
|---|---|---|
| Medel inför publicering | Svar från `/`, `/api/catalog` och `/config.json` saknar CSP, `frame-ancestors` och en uttrycklig `Referrer-Policy`. Det ger mindre skydd mot oönskad inramning och laddning av otillåtna resurser. V3.4.3, V3.4.5 och V3.4.6. [ASVS V3](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md#v34-browser-security-mechanism-headers) | Sätt CSP utifrån vilka egna skript, stilar, bilder, fonter och ljud som används. Tillåt endast konfigurerade API-origins i anslutningspolicyn. Förbjud inramning om den saknar avsett användningsfall och sätt en uttrycklig referenspolicy. |
| Medel inför publicering | Den lokala servern lyssnar på alla IPv4-gränssnitt på port 3000 och använder HTTP. Brandväggens räckvidd samt TLS, HSTS och trafikväg på en eventuell driftmiljö är okända. V12.2.1, V12.2.2 och V3.4.1. [ASVS V12](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x21-V12-Secure-Communication.md#v122-https-communication-with-external-facing-services) | Bind lokal utveckling till loopback som standard. Verifiera HTTPS, certifikat och HSTS på den publika adressen före publicering. |
| Åtgärdat | Det publika API:t returnerade hela katalogobjektet, inklusive inköpsuppgifter och intern källmetadata. V15.3.1. [ASVS V15](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x24-V15-Secure-Coding-and-Architecture.md#v153-defensive-coding) | API:t använder en uttrycklig lista över publika produktfält. Ett regressionstest kontrollerar att prisfält och intern metadata förblir privata. |
| Låg nu | Katalogen läses, tolkas, valideras och serialiseras vid varje anrop. Koden har inga särskilda gränser för katalogstorlek eller samtidiga kataloganrop. Katalogfel ger ett generiskt 503-svar utan en motsvarande diagnostisk logg i appen. V2.4.1, V15.2.2 och V16.3.4. [ASVS V2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x11-V2-Validation-and-Business-Logic.md#v24-anti-automation), [ASVS V16](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md#v163-security-events) | Återanvänd en validerad katalog tills filen ändras. Sätt rimliga resursgränser i drift och logga feltyp, tid och korrelations-ID utan att logga kataloginnehållet. |

Kontrollerade svar har korrekta innehållstyper, `nosniff` och `no-store`. CORS matchar en exakt konfigurerad origin, statiska filer exponeras via en tillåtelselista och produktvärden sätts som text i gränssnittet. `npm audit` rapporterade noll kända npm-sårbarheter vid kontrollen. Den kontrollen omfattar de låsta npm-paketen. Konto och bokning verifieras separat nedan. Granskningen fastställer ingen överensstämmelsenivå.

## Varukorg, kundkonto och julbokning

API-tester kontrollerar att gästvarukorgen följer med vid registrering, att andra kunder inte kan ändra den, att dubbla konton stoppas, att en sparad adress återkommer vid inloggning och att en databasfil bevarar uppgifterna över omstart. De kontrollerar också att två bekräftelser av den sista platsen ger högst en ny bokning och att en upprepning återger bokningsnumret. Webbläsartesterna täcker byggredigering, konto, adress, granskning och sparad leveransbokning på dator och mobil.

Den lokala servern lyssnar på loopback och svarar med CSP och en uttrycklig referenspolicy. Driftläge kräver konfigurerad HTTPS-origin, en beständig databasfil och en uttryckligt vald leveranskonfiguration. Säkra cookie-attribut kontrolleras i API-test. Faktisk HTTPS i den publicerade miljön och manuell skärmläsargranskning behöver verifieras i drift.

## Navigering och uppdelning av kundflödet

Huvudmenyn öppnar fyra separata vyer. Datorbyggaren grupperar plattform, grafik och lagring samt ström och chassi. Webbläsartesterna verifierar komponentgrupperna, fokus vid vybyte, direktlänkar och att valda komponenter finns kvar vid navigering tillbaka. Hela flödet från byggare via varukorg och konto till leveransbokning passerade på dator och mobil. Efter ändringen passerade 23 API- och regeltester samt 22 webbläsartester.
