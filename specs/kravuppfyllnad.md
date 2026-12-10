# Kravuppfyllnad – Kretsverket_krav.xlsx (KR-001–KR-065)

Status 2026-12-10. **Uppfyllt** = implementerat och verifierat med automatiska tester. Beslut som preciserar eller ändrar krav finns i `specs/decisions.md` (D-xx).
Testfiler: `tests/unit/*.test.js`, `tests/api/*.test.js`, `tests/acceptance/*.spec.js`. Acceptanstesterna körs i Edge på både dator (1366 px) och mobil (Pixel 7).

## Steg 1 – datorbygge

| Krav | Status | Implementation | Bevis (test) |
|------|--------|----------------|--------------|
| KR-001 Hämta från katalog-API | Uppfyllt | `server/app.js` `GET /api/catalog`, `public/js/apiClient.js` | api.test "KR-001", apiClient.test "KR-001", builder.spec "KR-001/KR-002" |
| KR-002 Delar per kategori | Uppfyllt | Vänstermeny med 7 kategorier (D-16) | builder.spec "KR-001/KR-002" |
| KR-003 Lägga i bygglista | Uppfyllt | `shared/build.js` | build.test "KR-003", builder.spec "KR-003" |
| KR-004 Byta del | Uppfyllt | `trySelectPart` | build.test "KR-004", builder.spec "KR-004" |
| KR-005 Ta bort del | Uppfyllt | `removePart` | build.test "KR-005", builder.spec "KR-005" |
| KR-006 Saknade delar | Uppfyllt (grafikkort valfritt, D-14) | `evaluateBuild().missing` | build.test "KR-006", optional-gpu.test |
| KR-007 Sockel | Uppfyllt | `shared/rules.js` socket | rules.test "KR-007", builder.spec "KR-007" |
| KR-008 Chipset | Uppfyllt | chipset (AMD/Intel-prefix normaliseras) | rules.test "KR-008" |
| KR-009 Minnestyp | Uppfyllt (även flera kit, D-12) | ramType | rules.test "KR-009", multi.test |
| KR-010 Effekt | Uppfyllt (strikt större, 0 W utan grafikkort) | power | rules.test "KR-010", builder.spec "KR-010" |
| KR-011 Format | Uppfyllt | formFactor | rules.test "KR-011", builder.spec "KR-011" |
| KR-012 GPU-längd | Uppfyllt (strikt större) | gpuLength | rules.test "KR-012", builder.spec "KR-012" |
| KR-013 Lagringsanslutning | Uppfyllt enligt D-04/D-12 (NVMe ≤ m2_slots; SATA "Kan inte bedömas" utan `sata_ports`) | storage | rules.test "KR-013", multi.test, builder.spec "KR-013" |
| KR-014 Konfliktens delar och orsak | Uppfyllt | `checks[].parts/message`, markering i bygglistan | build.test "KR-014", builder.spec "KR-007/KR-014" |
| KR-015 Omkontroll vid ändring | Uppfyllt | ren omräkning vid varje ändring | build.test "KR-015", builder.spec "KR-012/KR-015" |
| KR-016 Lägg i varukorg | Uppfyllt | `shared/cart.js`, servern kontrollerar på nytt | pricing-cart.test "KR-016", builder.spec "KR-016", D-13-testerna |
| KR-017 Stoppa ofullständigt/konflikt | Uppfyllt (inkompatibla delar kan dessutom inte väljas, D-09) | `canAddToCart` | build.test "KR-017", builder.spec "KR-017" |
| KR-018 Stoppa obedömbart | Uppfyllt | status `unverifiable` anger saknad uppgift | build.test "KR-018", builder.spec "KR-013/KR-018" |

## Steg 2 – konto

| Krav | Status | Implementation | Bevis (test) |
|------|--------|----------------|--------------|
| KR-019 Skapa konto | Uppfyllt (D-17) | `POST /api/account/register` | account.test "KR-019", account.spec "KR-019" |
| KR-020 Logga in | Uppfyllt | `POST /api/account/login` | account.test "KR-020", account.spec "KR-020" |
| KR-021 Logga ut | Uppfyllt (sessionen raderas på servern) | `POST /api/account/logout` | account.test "KR-021", account.spec "KR-021" |
| KR-022 Lagra uppgifter och adress | Uppfyllt | SQLite `customers` | account.test "KR-022", account.spec "KR-022" |
| KR-023 Ändra uppgifter | Uppfyllt | `PUT /api/account/me` | account.test "KR-022/KR-023", account.spec "KR-022/KR-023" |
| KR-024 Tidigare inköp | Uppfyllt ("Du har inga tidigare köp." när historik saknas) | `GET /api/account/orders` | account.test "KR-024", account.spec "D-18/KR-024" |
| KR-025 Lagra bonusmedlemskap | Uppfyllt (D-19) | `bonus_member`, `bonus_since` | account.test "KR-025", account.spec "KR-025" |
| KR-026 Hantera bonus | Uppfyllt (gå med / lämna) | `POST /api/account/bonus` | account.test, account.spec "KR-025/KR-026" |

