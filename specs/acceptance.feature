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

  @BR-01
  Scenario: Inkompatibel socket
    Givet att en AM5-processor är vald
    När kunden väljer ett LGA1851-moderkort
    Så ska socketkonflikten förklaras och slutförande blockeras

  @BR-02
  Scenario: Inkompatibelt chipset
    Givet att en processor är vald
    När kunden väljer ett moderkort med ett chipset som processorn inte stöder
    Så ska en chipsetkonflikt visas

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
    Så ska slutförandet bekräftas utan att faktisk order eller varukorg skapas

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
