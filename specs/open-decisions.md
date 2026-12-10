# Öppna beställarbeslut
Föreslagen baseline, att godkänna före implementation:
- En komponent per kategori; separat grafikkort obligatoriskt även vid integrerad grafik.
- CPU-kylning utanför omfattningen eftersom katalogen saknar kylare.
- GPU-utrymme och PSU-effekt: strikt större än enligt katalogens ordalydelse.
- Lagring: katalogen saknar fullständig information om SATA och M.2-gränssnitt per plats. Beställaren behöver godkänna eventuell komplettering eller förenklad verifieringsregel. Utan detta kan vissa byggen inte godkännas.
- Inget fastställt försäljningspris; marginal och moms kräver separat beslut om kundpriser ska visas.
- API skapas under processen; GET /api/catalog är föreslaget gemensamt kontrakt. Hosting och datalagring väljs i planeringsfasen. Nya produkter ska kunna publiceras utan frontendändring.
- Referensbilder finns i alla tre designbibliotek. Planen föreslår 80s efter granskning av båda bilderna i det biblioteket.

## Avstämning mot bilagorna

| Beslut | Skillnad eller lucka | Förslag |
|---|---|---|
| Omfattning och varukorg | Affärsberättelsens steg 1 och KR-016, raden 22 på fliken Krav, beskriver att bygget läggs i en faktisk varukorg. FR-06 beskriver en bekräftelse. Konto, montering och leverans finns i affärsberättelsens steg 2–3 och kalkylbladet. | Följ repoets steg 1 med bekräftelse. Om en faktisk varukorg ska ingå behöver utvecklaren uppdatera omfattningen och förväntat acceptansresultat. |
| Lagring, B03 | Samtliga 16 moderkort i seedfilen har antal M.2-platser, men strukturerade uppgifter om gränssnitt per plats och SATA-anslutningar saknas. Vissa produktanteckningar anger NVMe-stöd eller delning av anslutningar. | Godkänn en källbelagd komplettering i den aktiva katalogen, med minst en verifierbar kombination för slutförande. Besluta om PCIe-generation och delade resurser i BR-07. Produktvärden i seedfilen bevaras. |
| Tillgänglighet, B11 | Repoet kräver mobilstöd, tangentbordsanvändning och status i text. Kalkylbladets KR-053 föreslår WCAG 2.2 AA för alla tre steg, medan B11 är öppet. | Bekräfta om WCAG 2.2 AA ska vara ett formellt acceptanskrav för steg 1. |
| API, hosting och data | Affärsberättelsen anger Render som publiceringsmiljö efter granskning. Baseline anger inget konkret sätt att uppdatera data i publicerad miljö. | Kör webb och API i samma tjänst med en uppdateringsbar katalogfil i separat lagring. |

`Katalog.txt` matchar `data/catalog.json` vid jämförelse av tolkad JSON. De 126 delarna har unika ID:n. Inköpsfältet hålls internt. Kalkylbladets beslutsflik markerar B01–B11 som öppna.

## Beslut för steg 1

Utvecklaren godkände planen och implementationen med en produkt per kategori, lokal bekräftelse och källbelagd komplettering av lagringsdata i det ursprungliga flödet. WCAG 2.2 AA används som granskningsmål. Verifieringsstatus och kvarstående manuella kontroller finns i [verifieringsrapporten](../planning/verification.md).

Utvecklarens senare ändring av FR-06 och BR-10 tillåter att ett komplett bygge går vidare med en varning om ej verifierad kompatibilitet så länge det saknar bekräftade konflikter. Detta avviker från KR-018 i kravbilagan.

Utvecklaren godkände därefter flera lagringsenheter och flera exemplar av ett identiskt minneskit. Detta ersätter enproduktregeln för lagring och minne. Övriga kategorier kräver en produkt vardera. Se FR-10–11 och BR-07–08 samt BR-13–14.

## Beslut för varukorg, kundkonto och julbokning

- **Omfattning:** redigerbar varukorg och sparad leveransbokning med bokningsnummer. Gäster kan bygga en varukorg. Inloggning krävs för bokningen.
- **B04, konto och adress:** föreslaget konto använder e-post och lösenord. Adressförslaget omfattar mottagare, gatuadress, postnummer och ort i Sverige. Kunden väljer om adressen ska sparas för senare användning.
- **B07, tid och kapacitet:** föreslagen start är 24 december 2026 i svensk tid. Ange vilka tidsintervall kunden får välja och hur många bokningar som får plats i varje intervall. Förslaget använder konfigurerade intervall och kapacitet per intervall. Regler för beräkning utifrån rutt, arbetstid och last behöver ett separat underlag.
- **B09, priser och betalning:** förslaget sparar en leveransbokning. Kundpris, betalning och ordertotal ingår när reglerna för dem har beslutats.

Utvecklaren godkände implementation enligt [tilläggsplanen](../planning/plan.md#13-varukorg-kundkonto-och-julbokning). Den initiala leveranskonfigurationen finns i `data/delivery.json`. Driftläget kräver att leveranskonfigurationen anges uttryckligen. FR-12–14 och BR-15–16 anger omfattningen.
