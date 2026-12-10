# Kretsverket – Data & API Contract

## Datakälla
`data/catalog.json` är oförändrad ursprunglig JSON-katalog, version 1.0.0 (källa 2.1.1). API:t som skapas under processen är klientens styrande datakälla vid körning.

- `cpu`: 30 produkter i seedfilen
- `gpu`: 25 produkter i seedfilen
- `motherboard`: 16 produkter i seedfilen
- `ram`: 13 produkter i seedfilen
- `storage`: 15 produkter i seedfilen
- `psu`: 12 produkter i seedfilen
- `case`: 15 produkter i seedfilen
- Totalt: 126 initiala produkter. Antalet är inte ett permanent krav.

## API
- Föreslaget kontrakt: `GET /api/catalog` returnerar HTTP 200 och JSON med sju kategoriarrayer enligt seedfilen samt eventuell metadata.
- API:ts basadress konfigureras; lokal och publicerad miljö ska kunna använda respektive adress. Slutlig adress dokumenteras i README när API:t finns.
- API:t ska vara läsbart från webbplatsen (inklusive korrekt CORS om olika origins används).
- API-datakällan ska kunna utökas eller uppdateras oberoende av klienten. Ingen särskild skrivendpoint eller databasprodukt krävs.
- Vid ny hämtning ska klienten läsa aktuella data. Hantera cache så att nya produkter inte permanent döljs.
- Vid misslyckad hämtning eller ogiltig respons ska klienten visa fel och kunna försöka igen. Fabricera inte reservdata.
- Produkt-ID ska vara stabila och unika. Metadata är inte produkter. Klienten får inte förutsätta fasta ID:n eller antal.

## Gemensamma fält
`id`, `vendor`, `model`, `purchase_price_ore`.

## Kompatibilitetsfält
- CPU: `socket`, `supported_chipsets`, `ram_type`, `tdp_w`.
- GPU: `length_mm`, `tgp_w`.
- Motherboard: `socket`, `chipset`, `form_factor`, `ram_type`, `ram_slots`, `ram_max_gb`, `m2_slots`, `pcie_gen`.
- RAM: `ram_type`, `capacity_gb`, `kit`.
- Storage: `interface`, `form_factor`, `capacity_gb`.
- PSU: `wattage_w`, `form_factor`.
- Case: `form_factor`, `supports_form_factors`, `max_gpu_length_mm`, `max_cpu_cooler_mm`.

Saknade fält hanteras explicit. Ändra inte seedfilens produktvärden. Nya produkter ska följa samma kontrakt. Fält för detaljerad SATA- och M.2-kompatibilitet saknas delvis; besluta hur API:t ska kompletteras innan full verifiering krävs.

### Verifierade lagringsanslutningar

Det valfria moderkortsfältet `storage_connections` listar anslutningarna. Varje post motsvarar en fysisk plats och innehåller `interface` (`NVMe` eller `SATA`). `available` anger tillgänglighet i bygget. För NVMe anger `m2_sizes` stödda M.2-format, som `["2280"]`. `name` och `pcie_gen` kan anges som beskrivande metadata. Dokumentera tillverkarens källa i `storage_connections_source`.

En lista ska vara komplett för de två gränssnitten. Ange `available: true` för en plats som kan användas samtidigt som övriga tillgängliga platser. Ange `available: false` för en spärrad plats och lämna värdet tomt eller utelämnat vid okänd tillgänglighet. Utelämna hela listan om inventeringen är ofullständig. BR-07 kontrollerar att varje lagringsenhet kan tilldelas en egen anslutning med rätt stöd. PCIe-generation används som information. Om delad anslutning kan påverka tillgängligheten och villkoret är okänt bedöms platsen som ej verifierad.

### Minneskit

Fältet `kit` anger antal moduler och kapacitet per modul, exempelvis `2x16GB`. Fältet `capacity_gb` anger hela kitets kapacitet. BR-13 räknar modulerna och BR-14 räknar den totala kapaciteten för samtliga valda exemplar. Okända uppgifter lämnas som ej verifierade.

## Prisdata
`purchase_price_ore` är en intern uppgift i seedfilen, angiven i svenska ören exklusive moms. Det publika katalog-API:t returnerar endast kundrelevanta produkt- och kompatibilitetsfält. Kundpris, marginal och moms kräver en separat godkänd regel.

## Licens
TechFuelHQ PC Builder Parts Dataset (CC BY 4.0). https://techfuelhq.com/tools/pc-builder/
