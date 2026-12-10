# Kretsverket

Välj datorkomponenter ur katalogen och kontrollera bygget automatiskt. Ett komplett bygge utan bekräftade konflikter kan läggas i varukorgen. Om någon kontroll är ej verifierad visas en varning.

Under **Lagring** går det att lägga till flera SATA- och NVMe-enheter. Under **Minne** går det att ändra antalet exemplar av samma minneskit. Byggkontrollen räknar moderkortets portar, minnesplatser och totala minneskapacitet.

En instrumental Jingle Bells-hälsning på knappt tre sekunder startar vid första besöket i fliken om webbläsaren tillåter det. Med knappen i sidhuvudet går det att pausa eller spela det längre klippet själv.

## Starta lokalt

Kör `npm start` med Node.js 24 eller senare. Öppna <http://localhost:3000>. Webb och API körs i samma process och appen använder Node.js standardbibliotek vid körning.

## Varukorg och leveransbokning

Huvudmenyn har vyerna **Bygg dator**, **Varukorg**, **Konto** och **Leverans**. Välj först plattform, grafik och lagring samt ström och chassi. Öppna varukorgen för att redigera eller ta bort byggen.

Skapa ett konto med e-post och ett lösenord på minst tolv tecken. Gästens varukorg följer med till kontot. Fyll i din svenska leveransadress, välj ett intervall, granska och bekräfta för att få ett bokningsnummer. Sparade adresser och varukorgar finns kvar vid nästa inloggning.

Den initiala leveranskonfigurationen gäller den 24 december 2026 kl. 09–11, 11–13 och 14–16 i svensk tid, med två bokningar per intervall. Appen sparar bokningar i sin databas. Leveransorganisationen hämtar bokningsunderlaget ur den skyddade lagringen.

## Katalog-API och publicering

`GET /api/catalog` ger den aktuella katalogen och `GET /config.json` anger vilken katalogadress klienten ska använda. Vid start med godkänd standardkatalog visas 126 komponenter. Vid fel kan kunden prova **Hämta katalogen igen**, med befintliga val kvar under besöket.

| Miljövariabel | Standard | Användning |
|---|---|---|
| `PORT` | `3000` | HTTP-port. Render kan tillhandahålla värdet. |
| `HOST` | `127.0.0.1` lokalt | Nätverksgränssnitt. Drift använder `0.0.0.0` bakom HTTPS-inträdet som standard. |
| `DATABASE_PATH` | `var/kretsverket-booking.sqlite` lokalt | SQLite-fil för konton, varukorgar, adresser och bokningar. Krävs i drift och ska ligga på varaktig, skyddad lagring. |
| `PUBLIC_ORIGIN` | Lokal adress | Webbplatsens exakta origin. En HTTPS-adress krävs i drift och aktiverar säkra cookies och HSTS. |
| `DELIVERY_CONFIG_PATH` | `data/delivery.json` lokalt | JSON-fil med datum, tidsintervall och kapacitet. Ange en godkänd konfiguration uttryckligen i drift. |
| `CATALOG_PATH` | `data/catalog.json` | Sökväg till en komplett, uppdateringsbar katalogfil. Sätt värdet till en monterad fil i drift. |
| `CATALOG_API_URL` | `/api/catalog` | Klientens katalogadress. Använd absolut URL för separat API-origin. |
| `CATALOG_ALLOWED_ORIGIN` | Tom | Tillåt webbplatsens exakta origin i API-svaret vid separat webb och API. |

Publicera webb och API som en Node-tjänst med startkommandot `npm start`. Använd separat varaktig lagring för katalogen om ändringar ska överleva omstarter och publiceringar. För att uppdatera en produkt, behåll dess ID och ersätt den konfigurerade filen atomärt med en validerad JSON-fil. För en ny produkt, använd ett nytt unikt ID i rätt kategori. Nästa hämtning använder den nya filen utan ombyggnad av frontend. En egen katalogfil behöver innehålla sina egna verifierade lagringsuppgifter.

Standardkatalogen kompletteras vid läsning med [lagringsanslutningar för ASRock B860 Pro RS](https://www.asrock.com/MB/Intel/B860%20Pro%20RS/index.asp#Specification). Övriga 15 startmoderkort ger ej verifierbar lagringskontroll tills deras uppgifter kompletterats. Se [datakontraktet](specs/data-contract.md).

För bokningsflödet ska klienten och servern använda samma katalog på `/api/catalog`. Det publika katalogsvaret innehåller kundens produkt- och kompatibilitetsuppgifter. Kör bokningsdatabasen på en instans, använd en separat databasfil vid första produktionsstart och säkerhetskopiera den skyddat. Använd `data/delivery.json` som formatmall för godkända driftintervall. Varje post använder `start` och `end` i formatet HH:MM, samt `capacity` som antal bokningar. Intervallen får inte överlappa. Kontrollera HTTPS vid det publika inträdet före lansering.

## Kör tester

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Webbläsartesterna startar isolerade katalogservrar och kör i Chromium med vyer för dator och mobil. Se [verifieringsresultat](planning/verification.md) och [acceptansscenarier](specs/acceptance.feature).