## Steg 3 – montering, leverans och beställning

| Krav | Status | Implementation | Bevis (test) |
|------|--------|----------------|--------------|
| KR-027 Montering | Uppfyllt (alltid, inslaget i julklappspapper, kopplat per bygge, D-22) | `builds[].assembly/giftWrap` | delivery.test "KR-027", account.spec "D-18" |
| KR-028 Leveransadress | Uppfyllt (förifylld från konto, kan ändras) | kassa steg 2 | delivery.test "KR-028", account.spec "D-18" |
| KR-029 Tomtens arbetstid | Uppfyllt (bara julafton, aldrig 15–16 Kalle Anka, D-20) | `data/delivery.json`, `validateDeliveryConfig` | delivery.test "KR-029" (enhet och API) |
| KR-030 En släde | Uppfyllt (fönster överlappar aldrig, en tur per fönster) | `validateDeliveryConfig` | delivery.test "KR-029/KR-030" |
| KR-031 Lastkapacitet | Uppfyllt (max 6 datorer per tur) | `slotAvailability`, kapacitetskontroll i transaktion | delivery.test "KR-031" |
| KR-032 Restid och rutt | Uppfyllt (20 + 10 min per stopp → 4 stopp per 2 h) | `windowCapacity` | delivery.test "KR-032" |
| KR-033 Välja tillgänglig tid | Uppfyllt (fullbokade tider är spärrade) | kassa steg 3 | delivery.test "KR-033", account.spec "D-18" |
| KR-034 Kontroll före bekräftelse | Uppfyllt (bygge, montering, adress, tid, betalning) | kassa steg 5 | account.spec "D-18/…/KR-034" |
| KR-035 Ordernummer | Uppfyllt (unikt; misslyckat försök visas inte som bekräftat) | `KV-ÅÅÅÅMMDD-XXXXXX` | account.test "KR-035", account.spec |
| KR-036 Följa beställning | Uppfyllt (även efter leverans; även gäst, D-26) | `orderStatus` (D-23) | delivery.test "KR-036", account.spec "D-26" |

## Felhantering, åtkomst och säkerhet

| Krav | Status | Bevis (test) |
|------|--------|--------------|
| KR-037 Katalog kan inte hämtas | Uppfyllt | apiClient.test "KR-037", builder.spec "KR-037/KR-041" |
| KR-038 Tom katalog ≠ fel | Uppfyllt | catalog.test "KR-038", builder.spec "KR-038" |
| KR-039 Kontroll av inmatning | Uppfyllt (fel per fält och sammanfattning) | account.test "KR-039", account.spec "KR-019/KR-039" |
| KR-040 Ej sparad ändring | Uppfyllt | krav.spec "KR-040", account.test "KR-052/KR-040" |
| KR-041 Behåll val vid fel | Uppfyllt (lösenord töms) | builder.spec "KR-037/KR-041", account.spec "KR-043", krav.spec "KR-040" |
| KR-042 Neka fel inloggning | Uppfyllt | account.test "KR-020/KR-042", account.spec |
| KR-043 Inga dubbla konton | Uppfyllt (skiftlägesokänsligt) | account.test "KR-043", account.spec "KR-043" |
| KR-044 Kapacitet vid bokning | Uppfyllt (kontrolleras i samma transaktion; förloraren väljer ny tid) | delivery.test "KR-032/KR-044", krav.spec "KR-044" |
| KR-045 Inga dubbla beställningar | Uppfyllt (requestId per köpförsök) | account.test "KR-045", delivery.test "KR-045", account.spec "KR-040/KR-041/KR-045" |
| KR-046 Annan kunds uppgifter | Uppfyllt | account.test "KR-046", delivery.test "D-26/KR-036/KR-046" |
| KR-047 Inloggning krävs | Uppfyllt (även direkta anrop) | account.test "KR-021/KR-047" |
| KR-048 Lösenordshash med salt | Uppfyllt (scrypt) | account.test (enhet och API) "KR-048" |
| KR-049 Inga känsliga uppgifter i fel/loggar | Uppfyllt (loggar använder pseudonymer) | api.test "KR-049", account.test "KR-048/KR-049", security.test "A09/KR-049" |
| KR-050 Krypterad anslutning | Uppfyllt i drift: `FORCE_HTTPS=1` omdirigerar, HSTS och Secure-cookies. Lokalt körs http. | https.test "KR-050" |
| KR-051 Okända komponent-ID | Uppfyllt | build.test "KR-051", api.test "KR-051", builder.spec "KR-051" |
| KR-052 Samma regler vid direktanrop | Uppfyllt (servern kontrollerar bygge, priser, åtkomst och kapacitet) | api.test "KR-052", account.test "KR-024/KR-035/KR-052" |

## Tillgänglighet – WCAG 2.2 AA (KR-053–KR-065)

Verifierat automatiskt i `tests/acceptance/wcag.spec.js` på alla vyer och tillstånd (byggverktyg, spärrade delar, konflikt, komplett bygge, varukorg, kassa som gäst och inloggad, med fel, orderbekräftelse, konto utloggad och inloggad, uppföljning), på dator och mobil.

