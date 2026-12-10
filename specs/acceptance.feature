# language: sv
Egenskap: Kretsverket PC Builder

  @FR-01 @FR-07
  Scenario: Visa katalog från API
    Givet att katalog-API:t returnerar den ursprungliga katalogen
    När kunden öppnar webbplatsen
    Så ska alla sju kategorier och alla produkter i API-svaret gå att hitta

  @FR-08 @BR-12
  Scenario: Ny produkt utan frontendändring
    Givet att webbplatsen redan är byggd och körs
    När en ny giltig produkt med ett nytt ID läggs till i API:ts datakälla
    Och kunden hämtar katalogen på nytt
    Så ska den nya produkten gå att hitta och välja
    Och dess egenskaper ska användas i kompatibilitetskontrollerna
    Och ingen frontendändring eller ny frontenddeployment ska krävas

  @FR-08
  Scenario: Uppdaterad produkt
    Givet att en produkt finns i katalogen
    När dess specifikation uppdateras i API:ts datakälla
    Och kunden hämtar katalogen på nytt
    Så ska de aktuella specifikationerna visas och användas vid validering

  @FR-02
  Scenario: Produktinformation
    Givet att katalogen är tillgänglig
    När kunden granskar en produkt
    Så ska namn, tillverkare och relevanta specifikationer visas

  @FR-03
  Scenario: Välja komponent
    Givet att bygget är tomt
    När kunden väljer en processor
    Så ska processorn visas i bygget och återstående kategorier markeras som saknade

  @FR-03 @BR-09
  Scenario: Byta komponent
    Givet att en processor är vald
    När kunden väljer en annan processor
    Så ska den tidigare ersättas och kompatibiliteten kontrolleras på nytt

  @FR-03
  Scenario: Ta bort komponent
    Givet att ett grafikkort är valt
    När kunden tar bort grafikkortet
    Så ska det försvinna från bygget och kategorin markeras som saknad

  @BR-01 @FR-09
  Scenario: Inkompatibel socket
    Givet att en AM5-processor är vald
    När kunden granskar ett LGA1851-moderkort i komponentväljaren
    Så ska alternativet vara grått, ej valbart och märkt Inkompatibel
    Och socketkonflikten ska förklaras

  @BR-02 @FR-09
  Scenario: Inkompatibelt chipset
    Givet att en processor är vald
    När kunden granskar ett alternativ vars chipset saknas i processorns lista
    Så ska moderkortsalternativet spärras och chipsetkonflikten förklaras

  @FR-09 @BR-09
  Scenario: Spärren uppdateras efter ändrade val
    Givet att ett moderkort är valt och blockerar ett inkompatibelt processoralternativ
    När kunden tar bort moderkortet så att konflikten upphör
    Så ska processorn bli valbar igen

  @BR-03
  Scenario: Kompatibel minnestyp
    Givet att ett DDR5-moderkort är valt
    När kunden väljer DDR5-minne
    Så ska kontrollen av minnestyp godkännas

  @BR-04
  Scenario: Otillräcklig strömförsörjning
    Givet att CPU har TDP 250 watt och GPU har TGP 575 watt
    När kunden väljer ett nätaggregat på 850 watt
    Så ska effektkravet vara 1170 watt och nätaggregatet markeras som otillräckligt

  @BR-05
  Scenario: Moderkort får inte plats
    Givet att ett ATX-moderkort är valt
    När kunden väljer ett chassi som endast stödjer ITX
    Så ska en kompatibilitetskonflikt visas

  @BR-06
  Scenario: Grafikkortet är för långt
    Givet att ett grafikkort på 358 mm är valt
    När kunden väljer ett chassi med 341 mm utrymme
    Så ska en kompatibilitetskonflikt visas

  @BR-07 @BR-11
  Scenario: Lagringsanslutning kan inte verifieras
    Givet att en SATA-enhet är vald och moderkortets SATA-stöd är okänt
    När kompatibiliteten kontrolleras
    Så ska kontrollen markeras som ej verifierad

  @BR-09
  Scenario: Konflikt åtgärdas
    Givet att bygget har en kompatibilitetskonflikt
    När kunden ersätter den inkompatibla komponenten så att konflikten löses
    Så ska den tidigare konflikten försvinna

  @BR-10
  Scenario: Ofullständigt bygge
    Givet att minst en obligatorisk komponent saknas
    Så ska kunden inte kunna slutföra bygget

  @BR-10
  Scenario: Komplett kompatibelt bygge
    Givet att alla obligatoriska komponenter är valda och alla obligatoriska regler uppfyllda
    När kunden granskar bygget
    Så ska det markeras som komplett och slutförandeknappen aktiveras

  @FR-06
  Scenario: Slutföra bygge
    Givet att bygget är komplett och kompatibelt
    När kunden trycker på slutförandeknappen
    Så ska valda delar sparas som ett bygge i varukorgen

  @FR-06 @BR-10 @BR-11
  Scenario: Spara komplett bygge när kompatibilitetsuppgifter saknas
    Givet att alla sju kategorier har giltiga val ur en tillgänglig katalog
    Och en kompatibilitetskontroll inte kan verifieras
    Och det inte finns någon bekräftad konflikt
    När kunden granskar och lägger bygget i varukorgen
    Så ska slutförandeknappen vara tillgänglig med en tydlig varning
    Och bekräftelsen ska ange att kompatibiliteten inte är verifierad

  @FR-12 @FR-13
  Scenario: Återkommande kund redigerar en sparad varukorg
    Givet att kunden har sparat ett bygge och en leveransadress på sitt konto
    När kunden loggar in och sparar ett ändrat bygge
    Så ska den redigerade raden ersätta den tidigare raden
    Och den sparade leveransadressen ska kunna användas vid nästa bokning

  @FR-14 @BR-15 @BR-16
  Scenario: Två kunder försöker boka sista platsen
    Givet att ett leveransintervall på julafton har en plats kvar
    När två olika inloggade kunder bekräftar samtidigt
    Så ska endast en ny bokning sparas
    Och kunden som behöver välja ny tid ska ha sitt bygge kvar i varukorgen

  @FR-06 @BR-10
  Scenario: Bekräftad konflikt blockerar ett komplett bygge
    Givet att alla sju kategorier har giltiga val
    När en kataloguppdatering visar en bekräftad konflikt mellan två valda delar
    Så ska konflikten visas och slutförandeknappen spärras

  @FR-10 @BR-07 @BR-08
  Scenario: Flera lagringsenheter delar inte på samma port
    Givet att moderkortet har fyra lediga SATA-portar och en ledig NVMe-plats
    När kunden väljer fyra SATA-enheter
    Så ska ett femte SATA-val spärras medan NVMe är valbart
    Och en SATA-enhet ska bli valbar igen när en port frigörs

  @FR-11 @BR-08 @BR-13 @BR-14
  Scenario: Minneskit fyller alla minnesplatser
    Givet att moderkortet har fyra minnesplatser och stöder 64 GB
    När kunden väljer två identiska kit som vardera innehåller två 16 GB-moduler
    Så ska fyra använda platser och 64 GB visas
    Och ett tredje kit ska spärras

  @NFR-01
  Scenario: Mobiltelefon
    Givet att kunden använder en mobiltelefon
    När kunden öppnar webbplatsen
    Så ska kunden kunna välja, ändra, validera och slutföra ett godkänt bygge

  @NFR-04
  Scenario: API otillgängligt
    Givet att katalog-API:t inte kan nås
    När kunden öppnar webbplatsen
    Så ska ett begripligt fel visas utan krasch
    Och kunden ska kunna försöka hämta katalogen på nytt

  @NFR-04
  Scenario: Ogiltigt API-svar
    Givet att API:t returnerar ogiltig katalogdata
    När klienten hämtar katalogen
    Så ska fel hanteras utan krasch eller falskt kompatibilitetsgodkännande