| Krav | Status | Kontroll |
|------|--------|----------|
| KR-053 WCAG 2.2 AA | Uppfyllt för automatiskt kontrollerbara kriterier. **Manuell skärmläsartest återstår** (se nedan). | axe (wcag2a/aa, 21a/aa, 22aa): 0 fel i alla tillstånd |
| KR-054 Tangentbord | Uppfyllt | krav.spec "KR-054" (hela gästköpet med bara tangentbord), builder.spec "KR-054/KR-055", dialogen fångar inte fokus |
| KR-055 Synligt fokus | Uppfyllt (2.4.7, 2.4.11) | wcag.spec fokusmätning efter webbläsarens egen rullning |
| KR-056 Hjälpmedel | Uppfyllt (rubriker, landmärken, namn/roll/värde, `lang="sv"`) | axe, wcag.spec "3.1.1/2.4.2" |
| KR-057 Textalternativ | Uppfyllt (dekor `aria-hidden`; ingen ljud/video) | axe |
| KR-058 Förstoring och textavstånd | Uppfyllt (1.4.4, 1.4.10 vid 320 px, 1.4.12) | wcag.spec omflöde + textavstånd |
| KR-059 Kontrast, inte bara färg | Uppfyllt (status alltid ikon + text) | axe color-contrast, builder.spec |
| KR-060 Vägledning vid fel | Uppfyllt | account.spec, wcag.spec "med fel" |
| KR-061 Statusmeddelanden | Uppfyllt (`aria-live`, `role=status/alert`) | builder.spec "KR-054/KR-055", wcag.spec "4.1.3" |
| KR-062 Inloggning med hjälpmedel | Uppfyllt (autocomplete, inklistring tillåten) | account.spec "KR-062" |
| KR-063 Pekrörelser och målstorlek | Uppfyllt (ingen dragning; mål ≥ 24 px) | wcag.spec målstorlek |
| KR-064 Förutsägbar navigering | Uppfyllt (hoppa-länkar, konsekvent meny, sidtitel per vy) | wcag.spec "2.4.1/2.4.2" |
| KR-065 Tidsgränser och rörelse | Uppfyllt (inga tidsgränser för uppgifter, inga animationer/blinkningar; session 7 dagar) | granskning |

## OWASP Top 10 (2021)

| Kategori | Åtgärd | Bevis |
|----------|--------|-------|
| A01 Bruten åtkomstkontroll | Åtkomst enbart via session, aldrig kund-ID i anrop; IDOR-skydd; sökvägar utanför webbroten nekas; CORS utan credentials | account.test KR-046/047, security.test A01, api.test |
| A02 Kryptografiska fel | scrypt + salt; token lagras som SHA-256; HTTPS-omdirigering, HSTS, Secure/HttpOnly/SameSite-cookies | account.test KR-048, https.test |
| A03 Injektion | Endast parametriserade SQL-frågor; all HTML escapas; `javascript:`-länkar renderas inte; strikt CSP | security.test A03, krav.spec "OWASP A03" |
| A04 Osäker design | Priser, regler och kapacitet räknas på servern; idempotenta köp; storleksgräns 64 kB (413) | security.test A04, delivery.test |
| A05 Felkonfiguration | CSP utan unsafe-inline, `frame-ancestors 'none'`, X-Frame-Options, nosniff, COOP, Permissions-Policy; generiska felmeddelanden | security.test A05 |
| A06 Sårbara komponenter | Inga körberoenden; `npm audit`: 0 sårbarheter | `npm audit` |
| A07 Autentiseringsfel | Spärr per konto (10) och per IP (30 fel/15 min), registrering per IP (20/15 min); sessionsrotation vid inloggning; tidskonstant svar för okända konton; lösenord ≥ 10 tecken | security.test A07, account.test |
| A08 Integritetsfel | Inga externa skript/CDN; låst beroendefil; ingen osäker deserialisering | granskning |
| A09 Loggning | Säkerhetshändelser (spärrar, nekade ursprung) loggas med pseudonymer | security.test A09 |
| A10 SSRF | Servern gör inga utgående anrop | granskning |

## Kända begränsningar (ärligt redovisade)

- **Manuell tillgänglighetstest** med skärmläsare (NVDA/VoiceOver) och 200 % webbläsarzoom är inte utförd. KR-053 kräver "manuella tester och verktygsstöd". Verktygsdelen är klar.
- **SATA-lagring** kan inte godkännas förrän moderkorten har fältet `sata_ports` (D-04).
- **Faktura via e-post:** fakturan visas och kan skrivas ut, men inget utskick sker eftersom ingen e-posttjänst är vald (D-24).
- **Antaganden att bekräfta:** tomtens arbetstid 08–20 och sista beställningsdag 22 december (D-20, `data/delivery.json`).
- **Drift:** på Render ska `FORCE_HTTPS=1`, `COOKIE_SECURE=1` och `TRUST_PROXY=1` sättas, och `DB_FILE`/`CATALOG_FILE` peka på persistent disk.
